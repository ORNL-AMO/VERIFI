import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
export function accountSavingsSnapshot(category: 'energy' | 'water' = 'energy') {
  const original = analysisReportFixture(category);
  const snapshot = { ...original, account: { ...original.account, isSingleFacilityCompany: false, name: 'Portfolio' },
    facilities: original.facilities.map(item => ({ ...item })), facilityAnalyses: original.facilityAnalyses.map(item => ({ ...item })),
    accountReports: original.accountReports.map(item => ({ ...item })) };
  const report = snapshot.accountReports[0];
  Object.assign(report, { reportType: 'accountSavings', name: 'Portfolio savings', endMonth: 11, endYear: 2023 });
  report.accountSavingsReportSetup.analysisItemId = snapshot.accountAnalyses[0].guid;
  return snapshot;
}
export function savingsBase(snapshot: AccountWorkspaceSnapshot) {
  return { state: 'ready' as const, accountGuid: snapshot.account.guid, inputFingerprint: 'current', meters: snapshot.facilities.flatMap(facility =>
    getCalanderizedMeterData(snapshot.meters.filter(meter => meter.facilityId === facility.guid), [...snapshot.meterData], facility, false,
      { energyIsSource: false, neededUnits: facility.energyUnit }, [], [], [...snapshot.facilities], snapshot.account.assessmentReportVersion, [])) };
}
