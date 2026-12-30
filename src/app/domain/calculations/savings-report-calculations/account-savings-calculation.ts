import { AnalysisReportInputs, assertAnalysisReportYears } from '@domain/reports/analysis-report-inputs';
import { PerformanceReport } from '../performance-report-calculations/performanceReport';
import { AccountSavingsReport } from './accountSavingsReport';
import { SavingsPeriod, SavingsSummary, savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from './shared/savings-report';

export interface AccountSavingsRequest {
  readonly inputs: AnalysisReportInputs;
  readonly period: SavingsPeriod;
}

export interface AccountSavingsResult {
  readonly total: SavingsSummary;
  /** These rows are converted to the account analysis units by the existing account calculator. */
  readonly facilities: readonly { readonly facilityGuid: string; readonly analysisGuid: string; readonly summary: SavingsSummary }[];
  readonly performance: Pick<PerformanceReport, 'reportYear' | 'annualFacilityData' | 'facilityTotals'>;
}

export function calculateAccountSavings(request: AccountSavingsRequest): AccountSavingsResult {
  const { inputs, period } = structuredClone(request);
  if (!validSavingsEndMonth(period.endMonth) || !validSavingsEndYear(period.endYear)
    || savingsPeriodEndsBeforeBaseline(inputs.account, inputs.analysis, period)) {
    throw new Error('Choose an available savings reporting period at or after the analysis baseline.');
  }
  assertAnalysisReportYears(inputs, [period.endYear]);
  const result = new AccountSavingsReport(period, inputs.analysis, [...inputs.predictorData], inputs.account,
    [...inputs.facilities], [...inputs.facilityAnalyses], [...inputs.meters], [...inputs.meterData], [...inputs.predictors]);
  return {
    total: { annual: result.annualAnalysisSummaries, monthly: result.monthlyAnalysisSummaryData, latestMonth: result.latestMonthSummary },
    facilities: result.facilitySummaries.map(row => ({ facilityGuid: row.facility.guid, analysisGuid: row.analysisItem.guid,
      summary: { annual: row.annualAnalysisSummaries, monthly: row.monthlySummaryData, latestMonth: row.latestMonthSummary } })),
    performance: { reportYear: result.performanceReport.reportYear, annualFacilityData: result.performanceReport.annualFacilityData,
      facilityTotals: result.performanceReport.facilityTotals }
  };
}
