import { PerformanceReport } from '@domain/calculations/performance-report-calculations/performanceReport';
import { AnalysisReportInputs, assertAnalysisReportYears } from './analysis-report-inputs';

/** Cloneable report data; exclude the large intermediate model/calculation summaries. */
export type PerformanceReportResult = Pick<PerformanceReport,
  'reportYear' | 'annualFacilityData' | 'annualGroupData' | 'annualUtilityData' | 'facilityTotals'>;

export function performanceReportYears(inputs: AnalysisReportInputs, reportYear: number): readonly number[] {
  // Validate before allocating the range, including unreasonable imported year spans.
  assertAnalysisReportYears(inputs, [reportYear], 'performance');
  const years = Array.from({ length: reportYear - inputs.analysis.baselineYear + 1 }, (_, index) => inputs.analysis.baselineYear + index);
  assertAnalysisReportYears(inputs, years, 'performance');
  return years;
}

export function calculatePerformanceReport(inputs: AnalysisReportInputs, reportYear: number): PerformanceReportResult {
  performanceReportYears(inputs, reportYear);
  const data = structuredClone(inputs);
  const result = new PerformanceReport(data.analysis.baselineYear, reportYear, data.analysis, [...data.predictorData], data.account,
    [...data.facilities], [...data.facilityAnalyses], [...data.meters], [...data.meterData], [...data.predictors]);
  return { reportYear: result.reportYear, annualFacilityData: result.annualFacilityData, annualGroupData: result.annualGroupData,
    annualUtilityData: result.annualUtilityData, facilityTotals: result.facilityTotals };
}
