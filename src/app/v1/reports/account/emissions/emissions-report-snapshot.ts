import { IdbAccount } from '@data/models/idbModels/account';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { EmissionsReportSummary } from '@domain/reports/emissions/emissions-report-summary';

export type EmissionsReportData = Pick<EmissionsReportSummary,
  'baselineYear' | 'reportYear' | 'portfolioYearDetails' | 'annualFacilitiesSummaries'>;

export interface EmissionsReportSnapshot {
  readonly identity: { readonly accountGuid: string; readonly reportGuid: string };
  readonly account: Pick<IdbAccount, 'name' | 'fiscalYear' | 'fiscalYearMonth' | 'sustainabilityQuestions'>;
  readonly report: Pick<IdbAccountReport, 'name' | 'baselineYear' | 'reportYear' | 'betterClimateReportSetup'>;
  readonly summary: EmissionsReportData;
}
