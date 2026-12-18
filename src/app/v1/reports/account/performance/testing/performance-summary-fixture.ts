import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculatePerformanceReport, PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';

export const SUMMARY_CONTEXT = { baselineYear: 2022, fiscal: false, water: false, unit: 'MMBtu' };

export function performanceSummaryResult(contributions = [20]): PerformanceReportResult {
  const snapshot = analysisReportFixture();
  const original = calculatePerformanceReport(buildAnalysisReportInputs(snapshot, 'account-analysis'), 2023);
  const source = original.annualFacilityData[0], savings = contributions.reduce((sum, value) => sum + value, 0);
  return { ...original, reportYear: 2023,
    facilityTotals: [
      { ...original.facilityTotals[0], year: 2022, actual: 85, adjusted: 100, savings: 15 },
      { ...original.facilityTotals[0], year: 2023, actual: 100 - savings, adjusted: 100, savings }
    ],
    annualFacilityData: contributions.map((contribution, index) => ({
      facility: { ...source.facility, guid: `facility-${index}`, name: `Plant ${index + 1}` },
      annualData: [{ ...source.annualData[0], year: 2022, contribution: 15 / contributions.length },
        { ...source.annualData[0], year: 2023, contribution }]
    })) };
}
