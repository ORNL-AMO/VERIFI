import { PerformanceReport } from '@domain/calculations/performance-report-calculations/performanceReport';
import { AnalysisReportInputs, performanceReportYearRange } from './analysis-report-inputs';

/** Cloneable report data; exclude the large intermediate model/calculation summaries. */
export type PerformanceReportResult = Pick<PerformanceReport,
  'reportYear' | 'annualFacilityData' | 'annualGroupData' | 'annualUtilityData' | 'facilityTotals'>;

export function performanceReportYears(inputs: AnalysisReportInputs, reportYear: number): readonly number[] {
  const range = performanceReportYearRange(inputs.analysis.baselineYear, inputs.meterData);
  if (!range || !Number.isInteger(reportYear) || reportYear < range.start || reportYear > range.end) {
    throw new Error('The reporting periods fall outside the available meter history. Review the analysis baseline and report year.');
  }
  return Array.from({ length: reportYear - range.start + 1 }, (_, index) => range.start + index);
}

export function calculatePerformanceReport(inputs: AnalysisReportInputs, reportYear: number): PerformanceReportResult {
  performanceReportYears(inputs, reportYear);
  const data = structuredClone(inputs);
  const result = new PerformanceReport(data.analysis.baselineYear, reportYear, data.analysis, [...data.predictorData], data.account,
    [...data.facilities], [...data.facilityAnalyses], [...data.meters], [...data.meterData], [...data.predictors]);
  return { reportYear: result.reportYear, annualFacilityData: result.annualFacilityData, annualGroupData: result.annualGroupData,
    annualUtilityData: result.annualUtilityData, facilityTotals: result.facilityTotals };
}
