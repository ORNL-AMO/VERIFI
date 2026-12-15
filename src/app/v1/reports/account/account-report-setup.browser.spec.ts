import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { vi } from 'vitest';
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
import { accountReportAnalysisGuid } from '@data/account-workspace/account-report-setup.models';
import { accountReportReferencesAnalysis, IdbAccountReport } from '@data/models/idbModels/accountReport';
import { buildSingleFacilityAnalysisPair, isSingleFacilityAnalysisPair } from '@data/account-workspace/single-facility-analysis-pairs';
import { AccountReportActionsService } from './account-report-actions.service';
import { accountReportSnapshot } from './testing/account-report-test-fixtures';
import { setupAccountReportWorkbench } from './testing/account-report-workbench-test-setup';
import { expectReportSetupSections } from '../testing/report-setup-browser-assertions';

describe('account report Setup section presentation', () => {
  afterEach(async () => { TestBed.resetTestingModule(); await page.viewport(1280, 720); });
  for (const [theme, classes, width] of [
    ['light', [], 1100], ['dark', ['v1-theme-dark'], 760],
    ['high-contrast', ['v1-theme-dark', 'v1-contrast-strong'], 420]
  ] as const) {
    it.each(['energy', 'water', 'performance', 'dataOverview'] as const)(
      'connects %s Setup sections in ' + theme, async variant => {
        await page.viewport(width, 900);
        const snapshot = accountReportSnapshot();
        snapshot.accountReports[0].reportType = variant === 'energy' || variant === 'water' ? 'betterPlants' : variant;
        snapshot.accountReports[0].betterPlantsReportSetup.analysisItemId = 'account-analysis';
        snapshot.accountAnalyses[0].analysisCategory = variant === 'water' ? 'water' : 'energy';
        const view = await setupAccountReportWorkbench(snapshot);
        await view.open();
        const host = view.harness.fixture.nativeElement as HTMLElement;
        host.classList.add('v1-root', ...classes);
        Object.assign(host.style, {
          display: 'block', width: `${width}px`, height: '850px', overflow: 'auto',
          '--v1-rail-width': '0px', '--v1-section-nav-width': '0px',
          '--v1-support-panel-width': '0px', '--v1-header-height': '0px'
        });
        Object.assign(host.querySelector<HTMLElement>('app-account-report-workbench')!.style,
          { display: 'flex', overflow: 'visible', minHeight: '100%' });
        view.harness.detectChanges();
        const setup = host.querySelector<HTMLElement>('.report-section.report-setup')!;
        const sectionCounts = { water: 5, energy: 4, performance: 3, dataOverview: 2 };
        expectReportSetupSections(setup, sectionCounts[variant]);
        host.classList.add('v1-corners-square');
        expectReportSetupSections(setup, sectionCounts[variant]);
        host.classList.remove('v1-corners-square');
        const name = setup.querySelector<HTMLInputElement>('#account-report-name')!;
        const year = setup.querySelector<HTMLSelectElement>('#better-plants-report-year');
        if (year) {
          expect(year.closest('.report-setup-section')).toBe(name.closest('.report-setup-section'));
          if (width > 992) {
            expect(year.getBoundingClientRect().left).toBeGreaterThan(name.getBoundingClientRect().right);
          } else {
            expect(year.getBoundingClientRect().top).toBeGreaterThanOrEqual(name.getBoundingClientRect().bottom);
          }
        }
        name.scrollIntoView(); name.focus(); await userEvent.keyboard('{Tab}');
        expect(document.activeElement).not.toBe(name);
        const deletion = host.querySelector<HTMLElement>('app-report-setup-delete')!;
        expect(deletion.getBoundingClientRect().top).toBeCloseTo(setup.getBoundingClientRect().bottom, 0);
        expect(deletion.querySelector('button')!.textContent).toContain('Delete report');
        expect(host.scrollWidth).toBeLessThanOrEqual(width + 1);
        expect(view.updateSetup).not.toHaveBeenCalled();
      }
    );
  }
});

describe('account report setup transactions in Chromium', () => {
  let harness: IndexedDbTestHarness;
  afterEach(async () => { vi.restoreAllMocks(); await harness?.destroy(); });
  async function setup(snapshot = accountReportSnapshot()) {
    harness = await IndexedDbTestHarness.create('account-report-setup');
    await harness.seed({ accounts: [{ ...snapshot.account }], facilities: snapshot.facilities.map(item => ({ ...item })),
      analysisItems: snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: snapshot.accountAnalyses.map(item => ({ ...item })),
      accountReports: snapshot.accountReports.map(item => ({ ...item })) });
    const store = new AccountWorkspaceStore(); store.publish(snapshot, { facility: snapshot.facilities[0] });
    const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: harness.databaseName } });
    const access = new IndexedDbAccessService(harness.dbService);
    const repository = new AccountReportDbService(harness.dbService, access);
    const handler = new ReportCommandHandler(new FacilityReportsDbService(harness.dbService, access), repository, store, transactions);
    const boundary = new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService);
    const injector = Injector.create({ providers: [AccountReportActionsService, { provide: AccountWorkspaceStore, useValue: store },
      { provide: WorkspaceCommandBoundary, useValue: boundary }, { provide: ReportCommandHandler, useValue: handler }] });
    return { store, transactions, repository, handler, boundary, actions: injector.get(AccountReportActionsService) };
  }
  it('merges Savings period, content and columns into the latest durable record and rejects malformed edits atomically', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'accountSavings';
    const { actions, transactions, store } = await setup(snapshot);
    const original = snapshot.accountReports[0];
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', { ...original,
      accountSavingsReportSetup: { ...original.accountSavingsReportSetup, includeFacilityResults: false,
        analysisTableColumns: { ...original.accountSavingsReportSetup.analysisTableColumns, savingsUnbanked: true } } }));
    const saved = await actions.updateSetup(original.guid, { endMonth: 5, endYear: 2024, savings: { includeAnnualResults: false,
      analysisTableColumns: { bankedSavings: true } } });
    expect(saved).toMatchObject({ endMonth: 5, endYear: 2024, baselineYear: original.baselineYear,
      accountSavingsReportSetup: { includeFacilityResults: false, includeAnnualResults: false,
        analysisTableColumns: { bankedSavings: true, savingsUnbanked: true } } });
    const revision = store.revision();
    await expect(actions.updateSetup(original.guid, { name: 'Rejected', endMonth: 12 })).rejects.toThrow('valid end month');
    expect(store.revision()).toBe(revision);
    await harness.reopen();
    const reopened = (await harness.getAll('accountReports'))[0];
    expect(reopened['name']).toBe(saved.name); expect(reopened['accountSavingsReportSetup']).toEqual(saved.accountSavingsReportSetup);
    expect(reopened['endMonth']).toBe(5);
  });
  it.each(['betterPlants', 'performance', 'analysis', 'accountSavings'] as const)('edits only $value setup fields and preserves settings through copying and reopen', async type => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = type; snapshot.accountReports[0].baselineYear = 1990;
    const { actions, transactions, store } = await setup(snapshot);
    // Simulate an unrelated durable update after the workspace snapshot was published.
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', { ...snapshot.accountReports[0], reportYear: 2030 }));
    const selected = await actions.updateSetup('account-report', { name: ' Revised ', analysis: { scope: 'account', analysisGuid: 'account-analysis' } });
    expect(selected.name).toBe('Revised'); expect(selected.reportYear).toBe(2030);
    expect(selected.baselineYear).toBe(type === 'accountSavings' ? 1990 : 2018);
    expect(accountReportAnalysisGuid(selected)).toBe('account-analysis'); expect(accountReportReferencesAnalysis(selected, 'account-analysis')).toBe(true);
    expect(selected.dataOverviewReportSetup).toEqual(snapshot.accountReports[0].dataOverviewReportSetup);
    const copy = await actions.copy(selected.guid); await harness.reopen();
    const saved = (await harness.getAll('accountReports')).find(item => item.guid === copy.guid) as unknown as IdbAccountReport;
    expect(saved.reportType).toBe(type); expect(saved.reportYear).toBe(2030); expect(accountReportAnalysisGuid(saved)).toBe('account-analysis');
    expect(saved.dataOverviewReportSetup).toEqual(selected.dataOverviewReportSetup); expect(store.selectedFacility()?.guid).toBe('facility-a');
  });
  it('creates a missing hidden pair atomically without changing account or facility active selections', async () => {
    const snapshot = accountReportSnapshot(true); snapshot.accountAnalyses = []; snapshot.accountReports[0].analysisReportSetup.analysisItemId = undefined;
    const { actions, store, boundary } = await setup(snapshot); const commit = vi.fn(); const subscription = boundary.committedChange$.subscribe(commit);
    const selected = await actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } });
    expect(commit).toHaveBeenCalledTimes(1); expect(store.revision()).toBe(1);
    const pair = store.accountAnalyses().find(item => item.guid === selected.analysisReportSetup.analysisItemId)!;
    expect(isSingleFacilityAnalysisPair(pair, 'facility-a', 'facility-analysis')).toBe(true); expect(pair.isAnalysisVisited).toBe(false);
    expect(store.account()).toEqual(snapshot.account); expect(store.facilities()).toEqual(snapshot.facilities); expect(store.selectedFacility()?.guid).toBe('facility-a');
    await harness.reopen();
    const savedReports = await harness.getAll('accountReports'); const savedPairs = await harness.getAll('accountAnalysisItems');
    expect(savedReports[0]['analysisReportSetup']).toEqual(selected.analysisReportSetup); expect(savedPairs[0].guid).toBe(pair.guid); subscription.unsubscribe();
  });
  it('refreshes the report’s matching duplicate pair in place and leaves other pairs and references untouched', async () => {
    const snapshot = accountReportSnapshot(true), original = snapshot.accountAnalyses[0];
    snapshot.accountAnalyses = [{ ...original, id: 29, guid: 'older-pair' }, { ...original, name: 'Stale name', baselineYear: 2000 }];
    snapshot.accountReports = [...snapshot.accountReports, { ...snapshot.accountReports[0], id: 41, guid: 'other-report', analysisReportSetup: { ...snapshot.accountReports[0].analysisReportSetup, analysisItemId: 'older-pair' } }];
    const { actions, store } = await setup(snapshot);
    const updated = await actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } });
    expect(updated.analysisReportSetup.analysisItemId).toBe('account-analysis');
    expect(store.accountAnalyses().find(item => item.guid === 'account-analysis')).toMatchObject({ id: 30, name: 'Energy analysis', baselineYear: 2018 });
    expect(store.accountAnalyses().find(item => item.guid === 'older-pair')).toEqual(snapshot.accountAnalyses[0]);
    expect(store.accountReports()[1]).toEqual(snapshot.accountReports[1]);
    await actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } });
    expect((await harness.getAll('accountAnalysisItems'))).toHaveLength(2);
  });
  it('reuses an existing pair when no link is saved and rejects stale or foreign selection commands', async () => {
    const snapshot = accountReportSnapshot(true); snapshot.accountReports[0].analysisReportSetup.analysisItemId = undefined;
    const { actions, store } = await setup(snapshot);
    const result = await actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } });
    expect(result.analysisReportSetup.analysisItemId).toBe('account-analysis'); expect(store.accountAnalyses()).toHaveLength(1);
    await expect(actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-b', analysisGuid: 'facility-analysis' } })).rejects.toThrow();
    await expect(actions.updateSetup('account-report', { analysis: { scope: 'account', analysisGuid: 'account-analysis' } })).rejects.toThrow();
    await expect(actions.updateSetup('account-report', { name: ' ' })).rejects.toThrow();
    expect(store.revision()).toBe(1);
  });
  it('publishes an already-current durable pair over the stale workspace pair without rewriting it', async () => {
    const snapshot = accountReportSnapshot(true); snapshot.accountAnalyses[0].name = 'Stale workspace name';
    const { actions, store, transactions } = await setup(snapshot);
    const current = buildSingleFacilityAnalysisPair(snapshot.account, snapshot.facilities[0], snapshot.facilityAnalyses[0], snapshot.accountAnalyses[0]);
    await transactions.runTransaction(['accountAnalysisItems'], 'readwrite', tx => tx.put('accountAnalysisItems', current));
    const put = vi.spyOn(IndexedDbTransactionContext.prototype, 'put');
    await actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } });
    expect(store.accountAnalyses()[0]).toEqual(current);
    expect(put.mock.calls.some(([storeName]) => storeName === 'accountAnalysisItems')).toBe(false);
    expect(store.selectedFacility()?.guid).toBe('facility-a');
    expect(await harness.getAll('accountAnalysisItems')).toEqual([current]);
  });
  it.each([false, true])('saves and reopens water selections with energyIsSource false in single-facility mode: %s', async single => {
    const snapshot = accountReportSnapshot(single);
    snapshot.facilityAnalyses[0].analysisCategory = 'water'; snapshot.facilityAnalyses[0].energyIsSource = false;
    snapshot.accountAnalyses[0].analysisCategory = 'water'; snapshot.accountAnalyses[0].energyIsSource = false;
    snapshot.accountAnalyses[0].name = 'Stale water analysis';
    const { actions, store } = await setup(snapshot);
    const selection = single
      ? { scope: 'facility' as const, facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' }
      : { scope: 'account' as const, analysisGuid: 'account-analysis' };
    const updated = await actions.updateSetup('account-report', { analysis: selection });
    expect(accountReportAnalysisGuid(updated)).toBe('account-analysis');
    expect(store.accountAnalyses()[0]).toMatchObject({ analysisCategory: 'water', energyIsSource: false,
      name: single ? 'Energy analysis' : 'Stale water analysis' });
    expect(store.account()).toEqual(snapshot.account); expect(store.selectedFacility()?.guid).toBe('facility-a');
    await harness.reopen();
    expect((await harness.getAll('accountReports'))[0]['analysisReportSetup']).toEqual(updated.analysisReportSetup);
    expect((await harness.getAll('accountAnalysisItems'))[0]).toMatchObject({ guid: 'account-analysis', analysisCategory: 'water', energyIsSource: false });
  });
  it.each([false, true])('rejects site-energy selections in single-facility mode: %s', async single => {
    const snapshot = accountReportSnapshot(single);
    snapshot.facilityAnalyses[0].energyIsSource = false; snapshot.accountAnalyses[0].energyIsSource = false;
    const { actions, store } = await setup(snapshot);
    const selection = single
      ? { scope: 'facility' as const, facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' }
      : { scope: 'account' as const, analysisGuid: 'account-analysis' };
    await expect(actions.updateSetup('account-report', { name: 'Should not save', analysis: selection })).rejects.toThrow();
    expect(store.revision()).toBe(0);
    expect((await harness.getAll('accountReports'))[0]['name']).toBe('Saved account report');
  });
  it('rolls back a newly created pair if the report write fails and publishes nothing', async () => {
    const snapshot = accountReportSnapshot(true); snapshot.accountAnalyses = []; snapshot.accountReports[0].analysisReportSetup.analysisItemId = undefined;
    const { actions, store } = await setup(snapshot);
    const put = IndexedDbTransactionContext.prototype.put;
    vi.spyOn(IndexedDbTransactionContext.prototype, 'put').mockImplementation(function(storeName, record) {
      return storeName === 'accountReports' ? Promise.reject(new Error('Report write failed')) : put.call(this, storeName, record);
    });
    await expect(actions.updateSetup('account-report', { analysis: { scope: 'facility', facilityGuid: 'facility-a', analysisGuid: 'facility-analysis' } })).rejects.toThrow();
    expect(await harness.getAll('accountAnalysisItems')).toEqual([]);
    expect((await harness.getAll('accountReports'))[0]['analysisReportSetup']).toEqual(snapshot.accountReports[0].analysisReportSetup);
    expect(store.revision()).toBe(0); expect(store.hasPending()).toBe(false);
  });
  it('rejects setup commands queued before an account switch without touching durable records', async () => {
    const { actions, store, boundary } = await setup();
    let release!: () => void;
    const first = boundary.execute({ entityKind: 'accountReport', changeKind: 'update', label: 'Pending operation', publication: { mode: 'patch', buildPatch: () => ({}) } },
      () => new Promise<void>(resolve => { release = resolve; }));
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const queued = actions.updateSetup('account-report', { name: 'Stale edit' });
    const firstRejected = expect(first).rejects.toMatchObject({ code: 'stale-workspace' });
    const queuedRejected = expect(queued).rejects.toMatchObject({ code: 'stale-workspace' });
    const other = accountReportSnapshot(); store.publish({ ...other, account: { ...other.account, guid: 'account-b' }, accountReports: [] }); release();
    await firstRejected; await queuedRejected;
    expect((await harness.getAll('accountReports'))[0]['name']).toBe('Saved account report');
  });
  it('preserves a dangling reference on a name-only edit and clears only the active type when requested', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].analysisReportSetup.analysisItemId = 'missing';
    snapshot.accountReports[0].performanceReportSetup.analysisItemId = 'unrelated-saved-reference';
    const { actions } = await setup(snapshot);
    const renamed = await actions.updateSetup('account-report', { name: 'Renamed' });
    expect(renamed.analysisReportSetup.analysisItemId).toBe('missing');
    const cleared = await actions.updateSetup('account-report', { analysis: null });
    expect(cleared.analysisReportSetup.analysisItemId).toBeUndefined(); expect(cleared.performanceReportSetup.analysisItemId).toBe('unrelated-saved-reference');
  });
  it('merges Modeling flags and years without rewriting durable links or unrelated settings', async () => {
    const snapshot = accountReportSnapshot();
    const { actions, transactions } = await setup(snapshot);
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', {
      ...snapshot.accountReports[0], analysisReportSetup: { ...snapshot.accountReports[0].analysisReportSetup,
        analysisItemId: 'unavailable-saved-link', includeExecutiveSummary: false, compatibilityOption: 'preserved' }
    }));
    const saved = await actions.updateSetup('account-report', { reportYear: 2024,
      modeling: { includeProblemsInformation: false, includeDataValidationTables: false } });
    expect(saved.reportType).toBe('analysis'); expect(saved.reportYear).toBe(2024);
    expect(saved.analysisReportSetup).toEqual({ analysisItemId: 'unavailable-saved-link', includeProblemsInformation: false,
      includeExecutiveSummary: false, includeDataValidationTables: false, compatibilityOption: 'preserved' });
    const copy = await actions.copy(saved.guid); await harness.reopen();
    const stored = (await harness.getAll('accountReports')).find(report => report.guid === copy.guid)!;
    expect(stored['analysisReportSetup']).toEqual(saved.analysisReportSetup);
    expect(stored['reportType']).toBe('analysis'); expect(stored['reportYear']).toBe(2024);
    await expect(actions.updateSetup('account-report', { modeling: { includeProblemsInformation: null } as never })).rejects.toMatchObject({ code: 'validation-failed' });
    await expect(actions.updateSetup('account-report', { betterPlants: { includeAllYears: true } })).rejects.toMatchObject({ code: 'validation-failed' });
    await expect(actions.updateSetup('account-report', { reportYear: 2024.5 })).rejects.toMatchObject({ code: 'validation-failed' });
    expect((await harness.getAll('accountReports')).find(report => report.guid === saved.guid)!['analysisReportSetup']).toEqual(saved.analysisReportSetup);
  });
  it('keeps inherited chart selections when legacy table columns are edited and persists independent content options', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'performance';
    const settings = snapshot.accountReports[0].performanceReportSetup;
    settings.includeSavings = false; settings.includeContribution = false;
    delete settings.includeUtilitySavingsChart; delete settings.includeFacilitySavingsChart; delete settings.includeGroupSavingsChart;
    delete settings.includeUtilityContributionChart; delete settings.includeFacilityContributionChart; delete settings.includeGroupContributionChart;
    delete settings.includeFacilityHeatmap; delete settings.includeFacilityFocusedTrend; delete settings.includeGroupBreakdown; delete settings.includeGroupRankedChart;
    const { actions } = await setup(snapshot);
    const saved = await actions.updateSetup('account-report', { performance: { includeSavings: true, includeContribution: true,
      includeOverviewContributions: false, includeFacilityTable: false, includeFacilityRankings: false } });
    expect(saved.performanceReportSetup).toMatchObject({ includeSavings: true, includeContribution: true,
      includeUtilitySavingsChart: false, includeFacilitySavingsChart: false, includeGroupSavingsChart: false,
      includeUtilityContributionChart: false, includeFacilityContributionChart: false, includeGroupContributionChart: false,
      includeOverviewContributions: false, includeFacilityTable: false, includeFacilityRankings: false,
      includeFacilityHeatmap: false, includeFacilityFocusedTrend: false, includeGroupBreakdown: false, includeGroupRankedChart: false });
    await harness.reopen();
    const stored = (await harness.getAll('accountReports')).find(report => report.guid === saved.guid)!;
    expect(stored['performanceReportSetup']).toEqual(saved.performanceReportSetup);
  });
  it('persists independent performance table and heatmap selections through partial edits, copying and reopening', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'performance';
    const { actions } = await setup(snapshot);
    const choices = { includeFacilityActualTable: false, includeFacilityAdjustedTable: true,
      includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: true,
      includeUtilityActualTable: true, includeUtilityAdjustedTable: false, includeUtilitySavingsTable: true, includeUtilityContributionTable: false,
      includeGroupActualTable: false, includeGroupAdjustedTable: true, includeGroupSavingsTable: false, includeGroupContributionTable: true };
    const saved = await actions.updateSetup('account-report', { performance: choices });
    expect(saved.performanceReportSetup).toMatchObject(choices);
    const renamed = await actions.updateSetup(saved.guid, { name: 'Selected performance content' });
    expect(renamed.performanceReportSetup).toEqual(saved.performanceReportSetup);
    const copy = await actions.copy(saved.guid);
    await harness.reopen();
    const stored = await harness.getAll('accountReports');
    for (const guid of [saved.guid, copy.guid]) expect(stored.find(report => report.guid === guid)!['performanceReportSetup']).toEqual(saved.performanceReportSetup);
    await expect(actions.updateSetup(saved.guid, { performance: { includeFacilitySavingsHeatmap: 'true' } as never })).rejects.toMatchObject({ code: 'validation-failed' });
  });
  it.each([false, true])('preserves inherited additional graph visibility=%s when legacy trends change', async enabled => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'performance';
    const settings = snapshot.accountReports[0].performanceReportSetup;
    Object.assign(settings, { includeFacilitySavingsChart: enabled, includeFacilityContributionChart: false,
      includeGroupSavingsChart: enabled, includeGroupContributionChart: false });
    delete settings.includeFacilityHeatmap; delete settings.includeFacilityFocusedTrend; delete settings.includeGroupBreakdown; delete settings.includeGroupRankedChart;
    const { actions } = await setup(snapshot);
    const saved = await actions.updateSetup('account-report', { performance: { includeFacilitySavingsChart: !enabled, includeGroupSavingsChart: !enabled } });
    expect(saved.performanceReportSetup).toMatchObject({ includeFacilityHeatmap: enabled, includeFacilityFocusedTrend: enabled,
      includeGroupBreakdown: enabled, includeGroupRankedChart: enabled });
    const selected = await actions.updateSetup('account-report', { performance: { includeFacilityHeatmap: false,
      includeFacilityFocusedTrend: true, includeGroupBreakdown: false, includeGroupRankedChart: true } });
    await harness.reopen();
    expect((await harness.getAll('accountReports')).find(report => report.guid === saved.guid)!['performanceReportSetup']).toEqual(selected.performanceReportSetup);
    const copy = await actions.copy(saved.guid);
    expect(copy.performanceReportSetup).toEqual(selected.performanceReportSetup);
    await expect(actions.updateSetup(saved.guid, { performance: { includeGroupBreakdown: 'true' } as never })).rejects.toMatchObject({ code: 'validation-failed' });
  });
  it('merges Performance options with durable settings, preserving links through copy and reopen', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'performance';
    const { actions, transactions } = await setup(snapshot);
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', {
      ...snapshot.accountReports[0], performanceReportSetup: { ...snapshot.accountReports[0].performanceReportSetup,
        analysisItemId: 'unavailable-saved-link', includeSavings: false, compatibilityOption: 'preserved' }
    }));
    const saved = await actions.updateSetup('account-report', { reportYear: 2018, performance: { includeActual: true, numberOfTopPerformers: 0 } });
    expect(saved.performanceReportSetup).toMatchObject({ analysisItemId: 'unavailable-saved-link', includeSavings: false,
      compatibilityOption: 'preserved', includeActual: true, numberOfTopPerformers: 0 });
    const copy = await actions.copy(saved.guid); await harness.reopen();
    expect((await harness.getAll('accountReports')).find(item => item.guid === copy.guid)).toMatchObject({ reportYear: 2018, performanceReportSetup: saved.performanceReportSetup });
    for (const options of [{ numberOfTopPerformers: 11 }, { numberOfTopPerformers: '2' }, { includeSavings: null }, { analysisItemId: 'foreign' }]) {
      await expect(actions.updateSetup('account-report', { name: 'Not committed', performance: options as never })).rejects.toMatchObject({ code: 'validation-failed' });
    }
    await expect(actions.updateSetup('account-report', { modeling: { includeExecutiveSummary: false } })).rejects.toThrow();
    expect((await harness.getAll('accountReports')).find(item => item.guid === saved.guid)!['name']).toBe(saved.name);
  });
  it('rejects Modeling patches on other account report formats', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'betterPlants';
    const { actions } = await setup(snapshot);
    await expect(actions.updateSetup('account-report', { name: 'Not committed', modeling: { includeExecutiveSummary: false } })).rejects.toMatchObject({ code: 'validation-failed' });
    expect((await harness.getAll('accountReports'))[0]['name']).toBe(snapshot.accountReports[0].name);
  });
  it('merges Better Plants edits with durable settings and rejects invalid option patches', async () => {
    const snapshot = accountReportSnapshot(); snapshot.accountReports[0].reportType = 'betterPlants';
    const { actions, transactions } = await setup(snapshot);
    await transactions.runTransaction(['accountReports'], 'readwrite', tx => tx.put('accountReports', {
      ...snapshot.accountReports[0], betterPlantsReportSetup: { ...snapshot.accountReports[0].betterPlantsReportSetup, methodologyNotes: 'Concurrent notes' }
    }));
    const saved = await actions.updateSetup('account-report', { reportYear: 2025, betterPlants: { includeAllYears: true, modificationNotes: 'New projects', baselineYearWaterPilotGoal: 0 } });
    expect(saved.betterPlantsReportSetup).toMatchObject({ methodologyNotes: 'Concurrent notes', includeAllYears: true, modificationNotes: 'New projects', baselineYearWaterPilotGoal: 0 });
    expect(saved.reportYear).toBe(2025);
    await expect(actions.updateSetup('account-report', { betterPlants: { analysisItemId: 'foreign' } as never })).rejects.toThrow('invalid');
    await expect(actions.updateSetup('account-report', { reportYear: 2025.5 })).rejects.toThrow('valid report year');
    await harness.reopen();
    expect((await harness.getAll('accountReports'))[0]).toMatchObject({ reportYear: 2025, betterPlantsReportSetup: { methodologyNotes: 'Concurrent notes', modificationNotes: 'New projects' } });
  });

});
