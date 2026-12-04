import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountReportSetupChanges } from '@data/account-workspace/account-report-setup.models';
import { mergeEmissionsReportSettings } from '@data/account-workspace/merge-emissions-report-settings';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { AccountReportActionsService } from '../../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { EmissionsReportEditor } from './emissions-report-editor.service';

describe('Emissions typed editing', () => {
  afterEach(() => TestBed.resetTestingModule());
  function setup() {
    const snapshot = emissionsReportFixture(), store = new AccountWorkspaceStore(); store.publish(snapshot);
    const updateSetup = vi.fn(async (_guid: string, changes: AccountReportSetupChanges) => {
      const latest = store.accountReports()[0];
      const saved = { ...latest, ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.baselineYear !== undefined ? { baselineYear: changes.baselineYear ?? undefined } : {}),
        ...(changes.reportYear !== undefined ? { reportYear: changes.reportYear ?? undefined } : {}),
        betterClimateReportSetup: changes.betterClimate ? mergeEmissionsReportSettings(latest.betterClimateReportSetup,
          changes.betterClimate, store.facilities(), store.meterGroups()) : latest.betterClimateReportSetup };
      store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [saved] }] }); return saved;
    });
    TestBed.configureTestingModule({ providers: [EmissionsReportEditor,
      { provide: AccountReportActionsService, useValue: { updateSetup } },
      { provide: AccountReportWorkbenchContext, useValue: { workspace: store, key: () => 'account:account-report',
        report: computed(() => store.accountReports()[0]) } }
    ] });
    const editor = TestBed.inject(EmissionsReportEditor); TestBed.tick();
    return { editor, updateSetup, store, snapshot };
  }
  it('hydrates without writing, persists incomplete periods, and permits a baseline-only period', async () => {
    const { editor, updateSetup } = setup();
    expect(editor.setupValid()).toBe(true); expect(await editor.flush()).toBe(true); expect(updateSetup).not.toHaveBeenCalled();
    editor.form.controls.reportYear.setValue(2022);
    expect(editor.setupValid()).toBe(true); expect(await editor.flush()).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { reportYear: 2022 });
    editor.form.controls.baselineYear.setValue(null);
    expect(editor.setupValid()).toBe(false); expect(await editor.flush()).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { baselineYear: null });
    editor.form.controls.baselineYear.setValue(Infinity); expect(await editor.flush()).toBe(false);
  });
  it('sends individual facility/group edits without replacing the complete saved selection', async () => {
    const { editor, updateSetup } = setup();
    editor.form.controls.settings.controls.selectMeterData.setValue(true);
    editor.toggleFacility('facility', 'group');
    expect(editor.setupValid()).toBe(false); expect(await editor.flush()).toBe(true);
    expect(updateSetup).toHaveBeenLastCalledWith('account-report', { betterClimate: { selectMeterData: true,
      includedFacilityGroups: [{ facilityId: 'facility', include: undefined, groups: [{ groupId: 'group', include: false }] }] } });
  });
  it('rebases untouched fields while preserving and serializing edits made during a save', async () => {
    const { editor, updateSetup, store } = setup();
    let complete!: (report: IdbAccountReport) => void;
    updateSetup.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    editor.form.controls.name.setValue('First'); const saving = editor.flush();
    editor.form.controls.name.setValue('Latest');
    const committed = { ...store.accountReports()[0], name: 'First', baselineYear: 2021 };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [committed] }] }); complete(committed);
    expect(await saving).toBe(true); expect(updateSetup).toHaveBeenCalledTimes(2);
    expect(updateSetup.mock.calls[1][1]).toEqual({ name: 'Latest' });
    expect(editor.draft()).toMatchObject({ name: 'Latest', baselineYear: 2021 });
  });
  it('retains failed drafts for retry and does not rebase a destroyed editor', async () => {
    const { editor, updateSetup, store } = setup();
    updateSetup.mockRejectedValueOnce(new Error('Disk unavailable'));
    editor.form.controls.name.setValue('Retained'); expect(await editor.flush()).toBe(false);
    expect(editor.error()).toBe('Disk unavailable'); editor.retry(); expect(await editor.flush()).toBe(true);
    let complete!: (report: IdbAccountReport) => void;
    updateSetup.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    editor.form.controls.name.setValue('Submitted'); const saving = editor.flush();
    editor.form.controls.name.setValue('Newer'); TestBed.resetTestingModule(); complete(store.accountReports()[0]);
    expect(await saving).toBe(false); expect(editor.form.controls.name.value).toBe('Newer');
  });
});
