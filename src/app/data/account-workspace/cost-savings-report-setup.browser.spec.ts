import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { dbConfig } from '@data/indexedDB/_dbConfig';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { ReportCommandHandler } from './handlers/report-command-handler.service';

describe('Cost Savings durable setup transactions', () => {
  let harness: IndexedDbTestHarness;
  beforeEach(async () => { harness = await IndexedDbTestHarness.create('cost-savings-setup'); });
  afterEach(async () => { await harness.destroy(); });

  it('merges rate cells, derives completeness, and rolls back incompatible selections and invalid patches', async () => {
    const f = costSavingsReportFixture(), account = f.snapshot.account;
    await harness.seed({ accounts: [account], facilities: [f.facility], analysisItems: [f.analysis],
      utilityMeter: [...f.snapshot.meters], facilityReports: [f.report] });
    const tx = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: harness.databaseName } });
    const handler = new ReportCommandHandler(undefined, undefined, undefined, tx);
    const update = (changes: Parameters<typeof handler.updateFacilityReportSetup>[2]) =>
      handler.updateFacilityReportSetup(f.facility.guid, f.report.guid, changes, account.guid);
    await update({ costSavingsReportSettings: { unitCostTable: { 2023: { group: 0 } }, endMonth: 0 } });
    await update({ costSavingsReportSettings: { monthlySavingsTable: true, groupActualVsAdjustedGraph: false } });
    await expect(update({ name: 'Should roll back', costSavingsReportSettings: { unitCostTable: { 2023: { group: 1.234 } } } })).rejects.toMatchObject({ code: 'validation-failed' });
    await expect(update({ name: 'Should roll back', costSavingsReportSettings: { unitCostTable: { 2023: { foreign: 10 } } } })).rejects.toMatchObject({ code: 'validation-failed' });
    const source = { ...f.analysis, id: 99, guid: 'source-analysis', energyIsSource: true };
    await harness.seed({ analysisItems: [source] });
    await expect(update({ analysisItemId: source.guid })).rejects.toMatchObject({ code: 'validation-failed' });
    await harness.reopen();
    const [saved] = await harness.getAll<IdbFacilityReport & Record<string, unknown>>('facilityReports');
    expect(saved.name).toBe(f.report.name);
    expect(saved.costSavingsReportSettings).toMatchObject({ endMonth: 0, isDataComplete: true, monthlySavingsTable: true,
      groupActualVsAdjustedTable: true, groupActualVsAdjustedGraph: false,
      unitCostTable: { 2022: { group: 2 }, 2023: { group: 0 } } });
    await update({ analysisItemId: null });
    const [cleared] = await harness.getAll<IdbFacilityReport & Record<string, unknown>>('facilityReports');
    expect(cleared.analysisItemId).toBeUndefined();
    expect(cleared.costSavingsReportSettings).toMatchObject({ unitCostTable: {}, groupUnits: {}, calendarizedMetersActualCost: {}, isDataComplete: false });
  });
});
