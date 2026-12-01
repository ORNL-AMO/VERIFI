import { emissionsReportFixture, legacyEmissionsReport } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { EmissionsReportSnapshot } from '../emissions-report-snapshot';

export function emissionsOutputSnapshot(): EmissionsReportSnapshot {
  const workspace = emissionsReportFixture(), report = workspace.accountReports[0], summary = legacyEmissionsReport(workspace);
  return structuredClone({
    identity: { accountGuid: workspace.account.guid, reportGuid: report.guid },
    account: workspace.account, report,
    summary: { baselineYear: summary.baselineYear, reportYear: summary.reportYear,
      portfolioYearDetails: summary.portfolioYearDetails, annualFacilitiesSummaries: summary.annualFacilitiesSummaries }
  });
}
