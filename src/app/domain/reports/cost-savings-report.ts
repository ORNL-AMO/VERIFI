import { AnalysisGroup } from '@data/models/analysis';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { CostSavingsReportSettings, YearGroupData } from '@data/models/idbModels/facilityReport';
import { AnnualFacilityAnalysisSummaryClass } from '@domain/calculations/analysis-calculations/annualFacilityAnalysisSummaryClass';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { FacilityCostSavingsReportResults } from '@domain/calculations/cost-savings-report-calculations/facilityCostSavingsReportResults';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { getNeededUnits } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { convertConsumptionRate, getGroupUnit, getMeterCollectionUnit, getYearsArray } from '@shared/sharedHelperFunctions';
import { FacilityAnalysisReportInputs } from './analysis-report-inputs';

export interface CostSavingsRequest {
  readonly inputs: FacilityAnalysisReportInputs;
  readonly settings: CostSavingsReportSettings;
}

export interface CostRateMeter {
  readonly guid: string;
  readonly name: string;
  readonly unit: string;
  readonly weight: number;
}

export interface CostRatePreparation {
  readonly rates: YearGroupData;
  readonly actualCosts: YearGroupData;
  readonly groupUnits: Record<string, string>;
  readonly missingCosts: readonly { readonly meterGuid: string; readonly meterName: string; readonly dates: readonly Date[] }[];
  readonly meters: Record<number, Record<string, readonly CostRateMeter[]>>;
}

export type CostSavingsTables = Pick<FacilityCostSavingsReportResults,
  'costSavingsTable' | 'cumulativeCostSavingsTable' | 'estimatedEnergyCostTable' | 'expectedEnergyCostTable' |
  'energyUseTable' | 'adjustedEnergyUseTable' | 'energySavingsTable' | 'monthlyCostSavingsTable' |
  'cumulativeMonthlyCostSavingsTable' | 'estimatedMonthlyEnergyCostTable' | 'expectedMonthlyEnergyCostTable' |
  'monthlyEnergyUseTable' | 'monthlyAdjustedEnergyUseTable' | 'monthlyEnergySavingsTable' | 'monthKeys'>;

export interface CostSavingsResult {
  readonly years: readonly number[];
  readonly groups: readonly AnalysisGroup[];
  readonly unit: string;
  readonly convertedRates: YearGroupData;
  readonly tables: CostSavingsTables;
}

export function costSavingsAnalysisEligible(analysis: IdbAnalysisItem | undefined): boolean {
  return analysis?.analysisCategory === 'water' || analysis?.analysisCategory === 'energy' && !analysis.energyIsSource;
}

export function costSavingsGroups(analysis: IdbAnalysisItem | undefined): AnalysisGroup[] {
  return analysis?.groups?.filter(group => group.analysisType !== 'skip' && group.analysisType !== 'skipAnalysis') ?? [];
}

export function costSavingsYears(analysis: IdbAnalysisItem | undefined, settings: Pick<CostSavingsReportSettings, 'endYear'>): number[] {
  return validSavingsEndYear(analysis?.baselineYear) && validSavingsEndYear(settings?.endYear) && settings.endYear >= analysis.baselineYear
    ? getYearsArray(analysis.baselineYear, settings.endYear) : [];
}

function validCostSavingsGroupId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id !== '__proto__' && id !== 'constructor' && id !== 'prototype';
}

/** Entered rates are cent-precision; converted rates and calculated costs retain full precision. */
export function validCostSavingsRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.round(value * 100) / 100 === value;
}

export function costSavingsRatesComplete(analysis: IdbAnalysisItem | undefined, settings: CostSavingsReportSettings): boolean {
  const years = costSavingsYears(analysis, settings), groups = costSavingsGroups(analysis);
  return costSavingsAnalysisEligible(analysis) && years.length > 0 && groups.length > 0
    && groups.every(group => validCostSavingsGroupId(group.idbGroupId))
    && years.every(year => groups.every(group => validCostSavingsRate(settings?.unitCostTable?.[year]?.[group.idbGroupId])));
}

function assertRequest({ inputs, settings }: CostSavingsRequest): void {
  if (!costSavingsAnalysisEligible(inputs.analysis) || !validSavingsEndMonth(settings.endMonth)
    || !costSavingsYears(inputs.analysis, settings).length
    || savingsPeriodEndsBeforeBaseline(inputs.facilities[0], inputs.analysis, settings)) {
    throw new Error('Choose a site-energy or water analysis and a reporting period at or after its baseline.');
  }
  if (costSavingsGroups(inputs.analysis).some(group => !validCostSavingsGroupId(group.idbGroupId))) {
    throw new Error('The selected analysis contains an invalid rate group. Review Analysis setup.');
  }
}

function calendarize(inputs: FacilityAnalysisReportInputs) {
  const facility = inputs.facilities[0];
  return getCalanderizedMeterData([...inputs.meters], [...inputs.meterData], facility, false,
    { energyIsSource: false, neededUnits: getNeededUnits(inputs.analysis) }, [], [], [facility], inputs.account.assessmentReportVersion, []);
}

/** Retains the legacy calendar-year rate basis and explicit two-decimal rate rounding. */
export function prepareCostSavingsRates(request: CostSavingsRequest): CostRatePreparation {
  assertRequest(request);
  const { inputs, settings } = request, analysis = inputs.analysis;
  const calendarized = calendarize(inputs), groups = costSavingsGroups(analysis), years = costSavingsYears(analysis, settings);
  const rates: YearGroupData = Object.create(null), actualCosts: YearGroupData = Object.create(null), groupUnits: Record<string, string> = Object.create(null);
  const meters: CostRatePreparation['meters'] = Object.create(null);
  const missing = new Map<string, { meterGuid: string; meterName: string; dates: Date[] }>();
  for (const group of groups) {
    const groupMeters = inputs.meters.filter(meter => meter.groupId === group.idbGroupId);
    groupUnits[group.idbGroupId] = getGroupUnit(groupMeters, analysis);
    for (const year of years) {
      rates[year] ??= Object.create(null); actualCosts[year] ??= Object.create(null); meters[year] ??= Object.create(null);
      let cost = 0, consumption = 0;
      const contributions = groupMeters.map(meter => {
        const rows = calendarized.find(item => item.meter.guid === meter.guid)?.monthlyData.filter(row => row.year === year) ?? [];
        let amount = 0;
        for (const row of rows) {
          cost += row.energyCost;
          if (row.energyCost === 0) {
            if (!missing.has(meter.guid)) missing.set(meter.guid, { meterGuid: meter.guid, meterName: meter.name, dates: [] });
            missing.get(meter.guid)!.dates.push(row.date);
          }
          const converted = new ConvertValue(row.energyConsumption, getNeededUnits(analysis), getMeterCollectionUnit(meter)).convertedValue;
          consumption += Number.isNaN(converted) ? 0 : converted;
          amount += analysis.analysisCategory === 'energy' ? row.energyUse : row.energyConsumption;
        }
        return { guid: meter.guid, name: meter.name, unit: getMeterCollectionUnit(meter), amount };
      });
      const total = contributions.reduce((sum, meter) => sum + meter.amount, 0);
      meters[year][group.idbGroupId] = contributions.map(({ amount, ...meter }) => ({ ...meter, weight: total > 0 ? amount / total : 0 }));
      rates[year][group.idbGroupId] = Math.round((consumption > 0 ? cost / consumption : 0) * 100) / 100;
      actualCosts[year][group.idbGroupId] = cost;
    }
  }
  return { rates, actualCosts, groupUnits, meters, missingCosts: [...missing.values()] };
}

export interface BlendedCostSavingsCalculation {
  readonly unit: string;
  readonly convertedUnit: string;
  readonly blendedRate: number;
  readonly convertedBlendedRate: number;
  readonly meters: readonly (CostRateMeter & { readonly rate: number; readonly convertedRate: number })[];
}

/** Convert at full precision before weighting; round only the two blended totals, as in v0. */
export function calculateBlendedCostSavingsRate(inputs: FacilityAnalysisReportInputs, meters: readonly CostRateMeter[], rates: Record<string, number>): BlendedCostSavingsCalculation {
  const unit = inputs.analysis.analysisCategory === 'water' ? inputs.analysis.waterUnit : inputs.analysis.energyUnit;
  const sameUnit = new Set(meters.map(meter => meter.unit)).size <= 1;
  const rows = meters.map(entry => {
    const meter = inputs.meters.find(item => item.guid === entry.guid);
    const entered = rates[entry.guid] ?? 0;
    const rate = validCostSavingsRate(entered) ? entered : NaN;
    return { ...entry, rate, convertedRate: meter ? convertConsumptionRate(meter, rate, unit, inputs.analysis.analysisCategory) : NaN };
  });
  const converted = rows.reduce((sum, meter) => sum + meter.weight * meter.convertedRate, 0);
  const blended = sameUnit ? rows.reduce((sum, meter) => sum + meter.weight * meter.rate, 0) : converted;
  return { unit: sameUnit ? meters[0]?.unit ?? unit : unit, convertedUnit: unit,
    blendedRate: Math.round(blended * 100) / 100, convertedBlendedRate: Math.round(converted * 100) / 100, meters: rows };
}

export function blendedCostSavingsRate(inputs: FacilityAnalysisReportInputs, meters: readonly CostRateMeter[], rates: Record<string, number>): number {
  return calculateBlendedCostSavingsRate(inputs, meters, rates).blendedRate;
}

export function calculateCostSavingsReport(request: CostSavingsRequest): CostSavingsResult {
  assertRequest(request);
  const { inputs, settings } = request, analysis = inputs.analysis;
  if (!costSavingsRatesComplete(analysis, settings)) throw new Error('Enter a rate with no more than two decimal places for each reporting year and included group.');
  const convertedRates = structuredClone(settings.unitCostTable);
  const unit = analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit;
  for (const year of Object.keys(convertedRates)) {
    for (const groupId of Object.keys(convertedRates[year])) {
      const original = settings.groupUnits?.[groupId], rate = convertedRates[year][groupId];
      const meter = inputs.meters.find(item => item.groupId === groupId);
      if (original != null && original !== unit && rate != null && meter) {
        const conversion = new ConvertValue(1, unit, original);
        convertedRates[year][groupId] = conversion.hasError
          ? convertConsumptionRate(meter, rate, unit, analysis.analysisCategory)
          : rate * conversion.convertedValue;
      }
    }
  }
  const summaries = new AnnualFacilityAnalysisSummaryClass(analysis, inputs.facilities[0], calendarize(inputs),
    [...inputs.predictorData], false, [...inputs.predictors], [...inputs.facilityAnalyses], true).groupSummaries;
  // Actual bill costs are derived from current detached readings; browsing never repairs saved settings.
  const actualCosts = prepareCostSavingsRates(request).actualCosts;
  const results = new FacilityCostSavingsReportResults(summaries, convertedRates, { ...settings, calendarizedMetersActualCost: actualCosts });
  const { costSavingsTable, cumulativeCostSavingsTable, estimatedEnergyCostTable, expectedEnergyCostTable, energyUseTable,
    adjustedEnergyUseTable, energySavingsTable, monthlyCostSavingsTable, cumulativeMonthlyCostSavingsTable,
    estimatedMonthlyEnergyCostTable, expectedMonthlyEnergyCostTable, monthlyEnergyUseTable, monthlyAdjustedEnergyUseTable,
    monthlyEnergySavingsTable, monthKeys } = results;
  return { years: costSavingsYears(analysis, settings), groups: costSavingsGroups(analysis), unit, convertedRates,
    tables: { costSavingsTable, cumulativeCostSavingsTable, estimatedEnergyCostTable, expectedEnergyCostTable, energyUseTable,
      adjustedEnergyUseTable, energySavingsTable, monthlyCostSavingsTable, cumulativeMonthlyCostSavingsTable,
      estimatedMonthlyEnergyCostTable, expectedMonthlyEnergyCostTable, monthlyEnergyUseTable, monthlyAdjustedEnergyUseTable,
      monthlyEnergySavingsTable, monthKeys } };
}
