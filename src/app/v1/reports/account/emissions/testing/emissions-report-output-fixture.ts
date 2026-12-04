import { emissionsReportFixture, emissionsReportSummary } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { resolveEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { EmissionsReportSnapshot } from '../emissions-report-snapshot';

export function emissionsOutputSnapshot(workspace = emissionsReportFixture()): EmissionsReportSnapshot {
  const saved = workspace.accountReports[0], report = { ...saved, betterClimateReportSetup: resolveEmissionsReportSetup(saved.betterClimateReportSetup) };
  const summary = emissionsReportSummary(workspace);
  return structuredClone({
    identity: { accountGuid: workspace.account.guid, reportGuid: report.guid },
    account: workspace.account, report,
    summary: { baselineYear: summary.baselineYear, reportYear: summary.reportYear,
      portfolioYearDetails: summary.portfolioYearDetails, annualFacilitiesSummaries: summary.annualFacilitiesSummaries }
  });
}
