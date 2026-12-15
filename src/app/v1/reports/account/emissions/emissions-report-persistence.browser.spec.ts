import { Injector } from '@angular/core';
import { dbConfig } from '@data/indexedDB/_dbConfig';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { IndexedDbTransactionContext, IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { IndexedDbAccessService } from '@data/indexedDB/indexed-db-access.service';
import { AccountReportDbService } from '@data/indexedDB/account-report-db.service';
import { FacilityReportsDbService } from '@data/indexedDB/facility-reports-db.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { ReportCommandHandler } from '@data/account-workspace/handlers/report-command-handler.service';
import { WorkspaceBackupSnapshotBuilder } from '@data/backup/backup-snapshot-builder.service';
import { BackupPreparationService } from '@data/backup/backup-preparation.service';
import { BackupImportCommandService } from '@data/backup/backup-import-command.service';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { AccountReportActionsService } from '../account-report-actions.service';

describe('Emissions setup transactions and backups', () => {
  let harness: IndexedDbTestHarness;
  afterEach(async () => { vi.restoreAllMocks(); await harness?.destroy(); });
  async function setup() {
    const snapshot = emissionsReportFixture();
    harness = await IndexedDbTestHarness.create('emissions-setup');
    await harness.seed({ accounts: [snapshot.account], facilities: snapshot.facilities, accountReports: snapshot.accountReports,
      utilityMeter: snapshot.meters, utilityMeterData: [...snapshot.meterData], utilityMeterGroups: snapshot.meterGroups });
    const store = new AccountWorkspaceStore(); store.publish(snapshot);
    const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: harness.databaseName } });
    const access = new IndexedDbAccessService(harness.dbService);
    const handler = new ReportCommandHandler(new FacilityReportsDbService(harness.dbService, access), new AccountReportDbService(harness.dbService, access), store, transactions);
    const boundary = new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService);
    const injector = Injector.create({ providers: [AccountReportActionsService, { provide: AccountWorkspaceStore, useValue: store },
      { provide: WorkspaceCommandBoundary, useValue: boundary }, { provide: ReportCommandHandler, useValue: handler }] });
    return { snapshot, store, transactions, actions: injector.get(AccountReportActionsService), boundary };
  }
  it('merges individual edits with durable settings, commits once, and preserves copies on reopen', async () => {
    const { actions, transactions, store, boundary, snapshot } = await setup();
    const report = snapshot.accountReports[0];
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', { ...report, baselineYear: 2021,
      betterClimateReportSetup: { ...report.betterClimateReportSetup, futureSetting: 'keep', initiativeNotes: [{ year: 2022, note: 'Keep notes' }] } }));
    const committed = vi.fn(), subscription = boundary.committedChange$.subscribe(committed);
    const saved = await actions.updateSetup(report.guid, { reportYear: 2023, betterClimate: { emissionsDisplay: 'market',
      includedFacilityGroups: [{ facilityId: 'facility', groups: [{ groupId: 'group', include: false }] }] } });
    expect(saved.baselineYear).toBe(2021); expect(saved.reportYear).toBe(2023);
    expect(saved.betterClimateReportSetup).toMatchObject({ futureSetting: 'keep', emissionsDisplay: 'market', initiativeNotes: [{ note: 'Keep notes' }] });
    expect(committed).toHaveBeenCalledOnce(); subscription.unsubscribe();
    const copy = await actions.copy(report.guid); await harness.reopen();
    const reports = await harness.getAll<IdbAccountReport & Record<string, unknown>>('accountReports');
    expect(reports.find(item => item.guid === copy.guid)?.betterClimateReportSetup).toEqual(saved.betterClimateReportSetup);
    expect(store.accountReports()).toHaveLength(2);
  });
  it('rejects invalid ownership/types and rolls back a failed write without publishing', async () => {
    const { actions, store, transactions, snapshot } = await setup(); const revision = store.revision();
    await expect(actions.updateSetup('account-report', { betterClimate: { includedFacilityGroups: [{ facilityId: 'elsewhere', include: true }] } })).rejects.toThrow('no longer available');
    await expect(actions.updateSetup('account-report', { betterClimate: { numberOfTopPerformers: 11 } })).rejects.toThrow('setting');
    await expect(actions.updateSetup('account-report', { baselineYear: NaN })).rejects.toThrow('valid baseline year');
    expect(store.revision()).toBe(revision);
    vi.spyOn(IndexedDbTransactionContext.prototype, 'put').mockRejectedValueOnce(new Error('Disk unavailable'));
    await expect(actions.updateSetup('account-report', { name: 'Rejected' })).rejects.toThrow();
    expect(store.revision()).toBe(revision); expect((await harness.getAll('accountReports'))[0]['name']).toBe(snapshot.accountReports[0].name);
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', { ...snapshot.accountReports[0], reportType: 'accountEmissionFactors' }));
    await expect(actions.updateSetup('account-report', { baselineYear: 2022 })).rejects.toThrow('belong');
  });
  it('preserves type, notes, periods and remapped selection GUIDs through backup import', async () => {
    const { actions, store, transactions } = await setup();
    await actions.updateSetup('account-report', { baselineYear: null, betterClimate: { selectMeterData: true } });
    const backup = new WorkspaceBackupSnapshotBuilder().buildAccountBackup(store.snapshot()!);
    const prepared = new BackupPreparationService().prepare(JSON.parse(JSON.stringify(backup)));
    const importer = new BackupImportCommandService(transactions, { setCurrentLoadingIndex: vi.fn(), setLoadingMessage: vi.fn() } as never);
    const owner = await importer.importAccountBackupFile(prepared, 0); await harness.reopen();
    const report = (await harness.getAll<IdbAccountReport & Record<string, unknown>>('accountReports')).find(item => item.accountId === owner.guid)!;
    expect(report.reportType).toBe('betterClimate'); expect(report.baselineYear).toBeUndefined(); expect(report.reportYear).toBe(2024);
    const selection = report.betterClimateReportSetup.includedFacilityGroups[0];
    expect(selection.facilityId).not.toBe('facility'); expect(selection.groups[0].groupId).not.toBe('group');
    expect((await harness.getAll('utilityMeterGroups')).some(group => group['guid'] === selection.groups[0].groupId)).toBe(true);
  });
});
