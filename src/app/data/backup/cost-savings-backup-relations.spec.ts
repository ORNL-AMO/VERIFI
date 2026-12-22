import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { remapCostSavingsBackupGroups } from './cost-savings-backup-relations';

describe('Cost Savings backup relationships', () => {
  it('remaps each nested group map and preserves unavailable groups and absent fields', () => {
    const { report } = costSavingsReportFixture();
    report.costSavingsReportSettings.unitCostTable[2023]['unavailable'] = null;
    report.costSavingsReportSettings.calendarizedMetersActualCost = { 2023: { group: 100 } };
    remapCostSavingsBackupGroups(report, [{ oldId: 'group', newId: 'restored' }]);
    expect(report.costSavingsReportSettings.unitCostTable).toEqual({ 2022: { restored: 2 }, 2023: { restored: 2, unavailable: null } });
    expect(report.costSavingsReportSettings.groupUnits).toEqual({ restored: 'MMBtu' });
    expect(report.costSavingsReportSettings.calendarizedMetersActualCost).toEqual({ 2023: { restored: 100 } });
    delete report.costSavingsReportSettings.calendarizedMetersActualCost;
    remapCostSavingsBackupGroups(report, []);
    expect(report.costSavingsReportSettings.calendarizedMetersActualCost).toBeUndefined();
  });
});
