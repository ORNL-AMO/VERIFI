import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountReportSetupChanges } from '@data/account-workspace/account-report-setup.models';
import { mergeAccountSavingsSettings } from '@data/account-workspace/merge-account-savings-settings';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { AccountReportActionsService } from '../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../workbench/account-report-workbench-context.service';
import { reportAnalysisOptions, reportAnalysisToken } from '../workbench/account-report-workbench.models';
import { accountSavingsSnapshot, savingsBase } from './testing/savings-report-fixtures';
import { AccountSavingsReportEditor } from './savings-report-editor.service';

describe('account Savings editor', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });
  function setup() {
    vi.useFakeTimers();
    const snapshot = accountSavingsSnapshot(); snapshot.accountReports[0].accountSavingsReportSetup.includeAnnualResults = false;
    Object.assign(snapshot.accountReports[0].accountSavingsReportSetup, { futureOption: 'retained' });
    Object.assign(snapshot.accountReports[0].accountSavingsReportSetup.analysisTableColumns, { futureColumn: true });
    snapshot.facilities.push({ ...snapshot.facilities[0], id: 1002, guid: 'unselected' });
    snapshot.meters = [...snapshot.meters, { ...snapshot.meters[0], id: 1005, guid: 'unselected-meter', facilityId: 'unselected' }];
    snapshot.meterData = [...snapshot.meterData, ...snapshot.meterData.filter(row => row.year === 2024).map(row => ({ ...row,
      id: row.id! + 1000, guid: row.guid + '-unselected', year: 2028, meterId: 'unselected-meter', facilityId: 'unselected' }))];
    const store = new AccountWorkspaceStore(); store.publish(snapshot);
    const refresh = signal(false), fingerprint = signal('current');
    const updateSetup = vi.fn(async (_guid: string, changes: AccountReportSetupChanges) => {
      const latest = store.accountReports()[0];
      const report = { ...latest, ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.endMonth !== undefined ? { endMonth: changes.endMonth ?? undefined } : {}),
        ...(changes.endYear !== undefined ? { endYear: changes.endYear ?? undefined } : {}),
        accountSavingsReportSetup: { ...mergeAccountSavingsSettings(latest.accountSavingsReportSetup, changes.savings ?? {}),
          ...(changes.analysis !== undefined ? { analysisItemId: changes.analysis?.analysisGuid } : {}) } };
      store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [report] }] }); return report;
    });
    TestBed.configureTestingModule({ providers: [AccountSavingsReportEditor,
      { provide: AccountReportActionsService, useValue: { updateSetup } },
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => of(savingsBase(snapshot)), currentInputFingerprint: fingerprint } },
      { provide: AccountReportWorkbenchContext, useValue: { workspace: store, key: signal('account:report'), needsPairRefresh: refresh,
        report: computed(() => store.accountReports()[0]), savedAnalysisValue: computed(() => {
          const guid = store.accountReports()[0].accountSavingsReportSetup.analysisItemId;
          return guid ? reportAnalysisToken({ scope: 'account', analysisGuid: guid }) : null;
        }), analysisOptions: computed(() => reportAnalysisOptions(store.accountReports()[0], store.snapshot()!)) } }
    ] });
    const editor = TestBed.inject(AccountSavingsReportEditor); TestBed.tick();
    return { editor, store, updateSetup, refresh, fingerprint };
  }
  it('hydrates without writing, excludes unselected facility years, and gates stale periods', () => {
    const { editor, updateSetup, fingerprint } = setup();
    expect(editor.draft().settings.includeAnnualResults).toBe(false);
    expect(editor.years()).toEqual([2023, 2024]); expect(editor.setupValid()).toBe(true);
    expect(updateSetup).not.toHaveBeenCalled();
    editor.form.controls.settings.controls.endMonth.setValue(null); expect(editor.setupValid()).toBe(false);
    editor.discard(); fingerprint.set('changed'); expect(editor.setupValid()).toBe(false);
  });
  it('merges only edited columns and rebases concurrent period and visibility changes', async () => {
    const { editor, store, updateSetup } = setup();
    editor.form.controls.settings.controls.analysisTableColumns.controls.bankedSavings.setValue(true);
    const latest = { ...structuredClone(store.accountReports()[0]), endYear: 2024 }; latest.accountSavingsReportSetup.includeFacilityResults = false;
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [latest] }] }); TestBed.tick();
    expect(await editor.flush()).toBe(true); TestBed.tick();
    expect(updateSetup).toHaveBeenCalledExactlyOnceWith('report', { savings: { analysisTableColumns: { bankedSavings: true } } });
    expect(store.accountReports()[0].accountSavingsReportSetup).toMatchObject({ futureOption: 'retained', analysisTableColumns: { futureColumn: true } });
    expect(editor.draft().settings).toMatchObject({ endYear: 2024, includeFacilityResults: false, analysisTableColumns: { bankedSavings: true } });
  });
  it('retains failed drafts and preserves edits made during an older save', async () => {
    const { editor, updateSetup } = setup();
    updateSetup.mockRejectedValueOnce(new Error('Save failed'));
    editor.name.setValue('First'); expect(await editor.flush()).toBe(false); expect(editor.error()).toBe('Save failed');
    const persist = updateSetup.getMockImplementation()!; let release!: () => void;
    updateSetup.mockImplementationOnce(async (...args) => { await new Promise<void>(resolve => release = resolve); return persist(...args); });
    editor.retry(); const saving = editor.flush(); editor.name.setValue('Second'); release();
    expect(await saving).toBe(true); TestBed.tick(); expect(editor.name.value).toBe('Second');
    expect(updateSetup).toHaveBeenLastCalledWith('report', { name: 'Second' });
  });
  it('requires explicit pair refresh and holds pending edits during deletion', async () => {
    const { editor, updateSetup, refresh } = setup(); refresh.set(true); expect(editor.setupValid()).toBe(false);
    editor.name.setValue('Keep'); expect(await editor.beginDeletion()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000); expect(updateSetup).not.toHaveBeenCalled();
    editor.cancelDeletion(); expect(await editor.flush()).toBe(true);
  });
});
