import { costSavingsAnalysisEligible, costSavingsRatesComplete } from '@domain/reports/cost-savings-report';
import { getCostSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { effectiveExpectedRangeSettings, effectiveStalenessSettings, effectiveWeatherGapHours } from '@shared/settings-forms/data-validation-settings';
import { hasWeatherSourceWarning } from '@domain/calculations/weather/weather-gap-warnings';
import { CalanderizedMeter, MonthlyData } from '@data/models/calanderization';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { AnalysisGroup, JStatRegressionModel } from '@data/models/analysis';
import { IdbAccount } from '@data/models/idbModels/account';
import { resolveEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbCustomFuel } from '@data/models/idbModels/customFuel';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { AnalysisSetupErrors, GroupAnalysisErrors } from '@data/models/validation';
import { regressionModelWarnings } from '@domain/calculations/analysis-calculations/regression-model-warnings';
import { getStatistics } from '@domain/calculations/data-quality/meter-data-quality';
import { getPredictorDataQualityOutliers } from '@domain/calculations/data-quality/predictor-data-quality';
import { goalSettings } from '@domain/home/home-goals';
import { resolveDataQualitySelection } from '@domain/reports/data-quality-report-selection';
import { resolveEmissionsSelection, validEmissionsYear } from '@domain/reports/emissions/emissions-report-selection';
import { getDataQualityReportSettings } from '@data/models/idbModels/facilityReport';
import { getLatestCompleteAnalysisYear, getYearsWithFullData, isCategoryMeter } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { getAccountAnalysisSetupErrors } from '@domain/calculations/status-check-calculations/validation/accountAnalysisValidation';
import { getAccountReportErrors } from '@domain/calculations/status-check-calculations/validation/accountReportValidation';
import { getAnalysisSetupErrors } from '@domain/calculations/status-check-calculations/validation/analysisValidation';
import { getFacilityReportErrors } from '@domain/calculations/status-check-calculations/validation/facilityReportValidation';
import { savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import {
  checkDateRangeValidity,
  checkTwelveMonthSelection,
  emptyGroupAnalysisErrors,
  validateMeterDataForSelectedDates,
  validatePredictorDataForSelectedDates
} from '@domain/calculations/status-check-calculations/validation/groupAnalysisValidation';
import { getFuelTypeOptions } from '@shared/fuel-options/getFuelTypeOptions';
import { checkShowHeatCapacity, checkShowSiteToSource, getHeatingCapacity } from '@shared/sharedHelperFunctions';
import {
  bankingGroupDependencyChain,
  BankingLatestCompleteYears,
  evaluateBankedGroupConfiguration,
  evaluateBankingSource
} from '@shared/shared-analysis/banking-configuration';
import { StatusEntityRef, StatusEvaluation, StatusFinding, makeFinding } from './status.models';
import { statusDisplayName } from './status-labels';
import { DataStalenessMonths } from './status.settings';
import { closedMeterReportingFindings, closedPredictorReportingFindings, closedReportingMonth } from './status-closure';

/** Executable implementation of docs/v1-data-validation-rules.md. */

interface EvaluationContext {
  readonly snapshot: AccountWorkspaceSnapshot;
  readonly calendarizedMeters: readonly CalanderizedMeter[];
  readonly asOfDate: Date;
  readonly revision: number;
}

export type FacilityStatusSnapshot = Pick<AccountWorkspaceSnapshot,
  'account' | 'facilities' | 'meters' | 'meterData' | 'meterGroups' | 'predictors' | 'predictorData' | 'customFuels' | 'facilityAnalyses'>;

interface RecordStatusIndex {
  readonly meterErrors: ReadonlySet<string>;
  readonly predictorErrors: ReadonlySet<string>;
}

function groupBy<T>(items: readonly T[], keyFor: (item: T) => string): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFor(item);
    const group = index.get(key);
    if (group) group.push(item);
    else index.set(key, [item]);
  }
  return index;
}

export function evaluateWorkspaceStatus(
  context: EvaluationContext,
  facilityStatus = evaluateWorkspaceFacilityStatus(context.snapshot, context.calendarizedMeters, context.asOfDate)
): StatusEvaluation {
  const { snapshot, asOfDate, revision } = context;
  const { findings: facilityFindings, facilityErrors, facilityWarnings } = facilityStatus;
  const { findings: accountAnalysisFindings, accountErrors, accountWarnings } = evaluateAccountAnalyses(snapshot, facilityErrors, facilityWarnings);
  return {
    accountGuid: snapshot.account.guid,
    revision,
    evaluatedAt: asOfDate.toISOString(),
    findings: deduplicateFindings([
      ...evaluateAccount(snapshot),
      ...(!snapshot.account.isSingleFacilityCompany ? evaluateGoals(snapshot.account, accountEntity(snapshot.account), context.calendarizedMeters) : []),
      ...facilityFindings,
      ...accountAnalysisFindings,
      ...evaluateReports(snapshot, facilityErrors, facilityWarnings, accountErrors, accountWarnings)
    ])
  };
}

export function evaluateWorkspaceFacilityStatus(
  snapshot: FacilityStatusSnapshot,
  calendarizedMeters: readonly CalanderizedMeter[],
  asOfDate: Date
): { findings: readonly StatusFinding[]; facilityErrors: ReadonlyMap<string, AnalysisSetupErrors>; facilityWarnings: ReadonlySet<string> } {
  const findings: StatusFinding[] = [];
  const meterDataByFacility = groupBy(snapshot.meterData, reading => reading.facilityId);
  const predictorDataByFacility = groupBy(snapshot.predictorData, reading => reading.facilityId);
  const calendarizedByFacility = groupBy(calendarizedMeters, item => item.meter.facilityId);

  for (const facility of snapshot.facilities) {
    const facilityMeters = snapshot.meters.filter(meter => meter.facilityId === facility.guid);
    const meterReadings = groupBy(meterDataByFacility.get(facility.guid) ?? [], reading => reading.meterId);
    const facilityGroups = snapshot.meterGroups.filter(group => group.facilityId === facility.guid);
    const facilityPredictors = snapshot.predictors.filter(predictor => predictor.facilityId === facility.guid);
    const predictorReadings = groupBy(predictorDataByFacility.get(facility.guid) ?? [], reading => reading.predictorId);
    const facilityCalendarized = calendarizedByFacility.get(facility.guid) ?? [];
    const calendarizedByMeter = new Map(facilityCalendarized.map(item => [item.meter.guid, item]));
    const latestFacilityMonth = latestCalendarizedMonth(facilityCalendarized);
    const staleness = effectiveStalenessSettings(snapshot.account, facility);
    const expectedRangeEnabled = effectiveExpectedRangeSettings(snapshot.account, facility).enabled;
    const weatherGapHours = effectiveWeatherGapHours(snapshot.account, facility);
    const closingMonth = closedReportingMonth(facility.closureMonth, asOfDate);

    findings.push(...evaluateFacility(snapshot.account, facility, facilityMeters, facilityGroups.length, facilityPredictors));
    const entity = facilityEntity(snapshot.account, facility);
    findings.push(...evaluateGoals(facility, entity, facilityCalendarized));
    const energyGoal = goalSettings(facility.sustainabilityQuestions);
    if (energyGoal.state === 'ready'
      && !snapshot.facilityAnalyses.some(analysis => analysis.facilityId === facility.guid && analysis.analysisCategory === 'energy')) {
      const energyGroupIds = new Set(facilityGroups.filter(group => group.groupType === 'Energy').map(group => group.guid));
      const groupedEnergy = facilityMeters.filter(meter =>
        !meter.noLongerInUse && energyGroupIds.has(meter.groupId) && isCategoryMeter(meter, 'energy'));
      const meterYears = groupedEnergy.map(meter => {
        const item = calendarizedByMeter.get(meter.guid);
        if (!item) return new Set<number>();
        const monthlyData = item.monthlyData.filter(month => hasUsableGoalData(month, 'energy'));
        return new Set(getYearsWithFullData([{ ...item, monthlyData }], facility));
      });
      const baselineYears = [...(meterYears[0] ?? [])].filter(year => meterYears.every(years => years.has(year)));
      const baselineYear = baselineYears.find(year => year === energyGoal.baseline) ?? baselineYears.at(-1);
      if (baselineYear !== undefined) {
        findings.push(makeFinding('facility.analysis.energy.create', 'warning', 'readiness', entity, { baselineYear }));
      }
    }
    for (const meter of facilityMeters) {
      findings.push(...evaluateMeter(
        meter,
        meterReadings.get(meter.guid) ?? [],
        calendarizedByMeter.get(meter.guid),
        snapshot.customFuels,
        latestFacilityMonth,
        staleness,
        expectedRangeEnabled,
        asOfDate,
        closingMonth
      ));
    }
    for (const predictor of facilityPredictors) {
      findings.push(...evaluatePredictor(predictor, predictorReadings.get(predictor.guid) ?? [], latestFacilityMonth, staleness, expectedRangeEnabled, weatherGapHours, asOfDate, closingMonth));
    }
  }

  const recordIndex: RecordStatusIndex = {
    meterErrors: new Set(findings.filter(item => item.entity.kind === 'meter' && item.severity === 'error').map(item => item.entity.guid)),
    predictorErrors: new Set(findings.filter(item => item.entity.kind === 'predictor' && item.severity === 'error').map(item => item.entity.guid))
  };
  const analysisResult = evaluateFacilityAnalyses(snapshot, calendarizedMeters, recordIndex, predictorDataByFacility, calendarizedByFacility);
  return { ...analysisResult, findings: [...findings, ...analysisResult.findings] };
}

function evaluateGoals(owner: IdbAccount | IdbFacility, entity: StatusEntityRef, meters: readonly CalanderizedMeter[]): StatusFinding[] {
  const findings: StatusFinding[] = [];
  for (const category of ['energy', 'water'] as const) {
    const goal = goalSettings(owner.sustainabilityQuestions, category);
    if (goal.state === 'ready' || goal.confirmedOff) continue;
    const hasData = meters.some(item => isCategoryMeter(item.meter, category)
      && item.monthlyData.some(month => hasUsableGoalData(month, category)));
    if (hasData) findings.push(makeFinding(`goal.${category}.setup`, 'warning', 'readiness', entity));
  }
  return findings;
}

function hasUsableGoalData(month: MonthlyData, category: 'energy' | 'water'): boolean {
  return month.hasMeterData === true && Number.isFinite(category === 'energy' ? month.energyUse : month.energyConsumption);
}

function evaluateAccount(snapshot: AccountWorkspaceSnapshot): StatusFinding[] {
  const entity = accountEntity(snapshot.account);
  const findings: StatusFinding[] = [];
  if (snapshot.account.name === 'New Account') {
    findings.push(makeFinding('account.configuration.default-name', 'warning', 'configuration', entity));
  }
  if (snapshot.facilities.length === 0) {
    findings.push(makeFinding('account.facilities.missing', 'error', 'readiness', entity));
  }
  return findings;
}

function evaluateFacility(
  account: IdbAccount,
  facility: IdbFacility,
  meters: readonly IdbUtilityMeter[],
  groupCount: number,
  predictors: readonly IdbPredictor[]
): StatusFinding[] {
  const entity = facilityEntity(account, facility);
  const findings: StatusFinding[] = [];
  if (meters.length === 0) {
    findings.push(makeFinding('facility.meters.missing', 'error', 'readiness', entity));
  } else if (groupCount === 0) {
    findings.push(makeFinding('facility.meter-groups.missing', 'warning', 'readiness', entity));
  }
  if (predictors.length === 0) {
    findings.push(makeFinding('facility.predictors.missing', 'error', 'readiness', entity));
  }
  return findings;
}

function evaluateMeter(
  meter: IdbUtilityMeter,
  readings: readonly IdbUtilityMeterData[],
  calendarizedMeter: CalanderizedMeter | undefined,
  customFuels: readonly IdbCustomFuel[],
  facilityLatest: Date | undefined,
  staleness: { enabled: boolean; thresholdMonths: DataStalenessMonths },
  expectedRangeEnabled: boolean,
  asOfDate: Date,
  closingMonth: number | undefined
): StatusFinding[] {
  const entity = meterEntity(meter);
  const findings: StatusFinding[] = [];
  const invalidFields = invalidMeterFields(meter, customFuels);
  if (invalidFields.length > 0) {
    findings.push(makeFinding('meter.configuration.invalid', 'error', 'configuration', entity, { fields: invalidFields }));
  }
  if (!meter.meterReadingDataApplication) {
    findings.push(makeFinding('meter.calendarization.missing', 'warning', 'configuration', entity));
  }
  if (readings.length === 0) {
    findings.push(makeFinding('meter.data.missing', 'error', 'completeness', entity));
    return findings;
  }

  const duplicateDates = duplicateMeterDates(readings);
  if (duplicateDates.length > 0) {
    findings.push(makeFinding('meter.data.duplicate-date', 'error', 'quality', entity, { dates: duplicateDates }));
  }
  if (!meter.canBeNegative) {
    const negativeCount = readings.filter(reading => reading.totalEnergyUse < 0 || (reading.totalVolume !== undefined && reading.totalVolume < 0)).length;
    if (negativeCount > 0) {
      findings.push(makeFinding('meter.data.negative', 'error', 'quality', entity, { count: negativeCount }));
    }
  }
  if (closingMonth === undefined) {
    const gaps = meterGaps(meter, readings);
    if (gaps.length > 0) {
      findings.push(makeFinding('meter.data.gap', 'error', 'completeness', entity, {
        count: gaps.length,
        periods: gaps,
        periodType: meter.meterReadingDataApplication === 'fullYear' ? 'year' : 'month'
      }));
    }

    const latest = latestCalendarizedMonth(calendarizedMeter ? [calendarizedMeter] : []) ?? latestMeterDate(readings);
    findings.push(...currencyFindings('meter', entity, latest, facilityLatest, meter.ignoreDateStatusChecks, meter.noLongerInUse, meter.noLongerInUseMonth, meter.noLongerInUseYear, staleness, asOfDate));
  } else {
    findings.push(...closedMeterReportingFindings(entity, meter, readings, calendarizedMeter, closingMonth));
  }

  if (expectedRangeEnabled) {
    const { energyStats, costStats } = getStatistics(readings, meter);
    if (energyStats.outliers > 0) {
      findings.push(makeFinding('meter.quality.consumption-outlier', 'warning', 'quality', entity, { count: energyStats.outliers }));
    }
    if (costStats.outliers > 0) {
      findings.push(makeFinding('meter.quality.cost-outlier', 'warning', 'quality', entity, { count: costStats.outliers }));
    }
  }
  return findings;
}

function evaluatePredictor(
  predictor: IdbPredictor,
  data: readonly IdbPredictorData[],
  facilityLatest: Date | undefined,
  staleness: { enabled: boolean; thresholdMonths: DataStalenessMonths },
  expectedRangeEnabled: boolean,
  weatherGapHours: number | null,
  asOfDate: Date,
  closingMonth: number | undefined
): StatusFinding[] {
  const entity = predictorEntity(predictor);
  if (data.length === 0) {
    return [makeFinding('predictor.data.missing', 'error', 'completeness', entity)];
  }
  const findings: StatusFinding[] = [];
  const counts = monthCounts(data.map(item => ({ month: item.month, year: item.year })));
  const duplicateCount = [...counts.values()].filter(count => count > 1).length;
  if (duplicateCount > 0) {
    findings.push(makeFinding('predictor.data.duplicate-month', 'error', 'quality', entity, { count: duplicateCount }));
  }
  if (closingMonth === undefined) {
    const gaps = missingMonths(data);
    if (gaps.length > 0) {
      findings.push(makeFinding('predictor.data.gap', 'error', 'completeness', entity, { count: gaps.length, periods: gaps }));
    }
  } else {
    findings.push(...closedPredictorReportingFindings(entity, predictor, data, closingMonth));
  }
  if (!predictor.canBeNegative) {
    const negativeCount = data.filter(item => item.amount < 0).length;
    if (negativeCount > 0) {
      findings.push(makeFinding('predictor.data.negative', 'error', 'quality', entity, { count: negativeCount }));
    }
  }
  if (closingMonth === undefined) {
    const latest = latestMonth(data);
    findings.push(...currencyFindings('predictor', entity, latest, facilityLatest, predictor.ignoreDateStatusChecks, predictor.noLongerInUse, predictor.noLongerInUseMonth, predictor.noLongerInUseYear, staleness, asOfDate));
  }
  if (predictor.predictorType === 'Weather'
    && !predictor.ignoreWeatherDataWarning
    && data.some(item => item.weatherDataChanged || hasWeatherSourceWarning(item, weatherGapHours))) {
    findings.push(makeFinding('predictor.weather.warning', 'warning', 'quality', entity));
  }
  if (expectedRangeEnabled) {
    const outliers = getPredictorDataQualityOutliers(data);
    if (outliers.count > 0) {
      findings.push(makeFinding('predictor.quality.outlier', 'warning', 'quality', entity, outliers));
    }
  }
  return findings;
}

function evaluateFacilityAnalyses(
  snapshot: FacilityStatusSnapshot,
  calendarizedMeters: readonly CalanderizedMeter[],
  recordIndex: RecordStatusIndex,
  predictorDataByFacility: ReadonlyMap<string, IdbPredictorData[]>,
  calendarizedByFacility: ReadonlyMap<string, CalanderizedMeter[]>
): {
  findings: StatusFinding[];
  facilityErrors: Map<string, AnalysisSetupErrors>;
  facilityWarnings: Set<string>;
} {
  const findings: StatusFinding[] = [];
  const facilityErrors = new Map<string, AnalysisSetupErrors>();
  const facilityWarnings = new Set<string>();
  const allCalendarized = [...calendarizedMeters];
  const meterGroups = new Map(snapshot.meterGroups.map(group => [group.guid, group]));
  for (const analysis of snapshot.facilityAnalyses) {
    const facility = snapshot.facilities.find(item => item.guid === analysis.facilityId);
    if (!facility) continue;
    const facilityMeters = snapshot.meters.filter(meter => meter.facilityId === facility.guid);
    const facilityCalendarized = calendarizedByFacility.get(facility.guid) ?? [];
    const facilityPredictorData = predictorDataByFacility.get(facility.guid) ?? [];
    const groupErrors: GroupAnalysisErrors[] = [];
    let groupWarning = false;
    for (const [index, group] of analysis.groups.entries()) {
      const bankingLatestCompleteYears: BankingLatestCompleteYears = analysis.hasBanking && group.applyBanking
        && group.analysisType !== 'skip' && group.analysisType !== 'skipAnalysis' ? {
        consumer: latestCompleteGroupYear(analysis, group, snapshot, calendarizedMeters),
        source: latestCompleteBankingSourceYear(analysis, group, snapshot, calendarizedMeters)
      } : { consumer: undefined, source: undefined };
      const errors = evaluateGroupErrors(
        group,
        analysis,
        snapshot.facilityAnalyses,
        facilityMeters,
        facilityCalendarized,
        facilityPredictorData,
        bankingLatestCompleteYears
      );
      groupErrors.push(errors);
      if (group.analysisType === 'skip' || group.analysisType === 'skipAnalysis') continue;
      const meterGroup = meterGroups.get(group.idbGroupId);
      const name = meterGroup?.facilityId === facility.guid ? meterGroup.name : undefined;
      const groupName = statusDisplayName(name, group.idbGroupId, `Meter group ${index + 1}`);
      const entity = analysisGroupEntity(analysis, group, facility, groupName);
      const bankingSourceGroupInvalid = bankingSourceGroupIssue(
        analysis,
        group,
        snapshot.facilityAnalyses,
        bankingLatestCompleteYears
      );
      if (bankingSourceGroupInvalid) {
        errors.hasSetupErrors = true;
        errors.hasErrors = true;
      }
      const setupReasons = [
        ...groupErrorReasons(errors),
        ...(bankingSourceGroupInvalid ? [bankingSourceGroupInvalid] : [])
      ];
      if (setupReasons.length > 0) {
        findings.push(makeFinding('analysis-group.setup.invalid', 'error', 'configuration', entity, {
          reasons: setupReasons,
          analysisType: group.analysisType
        }));
      }
      const selectedModel = group.analysisType === 'regression' && group.isGeneratedModel
        ? group.models?.find(model => model.modelId === group.selectedModelId) : undefined;
      const modelWarnings = selectedModel ? regressionModelWarnings(selectedModel) : [];
      if (selectedModel && modelWarnings.length) {
        findings.push(makeFinding('analysis-group.model.invalid', 'warning', 'quality', entity, {
          modelId: selectedModel.modelId,
          checks: modelWarnings.flatMap(warning => warning.notes.map(note => `${warning.severity}: ${note}`))
        }));
        groupWarning = true;
      }
      const inputs = groupInputIds(group, facilityMeters);
      if ([...inputs.meterIds].some(id => recordIndex.meterErrors.has(id)) || [...inputs.predictorIds].some(id => recordIndex.predictorErrors.has(id))) {
        findings.push(makeFinding('analysis-group.inputs.invalid', 'warning', 'quality', entity));
        groupWarning = true;
      }
    }
    const availableCompleteYears = getYearsWithFullData(facilityCalendarized, facility);
    const baselineUnavailable = validNumber(analysis.baselineYear) && !availableCompleteYears.includes(analysis.baselineYear);
    const calculatedErrors = getAnalysisSetupErrors(analysis, allCalendarized, facility, groupErrors);
    const errors: AnalysisSetupErrors = {
      ...calculatedErrors,
      analysisId: analysis.guid,
      accountId: analysis.accountId,
      missingName: !analysis.name?.trim(),
      noGroups: analysis.groups.length === 0,
      missingBaselineYear: !validNumber(analysis.baselineYear),
      groupsHaveErrors: groupErrors.some(error => error.hasErrors),
      bankingError: !!bankingSourceIssue(analysis, snapshot.facilityAnalyses)
    };
    errors.setupHasError = errors.missingName || errors.noGroups || errors.missingBaselineYear || baselineUnavailable
      || errors.baselineYearAfterMeterDataEnd || errors.baselineYearBeforeMeterDataStart || errors.bankingError;
    errors.hasError = errors.setupHasError || errors.groupsHaveErrors;
    facilityErrors.set(analysis.guid, errors);
    const reasons = analysisErrorReasons(errors, baselineUnavailable);
    if (reasons.length > 0) {
      findings.push(makeFinding('analysis.configuration.invalid', 'error', 'configuration', facilityAnalysisEntity(analysis, facility), { reasons }));
    }
    if (groupWarning) facilityWarnings.add(analysis.guid);
  }

  // A consumer is invalid when any source in its transitive banking chain is invalid.
  // Iterate to a fixed point so ordering in IndexedDB does not affect propagation.
  for (let pass = 0; pass < snapshot.facilityAnalyses.length; pass++) {
    let changed = false;
    for (const analysis of snapshot.facilityAnalyses) {
      if (!analysis.hasBanking || !analysis.bankedAnalysisItemId) continue;
      const sourceErrors = facilityErrors.get(analysis.bankedAnalysisItemId);
      const errors = facilityErrors.get(analysis.guid);
      if (!sourceErrors?.hasError || !errors || errors.bankingError) continue;
      errors.bankingError = true;
      errors.setupHasError = true;
      errors.hasError = true;
      changed = true;
      const facility = snapshot.facilities.find(item => item.guid === analysis.facilityId);
      if (facility) {
        const existingIndex = findings.findIndex(finding => finding.code === 'analysis.configuration.invalid'
          && finding.entity.guid === analysis.guid);
        const existing = existingIndex >= 0 ? findings[existingIndex] : undefined;
        const existingReasons = Array.isArray(existing?.evidence['reasons']) ? existing.evidence['reasons'] as readonly string[] : [];
        const finding = makeFinding('analysis.configuration.invalid', 'error', 'configuration', facilityAnalysisEntity(analysis, facility), {
          reasons: [...new Set([...existingReasons, ...analysisErrorReasons(errors, false), 'bankingSourceInvalid'])]
        });
        if (existingIndex >= 0) findings[existingIndex] = finding;
        else findings.push(finding);
      }
    }
    if (!changed) break;
  }
  return { findings, facilityErrors, facilityWarnings };
}

function evaluateAccountAnalyses(
  snapshot: AccountWorkspaceSnapshot,
  facilityErrors: ReadonlyMap<string, AnalysisSetupErrors>,
  facilityWarnings: ReadonlySet<string>
) {
  const findings: StatusFinding[] = [];
  const accountErrors = new Map<string, ReturnType<typeof getAccountAnalysisSetupErrors>>();
  const accountWarnings = new Set<string>();
  for (const analysis of snapshot.accountAnalyses) {
    const calculatedErrors = getAccountAnalysisSetupErrors(analysis, [...facilityErrors.values()]);
    const selections = analysis.facilityAnalysisItems ?? [];
    const selectionsInvalid = selections.length === 0 || selections.some(selection => {
      if (!selection.analysisItemId || selection.analysisItemId === 'skip') return selection.analysisItemId !== 'skip';
      const linkedAnalysis = snapshot.facilityAnalyses.find(item => item.guid === selection.analysisItemId && item.facilityId === selection.facilityId);
      return !linkedAnalysis || !!facilityErrors.get(selection.analysisItemId)?.hasError;
    });
    const errors = {
      ...calculatedErrors,
      missingName: !analysis.name?.trim(),
      missingBaselineYear: !validNumber(analysis.baselineYear),
      facilitiesSelectionsInvalid: selectionsInvalid
    };
    errors.hasSetupErrors = errors.missingName || errors.missingBaselineYear;
    errors.hasError = errors.hasSetupErrors || errors.facilitiesSelectionsInvalid;
    accountErrors.set(analysis.guid, errors);
    const reasons = accountAnalysisErrorReasons(errors);
    if (reasons.length > 0) {
      findings.push(makeFinding('account-analysis.configuration.invalid', 'error', 'configuration', accountAnalysisEntity(analysis, snapshot.account), { reasons }));
    }
    if (analysis.facilityAnalysisItems?.some(item => item.analysisItemId && facilityWarnings.has(item.analysisItemId))) {
      findings.push(makeFinding('account-analysis.children.warning', 'warning', 'quality', accountAnalysisEntity(analysis, snapshot.account)));
      accountWarnings.add(analysis.guid);
    }
  }
  return { findings, accountErrors, accountWarnings };
}

function evaluateReports(
  snapshot: AccountWorkspaceSnapshot,
  facilityAnalysisErrors: ReadonlyMap<string, AnalysisSetupErrors>,
  facilityAnalysisWarnings: ReadonlySet<string>,
  accountAnalysisErrors: Map<string, ReturnType<typeof getAccountAnalysisSetupErrors>>,
  accountAnalysisWarnings: Set<string>
): StatusFinding[] {
  const findings: StatusFinding[] = [];
  for (const report of snapshot.facilityReports) {
    const facility = snapshot.facilities.find(item => item.guid === report.facilityId);
    if (!facility) continue;
    const qualitySettings = report.dataQualityReportSettings ?? getDataQualityReportSettings();
    const evaluatedReport = report.facilityReportType === 'dataQuality' ? { ...report, dataQualityReportSettings: {
      ...qualitySettings, missingSelection: !resolveDataQualitySelection({ accountGuid: snapshot.account.guid,
        facilityGuid: facility.guid, settings: qualitySettings, facilityAnalyses: snapshot.facilityAnalyses,
        meters: snapshot.meters, predictors: snapshot.predictors }).valid
    } } : report.facilityReportType === 'costSavings'
      ? { ...report, costSavingsReportSettings: { ...getCostSavingsReportSettings(), ...report.costSavingsReportSettings } } : report;
    const errors = getFacilityReportErrors(evaluatedReport, [...facilityAnalysisErrors.values()]);
    if (report.facilityReportType === 'costSavings') {
      const linked = snapshot.facilityAnalyses.find(item => item.accountId === snapshot.account.guid
        && item.facilityId === facility.guid && item.guid === report.analysisItemId);
      const settings = report.costSavingsReportSettings;
      errors.missingReportYear = !validSavingsEndYear(settings?.endYear);
      errors.missingEndDate = !validSavingsEndMonth(settings?.endMonth);
      errors.analysisHasErrors ||= !costSavingsAnalysisEligible(linked);
      errors.isDataComplete = costSavingsRatesComplete(linked, settings);
      errors.baselineAfterReportYear = !!linked && savingsPeriodEndsBeforeBaseline(facility, linked, settings);
      errors.hasErrors = errors.missingName || errors.missingReportYear || errors.missingEndDate
        || errors.analysisHasErrors || !errors.isDataComplete || errors.baselineAfterReportYear;
    }
    if (report.facilityReportType === 'analysis' || report.facilityReportType === 'savings') {
      const linked = snapshot.facilityAnalyses.find(item => item.accountId === snapshot.account.guid
        && item.facilityId === facility.guid && item.guid === report.analysisItemId);
      const reportYear = report.analysisReportSettings?.reportYear;
      errors.analysisHasErrors ||= !linked;
      errors.baselineAfterReportYear = !!linked && (report.facilityReportType === 'savings'
        ? savingsPeriodEndsBeforeBaseline(facility, linked, report.savingsReportSettings)
        : validNumber(linked.baselineYear) && validNumber(reportYear) && reportYear < linked.baselineYear);
      errors.hasErrors ||= errors.analysisHasErrors || errors.baselineAfterReportYear;
    }
    const validType = ['analysis', 'overview', 'emissionFactors', 'savings', 'modeling', 'costSavings', 'dataQuality'].includes(report.facilityReportType);
    const reportErrors = validType ? errors : { ...errors, hasErrors: true, missingReportType: true };
    const entity = facilityReportEntity(report, facility);
    findings.push(...reportErrorFindings(entity, reportErrors));
    if (!reportErrors.hasErrors && report.analysisItemId && facilityAnalysisWarnings.has(report.analysisItemId)) {
      findings.push(makeFinding('report.analysis.warning', 'warning', 'quality', entity));
    }
  }
  for (const report of snapshot.accountReports) {
    const errors = { ...getAccountReportErrors(report, [...accountAnalysisErrors.values()]), missingSelection: false };
    if (report.reportType === 'betterClimate') {
      errors.missingBaselineYear = !validEmissionsYear(report.baselineYear);
      errors.missingReportYear = !validEmissionsYear(report.reportYear);
      errors.missingSelection = !resolveEmissionsSelection(report.accountId, resolveEmissionsReportSetup(report.betterClimateReportSetup),
        snapshot.facilities, snapshot.meterGroups, snapshot.meters).meters.length;
      errors.hasErrors ||= errors.missingBaselineYear || errors.missingReportYear || errors.missingSelection;
    }
    if (report.reportType === 'accountSavings') {
      const linked = snapshot.accountAnalyses.find(item => item.guid === report.accountSavingsReportSetup?.analysisItemId && item.accountId === report.accountId);
      errors.missingEndDate = !validSavingsEndMonth(report.endMonth) || !validSavingsEndYear(report.endYear);
      errors.invalidDateRange ||= !!linked && (report.endYear <= linked.baselineYear || savingsPeriodEndsBeforeBaseline(snapshot.account, linked, report));
      errors.hasErrors ||= errors.missingEndDate || errors.invalidDateRange;
    }
    const validType = ['betterPlants', 'dataOverview', 'performance', 'betterClimate', 'analysis', 'accountEmissionFactors', 'accountSavings'].includes(report.reportType);
    const reportErrors = validType ? errors : { ...errors, hasErrors: true, missingReportType: true };
    const entity = accountReportEntity(report, snapshot.account);
    findings.push(...reportErrorFindings(entity, reportErrors));
    const analysisId = report.analysisReportSetup?.analysisItemId || report.betterPlantsReportSetup?.analysisItemId || report.performanceReportSetup?.analysisItemId || report.accountSavingsReportSetup?.analysisItemId;
    if (!reportErrors.hasErrors && analysisId && accountAnalysisWarnings.has(analysisId)) {
      findings.push(makeFinding('report.analysis.warning', 'warning', 'quality', entity));
    }
  }
  return findings;
}

function reportErrorFindings(entity: StatusEntityRef, errors: any): StatusFinding[] {
  const findings: StatusFinding[] = [];
  const configurationReasons = reasonKeys(errors, [
    'missingName', 'missingReportType', 'missingReportYear', 'missingBaselineYear', 'missingStartDate', 'missingEndDate'
  ]);
  if (configurationReasons.length) findings.push(makeFinding('report.configuration.invalid', 'error', 'configuration', entity, { reasons: configurationReasons }));
  const dateReasons = reasonKeys(errors, ['invalidDateRange', 'baselineAfterReportYear']);
  if (dateReasons.length) findings.push(makeFinding('report.dates.invalid', 'error', 'configuration', entity, { reasons: dateReasons }));
  if (errors.analysisHasErrors) findings.push(makeFinding('report.analysis.invalid', 'error', 'readiness', entity));
  if (errors.isDataComplete === false || errors.missingSelection) findings.push(makeFinding('report.data.incomplete', 'error', 'completeness', entity));
  return findings;
}

function evaluateGroupErrors(
  group: AnalysisGroup,
  analysis: IdbAnalysisItem,
  facilityAnalyses: readonly IdbAnalysisItem[],
  meters: readonly IdbUtilityMeter[],
  calendarizedMeters: readonly CalanderizedMeter[],
  facilityPredictorData: readonly IdbPredictorData[],
  latestCompleteYears: BankingLatestCompleteYears
): GroupAnalysisErrors {
  const errors = { ...emptyGroupAnalysisErrors(), groupId: group.idbGroupId, analysisId: analysis.guid };
  if (group.analysisType === 'skip' || group.analysisType === 'skipAnalysis') return errors;

  errors.missingGroupMeters = !meters.some(meter => meter.groupId === group.idbGroupId && !meter.noLongerInUse);
  if (group.analysisType !== 'absoluteEnergyConsumption') {
    errors.missingProductionVariables = !group.predictorVariables?.some(variable => variable.productionInAnalysis);
  }
  if (group.analysisType === 'regression') {
    errors.missingRegressionConstant = !validNumber(group.regressionConstant);
    errors.missingRegressionPredictorCoef = (group.predictorVariables ?? [])
      .some(variable => variable.productionInAnalysis && !validNumber(variable.regressionCoefficient));
    if (group.isGeneratedModel) {
      errors.missingRegressionModelYear = !validNumber(group.regressionModelYear);
      const selectedModel = group.models?.find(model => model.modelId === group.selectedModelId);
      errors.missingRegressionModelSelection = !selectedModel;
      errors.hasInvalidRegressionModel = selectedModel?.isValid === false;
    } else {
      const groupCalendarized = calendarizedMeters.filter(item => item.meter.groupId === group.idbGroupId && !item.meter.noLongerInUse);
      errors.missingRegressionModelYear = false;
      errors.missingRegressionModelStartMonth = !validNumber(group.regressionModelStartMonth);
      errors.missingRegressionStartYear = !validNumber(group.regressionStartYear);
      errors.missingRegressionModelEndMonth = !validNumber(group.regressionModelEndMonth);
      errors.missingRegressionEndYear = !validNumber(group.regressionEndYear);
      const datesComplete = !errors.missingRegressionModelStartMonth && !errors.missingRegressionStartYear
        && !errors.missingRegressionModelEndMonth && !errors.missingRegressionEndYear;
      errors.isDateRangeValid = datesComplete && checkDateRangeValidity(group);
      errors.isTwelveMonthSelected = datesComplete && checkTwelveMonthSelection(group);
      errors.allMeterReadingsPresent = datesComplete && groupCalendarized.length > 0
        && validateMeterDataForSelectedDates(group, groupCalendarized);
      errors.allPredictorReadingsPresent = datesComplete
        && validatePredictorDataForSelectedDates(group, facilityPredictorData);
      errors.invalidModelDateSelection = !errors.isDateRangeValid || !errors.isTwelveMonthSelected
        || !errors.allMeterReadingsPresent || !errors.allPredictorReadingsPresent;
    }
  } else if (group.analysisType === 'energyIntensity' || group.analysisType === 'modifiedEnergyIntensity') {
    errors.noProductionVariables = !(group.predictorVariables ?? []).some(variable => variable.production);
  }
  if (group.analysisType === 'modifiedEnergyIntensity') {
    errors.invalidMonthlyBaseload = !!group.specifiedMonthlyPercentBaseload
      && (group.monthlyPercentBaseload?.length !== 12 || group.monthlyPercentBaseload.some(item => !validNumber(item.percent)));
    errors.invalidAverageBaseload = !group.specifiedMonthlyPercentBaseload && !validNumber(group.averagePercentBaseload);
  }
  if (analysis.hasBanking && group.applyBanking) {
    const configuration = evaluateBankedGroupConfiguration(
      analysis,
      group,
      facilityAnalyses,
      latestCompleteYears
    );
    errors.missingBankingBaselineYear = !validNumber(group.newBaselineYear);
    errors.missingBankingAppliedYear = !validNumber(group.bankedAnalysisYear);
    errors.invalidBankingYears = !errors.missingBankingBaselineYear && !errors.missingBankingAppliedYear
      && ['applied-year-out-of-range', 'baseline-year-out-of-range', 'year-order'].includes(configuration.groupIssue ?? '');
  }
  errors.hasRegressionErrors = errors.missingRegressionConstant || errors.missingRegressionModelYear
    || errors.missingRegressionModelStartMonth || errors.missingRegressionStartYear
    || errors.missingRegressionModelEndMonth || errors.missingRegressionEndYear
    || errors.invalidModelDateSelection || errors.missingRegressionModelSelection || errors.missingRegressionPredictorCoef;
  errors.hasInvalidUserDefinedModel = group.analysisType === 'regression' && !group.isGeneratedModel && errors.hasRegressionErrors;
  errors.hasSetupErrors = errors.missingProductionVariables || errors.noProductionVariables || errors.invalidAverageBaseload
    || errors.invalidMonthlyBaseload || errors.missingGroupMeters || errors.missingBankingBaselineYear
    || errors.missingBankingAppliedYear || errors.invalidBankingYears || errors.hasRegressionErrors;
  errors.hasErrors = errors.hasSetupErrors;
  return errors;
}

function currencyFindings(
  kind: 'meter' | 'predictor', entity: StatusEntityRef, latest: Date | undefined, facilityLatest: Date | undefined,
  ignore: boolean | undefined, noLongerInUse: boolean | undefined, stopMonth: number | undefined, stopYear: number | undefined,
  staleness: { enabled: boolean; thresholdMonths: DataStalenessMonths }, asOfDate: Date
): StatusFinding[] {
  if (!latest || ignore) return [];
  const comparisonLatest = noLongerInUse && stopMonth != null && stopYear ? new Date(stopYear, stopMonth, 1) : facilityLatest;
  const behind = !!comparisonLatest && monthValue(latest) < monthValue(comparisonLatest);
  const stale = staleness.enabled && !noLongerInUse && isOlderThanThreshold(latest, asOfDate, staleness.thresholdMonths);
  const evidence = {
    latestPeriod: monthKey(latest), thresholdMonths: staleness.thresholdMonths,
    ...(behind && comparisonLatest ? { facilityLatestPeriod: monthKey(comparisonLatest) } : {})
  };
  if (stale) return [makeFinding(`${kind}.currency.stale`, 'warning', 'currency', entity, evidence)];
  if (behind && comparisonLatest) return [makeFinding(`${kind}.currency.behind-facility`, 'warning', 'currency', entity, evidence)];
  return [];
}

function invalidMeterFields(meter: IdbUtilityMeter, customFuels: readonly IdbCustomFuel[]): string[] {
  const fields: string[] = [];
  const required = (value: unknown, field: string) => { if (value === undefined || value === null || String(value).trim() === '') fields.push(field); };
  required(meter.name, 'name'); required(meter.source, 'source'); required(meter.startingUnit, 'startingUnit'); required(meter.energyUnit, 'energyUnit');
  if (meter.source === 'Electricity' && (!validNumber(meter.agreementType) || meter.agreementType <= 0)) fields.push('agreementType');
  if (((meter.source === 'Other Fuels' && meter.scope !== 2) || meter.source === 'Other Energy')) required(meter.fuel, 'fuel');
  if (meter.source === 'Other Fuels' && meter.scope !== 2) required(meter.phase, 'phase');
  if (checkShowHeatCapacity(meter.source, meter.startingUnit, meter.scope) && !hasValidHeatCapacity(meter, customFuels)) fields.push('heatCapacity');
  if (checkShowSiteToSource(meter.source, meter.includeInEnergy, meter.scope) && !validNonNegative(meter.siteToSource)) fields.push('siteToSource');
  if (meter.source === 'Water Intake') required(meter.waterIntakeType, 'waterIntakeType');
  if (meter.source === 'Water Discharge') required(meter.waterDischargeType, 'waterDischargeType');
  if (meter.scope === 2) required(meter.vehicleCategory, 'vehicleCategory');
  if (meter.scope === 2 && meter.vehicleCategory === 2) {
    required(meter.vehicleType, 'vehicleType'); required(meter.vehicleCollectionType, 'vehicleCollectionType'); required(meter.vehicleDistanceUnit, 'vehicleDistanceUnit');
    if (typeof meter.vehicleFuelEfficiency !== 'number' || !Number.isFinite(meter.vehicleFuelEfficiency) || meter.vehicleFuelEfficiency === 0) fields.push('vehicleFuelEfficiency');
  }
  if (meter.scope === 5 || meter.scope === 6) required(meter.globalWarmingPotentialOption, 'globalWarmingPotentialOption');
  if (meter.source === 'Electricity' && meter.agreementType === 5 && !validFraction(meter.greenPurchaseFraction)) fields.push('greenPurchaseFraction');
  else if (meter.greenPurchaseFraction != null && !validFraction(meter.greenPurchaseFraction)) fields.push('greenPurchaseFraction');
  meter.charges?.forEach((charge, index) => { if (!charge.name?.trim()) fields.push(`charges.${index}.name`); if (!charge.chargeType) fields.push(`charges.${index}.chargeType`); });
  return fields;
}

function meterGaps(meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[]): string[] {
  if (meter.meterReadingDataApplication === 'fullYear') {
    const years = [...new Set(readings.map(reading => reading.year))].sort((a, b) => a - b);
    if (years.length < 2) return [];
    const present = new Set(years);
    const gaps: string[] = [];
    for (let year = years[0]; year <= years[years.length - 1]; year++) if (!present.has(year)) gaps.push(String(year));
    return gaps;
  }
  if (meter.meterReadingDataApplication !== 'fullMonth') return [];
  return missingMonths(readings.map(reading => ({ month: reading.month, year: reading.year })));
}

export function missingMeterMonths(meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[]): Array<{ month: number; year: number }> {
  if (meter.meterReadingDataApplication !== 'fullMonth' || readings.length < 2) return [];
  const values = [...new Set(readings.map(reading => reading.year * 12 + reading.month - 1))].sort((a, b) => a - b);
  const present = new Set(values);
  const gaps: Array<{ month: number; year: number }> = [];
  for (let value = values[0]; value <= values[values.length - 1]; value++) {
    if (!present.has(value)) gaps.push({ month: value % 12 + 1, year: Math.floor(value / 12) });
  }
  return gaps;
}

function duplicateMeterDates(readings: readonly IdbUtilityMeterData[]): string[] {
  const counts = new Map<string, number>();
  readings.forEach(reading => {
    const day = reading.day == null ? 'missing' : String(reading.day).padStart(2, '0');
    const key = `${reading.year}-${String(reading.month).padStart(2, '0')}-${day}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });
  return [...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key).sort();
}

function missingMonths(entries: readonly { month: number; year: number }[]): string[] {
  if (entries.length < 2) return [];
  const values = [...new Set(entries.map(entry => entry.year * 12 + entry.month - 1))].sort((a, b) => a - b);
  const present = new Set(values);
  const gaps: string[] = [];
  for (let value = values[0]; value <= values[values.length - 1]; value++) {
    if (!present.has(value)) gaps.push(monthKey(new Date(Math.floor(value / 12), value % 12, 1)));
  }
  return gaps;
}

function monthCounts(entries: readonly { month: number; year: number }[]): Map<string, number> {
  const counts = new Map<string, number>();
  entries.forEach(entry => { const key = `${entry.year}-${entry.month}`; counts.set(key, (counts.get(key) ?? 0) + 1); });
  return counts;
}

function latestMeterDate(readings: readonly IdbUtilityMeterData[]): Date | undefined {
  return readings.reduce<Date | undefined>((latest, reading) => {
    const date = new Date(reading.year, reading.month - 1, reading.day ?? 1);
    return !latest || date > latest ? date : latest;
  }, undefined);
}

function latestMonth(entries: readonly { month: number; year: number }[]): Date | undefined {
  return entries.reduce<Date | undefined>((latest, entry) => {
    const date = new Date(entry.year, entry.month - 1, 1);
    return !latest || date > latest ? date : latest;
  }, undefined);
}

function latestCalendarizedMonth(meters: readonly CalanderizedMeter[]): Date | undefined {
  return meters.flatMap(meter => meter.monthlyData).reduce<Date | undefined>((latest, data: MonthlyData) => {
    const date = new Date(data.year, data.monthNumValue, 1);
    return !latest || date > latest ? date : latest;
  }, undefined);
}

export function isOlderThanThreshold(date: Date, asOfDate: Date, thresholdMonths: number): boolean {
  const targetMonth = new Date(asOfDate.getFullYear(), asOfDate.getMonth() - thresholdMonths, 1);
  const lastTargetDay = new Date(targetMonth.getFullYear(), targetMonth.getMonth() + 1, 0).getDate();
  const threshold = new Date(
    targetMonth.getFullYear(),
    targetMonth.getMonth(),
    Math.min(asOfDate.getDate(), lastTargetDay)
  );
  return date < threshold;
}

function groupInputIds(group: AnalysisGroup, meters: readonly IdbUtilityMeter[]): { meterIds: Set<string>; predictorIds: Set<string> } {
  const meterIds = new Set(meters.filter(meter => meter.groupId === group.idbGroupId && !meter.noLongerInUse).map(meter => meter.guid));
  const predictorIds = new Set<string>();
  if (group.analysisType === 'regression' && group.isGeneratedModel) {
    const model: JStatRegressionModel | undefined = group.models?.find(item => item.modelId === group.selectedModelId);
    model?.predictorVariables.forEach(variable => { if (variable.id) predictorIds.add(variable.id); });
  } else {
    group.predictorVariables?.forEach(variable => { if (variable.productionInAnalysis && variable.id) predictorIds.add(variable.id); });
  }
  return { meterIds, predictorIds };
}

function groupErrorReasons(errors: GroupAnalysisErrors): string[] {
  return reasonKeys(errors, [
    'missingProductionVariables', 'missingRegressionConstant', 'missingRegressionModelYear', 'missingRegressionModelStartMonth',
    'missingRegressionStartYear', 'missingRegressionModelEndMonth', 'missingRegressionEndYear', 'invalidModelDateSelection',
    'missingRegressionModelSelection', 'missingRegressionPredictorCoef', 'invalidAverageBaseload', 'invalidMonthlyBaseload',
    'noProductionVariables', 'missingGroupMeters', 'missingBankingBaselineYear', 'missingBankingAppliedYear', 'invalidBankingYears'
  ]);
}

function analysisErrorReasons(errors: AnalysisSetupErrors, baselineUnavailable: boolean): string[] {
  const reasons = reasonKeys(errors, [
    'missingName', 'noGroups', 'missingBaselineYear', 'baselineYearAfterMeterDataEnd', 'baselineYearBeforeMeterDataStart', 'bankingError'
  ]);
  if (baselineUnavailable && !errors.missingBaselineYear) reasons.push('baselineUnavailable');
  return [...new Set(reasons)];
}

function bankingSourceIssue(analysis: IdbAnalysisItem, analyses: readonly IdbAnalysisItem[]): string | undefined {
  if (!analysis.hasBanking) return undefined;
  switch (evaluateBankingSource(analysis, analyses).issue) {
    case 'missing': return 'bankingSourceMissing';
    case 'cycle': return 'bankingSourceCycle';
    case 'incompatible': return 'bankingSourceIncompatible';
    case 'dependency-missing': return 'bankingSourceDependencyMissing';
    default: return undefined;
  }
}

function bankingSourceGroupIssue(
  analysis: IdbAnalysisItem,
  group: AnalysisGroup,
  analyses: readonly IdbAnalysisItem[],
  latestCompleteYears: BankingLatestCompleteYears
): string | undefined {
  if (!analysis.hasBanking || !group.applyBanking) return undefined;
  const selectedSource = analyses.find(item => item.guid === analysis.bankedAnalysisItemId);
  const matchingSourceGroup = selectedSource?.groups.find(item => item.idbGroupId === group.idbGroupId);
  if (!matchingSourceGroup || matchingSourceGroup.analysisType === 'skip' || matchingSourceGroup.analysisType === 'skipAnalysis') {
    return 'bankingSourceGroupUnavailable';
  }
  switch (evaluateBankedGroupConfiguration(analysis, group, analyses, latestCompleteYears).groupIssue) {
    case 'data-unavailable': return 'bankingGroupDataUnavailable';
    case 'applied-year-out-of-range': return 'bankingAppliedYearOutOfRange';
    case 'baseline-year-out-of-range': return 'bankingBaselineYearOutOfRange';
    case 'year-order': return 'invalidBankingYears';
    default: return undefined;
  }
}

function latestCompleteGroupYear(
  analysis: IdbAnalysisItem,
  group: AnalysisGroup,
  snapshot: FacilityStatusSnapshot,
  calendarizedMeters: readonly CalanderizedMeter[]
): number | undefined {
  return latestCompleteGroupsYear(analysis, [group], snapshot, calendarizedMeters);
}

function latestCompleteBankingSourceYear(
  analysis: IdbAnalysisItem,
  group: AnalysisGroup,
  snapshot: FacilityStatusSnapshot,
  calendarizedMeters: readonly CalanderizedMeter[]
): number | undefined {
  const source = evaluateBankingSource(analysis, snapshot.facilityAnalyses).source;
  if (!source) return undefined;
  const chain = bankingGroupDependencyChain(source, group.idbGroupId, snapshot.facilityAnalyses);
  const groups = chain.map(item => item.groups.find(candidate => candidate.idbGroupId === group.idbGroupId));
  if (!groups.every((candidate): candidate is AnalysisGroup => !!candidate
    && candidate.analysisType !== 'skip' && candidate.analysisType !== 'skipAnalysis')) return undefined;
  return latestCompleteGroupsYear(source, groups, snapshot, calendarizedMeters);
}

function latestCompleteGroupsYear(
  analysis: IdbAnalysisItem,
  groups: readonly AnalysisGroup[],
  snapshot: FacilityStatusSnapshot,
  calendarizedMeters: readonly CalanderizedMeter[]
): number | undefined {
  const facility = snapshot.facilities.find(item => item.guid === analysis.facilityId);
  if (!facility) return undefined;
  const groupIds = new Set(groups.map(item => item.idbGroupId));
  const groupCalendarized = calendarizedMeters.filter(item => item.meter.facilityId === analysis.facilityId
    && groupIds.has(item.meter.groupId) && !item.meter.noLongerInUse);
  return getLatestCompleteAnalysisYear(
    [...groups],
    [...groupCalendarized],
    snapshot.predictorData.filter(item => item.facilityId === analysis.facilityId),
    [facility]
  );
}

function accountAnalysisErrorReasons(errors: ReturnType<typeof getAccountAnalysisSetupErrors>): string[] {
  return reasonKeys(errors, ['missingName', 'missingBaselineYear', 'facilitiesSelectionsInvalid']);
}

function reasonKeys(value: any, keys: readonly string[]): string[] {
  return keys.filter(key => value?.[key] === true);
}

function deduplicateFindings(findings: readonly StatusFinding[]): StatusFinding[] {
  return [...new Map(findings.map(finding => [finding.id, finding])).values()];
}

function hasValidHeatCapacity(meter: IdbUtilityMeter, customFuels: readonly IdbCustomFuel[]): boolean {
  if (validNonNegative(meter.heatCapacity)) return true;
  if (!isMissingValue(meter.heatCapacity) || !meter.source || !meter.startingUnit || !meter.energyUnit) return false;
  try {
    const fuelOptions = getFuelTypeOptions(
      meter.source,
      meter.phase,
      [...customFuels],
      meter.scope,
      meter.vehicleCategory,
      meter.vehicleType
    );
    const selectedFuel = fuelOptions.find(option => option.value === (meter.scope === 2 ? meter.vehicleFuel : meter.fuel));
    return validNonNegative(getHeatingCapacity(meter.source, meter.startingUnit, meter.energyUnit, selectedFuel));
  } catch {
    return false;
  }
}

function isMissingValue(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function validNonNegative(value: unknown): boolean {
  if (isMissingValue(value)) return false;
  const numericValue = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numericValue) && numericValue >= 0;
}
function validFraction(value: unknown): boolean { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1; }
function validNumber(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function monthValue(date: Date): number { return date.getFullYear() * 12 + date.getMonth(); }
function monthKey(date: Date): string { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`; }

function accountEntity(account: IdbAccount): StatusEntityRef { return { kind: 'account', guid: account.guid, name: statusDisplayName(account.name, account.guid, 'Untitled account'), accountGuid: account.guid }; }
function facilityEntity(account: IdbAccount, facility: IdbFacility): StatusEntityRef { return { kind: 'facility', guid: facility.guid, name: statusDisplayName(facility.name, facility.guid, 'Untitled facility'), accountGuid: account.guid, facilityGuid: facility.guid }; }
function meterEntity(meter: IdbUtilityMeter): StatusEntityRef { return { kind: 'meter', guid: meter.guid, name: statusDisplayName(meter.name, meter.guid, 'Untitled meter'), accountGuid: meter.accountId, facilityGuid: meter.facilityId }; }
function predictorEntity(predictor: IdbPredictor): StatusEntityRef { return { kind: 'predictor', guid: predictor.guid, name: statusDisplayName(predictor.name, predictor.guid, 'Untitled predictor'), accountGuid: predictor.accountId, facilityGuid: predictor.facilityId }; }
function facilityAnalysisEntity(analysis: any, facility: IdbFacility): StatusEntityRef { return { kind: 'facility-analysis', guid: analysis.guid, name: statusDisplayName(analysis.name, analysis.guid, 'Untitled analysis'), accountGuid: analysis.accountId, facilityGuid: facility.guid }; }
function accountAnalysisEntity(analysis: any, account: IdbAccount): StatusEntityRef { return { kind: 'account-analysis', guid: analysis.guid, name: statusDisplayName(analysis.name, analysis.guid, 'Untitled analysis'), accountGuid: account.guid }; }
function analysisGroupEntity(analysis: IdbAnalysisItem, group: AnalysisGroup, facility: IdbFacility, groupName: string): StatusEntityRef {
  const analysisName = statusDisplayName(analysis.name, analysis.guid, 'Untitled analysis');
  return { kind: 'analysis-group', guid: `${analysis.guid}:${group.idbGroupId}`, name: `${analysisName} · ${groupName}`, accountGuid: analysis.accountId, facilityGuid: facility.guid };
}
function facilityReportEntity(report: any, facility: IdbFacility): StatusEntityRef { return { kind: 'facility-report', guid: report.guid, name: statusDisplayName(report.name, report.guid, 'Untitled report'), accountGuid: report.accountId, facilityGuid: facility.guid }; }
function accountReportEntity(report: any, account: IdbAccount): StatusEntityRef { return { kind: 'account-report', guid: report.guid, name: statusDisplayName(report.name, report.guid, 'Untitled report'), accountGuid: account.guid }; }
