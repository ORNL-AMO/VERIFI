import { BetterPlantsSummary } from '@data/models/overview-report';
import { BetterPlantsReportCache, BetterPlantsReportClass } from '@domain/calculations/better-plants-calculations/betterPlantsReportClass';
import { AnalysisReportInputs, assertAnalysisReportYears } from './analysis-report-inputs';

export function calculateBetterPlantsReport(inputs: AnalysisReportInputs, years: readonly number[]): readonly BetterPlantsSummary[] {
  assertAnalysisReportYears(inputs, years);
  const detached = structuredClone(inputs);
  const cache: BetterPlantsReportCache = { facilityMeters: new Map(), accountMeters: new Map() };
  return years.map(year => new BetterPlantsReportClass(detached.analysis.baselineYear, year, detached.analysis,
    [...detached.predictorData], detached.account, [...detached.facilities], [...detached.facilityAnalyses],
    [...detached.meters], [...detached.meterData], [...detached.predictors], cache).getBetterPlantsSummary());
}
