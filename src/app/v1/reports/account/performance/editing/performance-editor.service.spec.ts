import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { vi } from 'vitest';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewIdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountReportActionsService } from '../../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from './performance-editor.service';
import { accountReportSnapshot } from '../../testing/account-report-test-fixtures';
import { reportAnalysisOptions, reportAnalysisToken } from '../../workbench/account-report-workbench.models';

describe('PerformanceEditor', () => {
  let store: AccountWorkspaceStore;
  let editor: PerformanceEditor;
  let updateSetup: ReturnType<typeof vi.fn>;
  const token = (guid: string) => reportAnalysisToken({ scope: 'account', analysisGuid: guid });
  beforeEach(() => {
    vi.useFakeTimers(); store = new AccountWorkspaceStore();
    const snapshot = accountReportSnapshot();
    snapshot.accountReports[0].reportType = 'performance';
    snapshot.accountReports[0].performanceReportSetup.analysisItemId = 'account-analysis';
    const meter = getNewIdbUtilityMeter(snapshot.facilities[0].guid, snapshot.account.guid, true, 'MMBtu');
    store.publish({ ...snapshot, meters: [meter], meterData: [{ ...getNewIdbUtilityMeterData(meter, []), year: 2018 }] });
    updateSetup = vi.fn(async (_guid, changes) => {
      const latest = store.accountReports()[0];
      const report = { ...latest, ...(changes.reportYear !== undefined ? { reportYear: changes.reportYear ?? undefined } : {}),
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        performanceReportSetup: { ...latest.performanceReportSetup, ...changes.performance,
          ...(changes.analysis !== undefined ? { analysisItemId: changes.analysis?.analysisGuid } : {}) } };
      store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [report] }] }); return report;
    });
    TestBed.configureTestingModule({ providers: [PerformanceEditor,
      { provide: AccountReportActionsService, useValue: { updateSetup } },
      { provide: AccountReportWorkbenchContext, useValue: { workspace: store, key: signal('account-a:report'), guid: () => 'account-report',
        report: computed(() => store.accountReports()[0]), usesAnalysis: () => true,
        savedAnalysisValue: computed(() => store.accountReports()[0].performanceReportSetup.analysisItemId ? token(store.accountReports()[0].performanceReportSetup.analysisItemId) : null),
        analysisOptions: computed(() => reportAnalysisOptions(store.accountReports()[0], store.snapshot()!)), needsPairRefresh: () => false, findings: signal([]) } }
    ] }); editor = TestBed.inject(PerformanceEditor); TestBed.tick();
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });
  it('saves only explicit field edits when a committed refresh changes the analysis link', async () => {
    editor.form.controls.name.setValue('Renamed');
    const latest = { ...store.accountReports()[0], reportYear: 2030, performanceReportSetup: { ...store.accountReports()[0].performanceReportSetup, analysisItemId: 'externally-selected' } };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [latest] }] }); TestBed.tick();
    expect(await editor.flush()).toBe(true); TestBed.tick();
    expect(updateSetup).toHaveBeenCalledExactlyOnceWith('account-report', { name: 'Renamed' });
    expect(store.accountReports()[0].performanceReportSetup.analysisItemId).toBe('externally-selected'); expect(store.accountReports()[0].reportYear).toBe(2030);
    expect(editor.form.controls.analysis.value).toBe(token('externally-selected'));
  });
  it('refreshes untouched analysis controls even when the committed publication renders before a delayed save resolves', async () => {
    let resolve!: (report: ReturnType<typeof accountReportSnapshot>['accountReports'][number]) => void;
    updateSetup.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    editor.form.controls.name.setValue('Renamed'); const saving = editor.flush();
    const committed = { ...store.accountReports()[0], name: 'Renamed', performanceReportSetup: { ...store.accountReports()[0].performanceReportSetup, analysisItemId: 'external-analysis' } };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [committed] }] }); TestBed.tick();
    resolve(committed); expect(await saving).toBe(true);
    expect(editor.form.controls.analysis.value).toBe(token('external-analysis'));
    expect(updateSetup).toHaveBeenCalledExactlyOnceWith('account-report', { name: 'Renamed' });
  });
  it('serializes a return to the original field values while an earlier save is in flight', async () => {
    let resolve!: (report: ReturnType<typeof accountReportSnapshot>['accountReports'][number]) => void;
    const original = store.accountReports()[0];
    updateSetup.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    editor.form.patchValue({ name: 'First', analysis: null });
    const first = editor.flush();
    editor.form.patchValue({ name: original.name, analysis: token('account-analysis') });
    expect(editor.flush()).toBe(first);
    const committed = { ...original, name: 'First', performanceReportSetup: { ...original.performanceReportSetup, analysisItemId: undefined } };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [committed] }] }); resolve(committed);
    expect(await first).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { name: original.name, analysis: { scope: 'account', analysisGuid: 'account-analysis' } });
    expect(store.accountReports()[0].name).toBe(original.name); expect(store.accountReports()[0].performanceReportSetup.analysisItemId).toBe('account-analysis');
  });
  it('saves option and year changes while retaining incomplete selections', async () => {
    expect(updateSetup).not.toHaveBeenCalled();
    editor.form.controls.performance.controls.numberOfTopPerformers.setValue(0);
    editor.form.controls.performance.controls.includeSavings.setValue(false);
    expect(await editor.flush()).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { performance: { numberOfTopPerformers: 0, includeSavings: false } });
    editor.form.controls.performance.controls.reportYear.setValue(null);
    expect(await editor.flush()).toBe(true); expect(editor.setupValid()).toBe(false);
    editor.form.controls.performance.controls.reportYear.setValue(2018);
    expect(await editor.flush()).toBe(true); expect(editor.setupValid()).toBe(true);
    editor.form.controls.performance.controls.numberOfTopPerformers.setValue(11);
    expect(await editor.flush()).toBe(false); expect(editor.state()).toBe('invalid');
  });
  it('saves independent content choices without changing metric or section settings', async () => {
    editor.form.controls.performance.patchValue({ includeOverview: false, includeFacilityTable: false,
      includeFacilityContributionChart: false, includeGroupRankings: false });
    expect(await editor.flush()).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { performance: { includeOverview: false,
      includeFacilityTable: false, includeFacilityContributionChart: false, includeGroupRankings: false } });
    expect(store.accountReports()[0].performanceReportSetup.includeFacilityPerformanceDetails).toBe(true);
    expect(store.accountReports()[0].performanceReportSetup.includeContribution).toBe(true);
  });
  it('preserves failed drafts and retries without overwriting newer fields', async () => {
    updateSetup.mockRejectedValueOnce(new Error('Write failed'));
    editor.form.controls.performance.controls.includeActual.setValue(true);
    expect(await editor.flush()).toBe(false);
    expect(editor.form.controls.performance.controls.includeActual.value).toBe(true);
    expect(editor.error()).toContain('Write failed');
    editor.retry(); await editor.flush();
    expect(store.accountReports()[0].performanceReportSetup.includeActual).toBe(true);
  });
});
