import { CalanderizedMeter } from '@data/models/calanderization';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { AnalysisGroup } from '@data/models/analysis';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { getNeededUnits } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { FacilitySavingsReport } from './facilitySavingsReport';
import { SavingsPeriod, SavingsSummary, savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from './shared/savings-report';

export interface FacilitySavingsRequest {
  readonly analysis: IdbAnalysisItem;
  readonly dependencies: IdbAnalysisItem[];
  readonly facility: IdbFacility;
  readonly assessmentVersion: IdbAccount['assessmentReportVersion'];
  readonly meters: IdbUtilityMeter[];
  readonly readings: IdbUtilityMeterData[];
  readonly predictors: IdbPredictor[];
  readonly predictorData: IdbPredictorData[];
  readonly period: SavingsPeriod;
}

export interface FacilitySavingsResult {
  readonly total: SavingsSummary;
  readonly groups: readonly { readonly group: AnalysisGroup; readonly summary: SavingsSummary }[];
}

export function calculateFacilitySavings(request: FacilitySavingsRequest): FacilitySavingsResult {
  const { analysis, facility, meters, readings, assessmentVersion, predictorData, predictors, dependencies, period } = request;
  if (!validSavingsEndMonth(period.endMonth) || !validSavingsEndYear(period.endYear)
    || !validSavingsEndYear(analysis.baselineYear) || savingsPeriodEndsBeforeBaseline(facility, analysis, period)) {
    throw new Error('Choose an available savings reporting period at or after the analysis baseline.');
  }
  const calendarized: CalanderizedMeter[] = getCalanderizedMeterData(meters, readings, facility, false,
    { energyIsSource: analysis.energyIsSource, neededUnits: getNeededUnits(analysis) }, [], [], [facility], assessmentVersion, []);
  const result = new FacilitySavingsReport(analysis, facility, calendarized, predictorData, predictors,
    { savingsReportSettings: period }, dependencies);
  return {
    total: { annual: result.annualAnalysisSummaries, monthly: result.monthlyAnalysisSummaryData, latestMonth: result.latestMonthSummary },
    groups: result.groupSummaries.map(row => ({
      group: row.group,
      summary: { annual: row.annualAnalysisSummaryData, monthly: row.monthlyAnalysisSummaryData, latestMonth: row.latestMonthGroupSummary }
    }))
  };
}
