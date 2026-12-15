import { TestBed } from '@angular/core/testing';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';
import { EmissionsReportService } from '../emissions-report.service';
import { getEmissionsReportSetup, IdbAccountReport } from '@data/models/idbModels/accountReport';

describe('Emissions Setup', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });
  it('opens omitted saved settings with defaults and generates the report without saving a repair', async () => {
    vi.stubGlobal('Worker', undefined);
    const snapshot = emissionsReportFixture();
    delete (snapshot.accountReports[0] as Partial<IdbAccountReport>).betterClimateReportSetup;
    const saved = structuredClone(snapshot.accountReports[0]);
    const view = await setupAccountReportWorkbench(snapshot, [{ provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } }]);
    const workbench = await view.open(), service = workbench.workbench.session()!.injector.get(EmissionsReportService);
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.years()).toHaveLength(3); });
    expect(service.editor.draft().settings).toEqual(getEmissionsReportSetup());
    const root: HTMLElement = view.harness.fixture.nativeElement;
    expect(root.querySelector<HTMLInputElement>('input[type="radio"]')!.checked).toBe(true);
    await view.open('account-report', 'report');
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.state().state).toBe('ready'); });
    expect(service.exportSnapshot()!.report.betterClimateReportSetup).toEqual(getEmissionsReportSetup());
    expect(view.updateSetup).not.toHaveBeenCalled();
    expect(view.store.accountReports()[0]).toEqual(saved);
  });
  it.each([false, true])('keeps report-data and goal radio selections independent with selectMeterData=%s', async selectMeterData => {
    vi.stubGlobal('Worker', undefined);
    const snapshot = emissionsReportFixture();
    snapshot.accountReports[0].betterClimateReportSetup.selectMeterData = selectMeterData;
    const view = await setupAccountReportWorkbench(snapshot, [{ provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } }]);
    const workbench = await view.open();
    const editor = workbench.workbench.session()!.injector.get(EmissionsReportService).editor;
    const root: HTMLElement = view.harness.fixture.nativeElement;
    const [allMeters, selectedGroups, market, location] = root.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    const selectedData = selectMeterData ? selectedGroups : allMeters;

    for (const goal of [market, location, market]) {
      goal.click();
      expect(goal.checked).toBe(true);
      expect(selectedData.checked).toBe(true);
      expect(editor.draft().settings.selectMeterData).toBe(selectMeterData);
      view.harness.detectChanges();
      expect(selectedData.checked).toBe(true);
    }

    const otherData = selectMeterData ? allMeters : selectedGroups;
    otherData.click();
    expect(otherData.checked).toBe(true);
    expect(market.checked).toBe(true);
    expect(editor.draft().settings.emissionsDisplay).toBe('market');
    expect(await editor.flush()).toBe(true);
    view.harness.detectChanges();
    expect(otherData.checked).toBe(true);
    expect(market.checked).toBe(true);
    expect(view.store.accountReports()[0].betterClimateReportSetup).toMatchObject({ selectMeterData: !selectMeterData, emissionsDisplay: 'market' });
  });

  it('retains unavailable years, edits typed group selections, and guards progression', async () => {
    vi.stubGlobal('Worker', undefined);
    const snapshot = emissionsReportFixture(); snapshot.accountReports[0].baselineYear = 2020;
    const view = await setupAccountReportWorkbench(snapshot, [{ provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } }]);
    const workbench = await view.open(), service = workbench.workbench.session()!.injector.get(EmissionsReportService);
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.years()).toHaveLength(3); });
    const root: HTMLElement = view.harness.fixture.nativeElement;
    expect(root.querySelector<HTMLSelectElement>('#emissions-baseline')?.selectedOptions[0].textContent).toContain('2020 (saved)');
    expect(view.updateSetup).not.toHaveBeenCalled(); expect(service.editor.setupValid()).toBe(true);
    service.editor.form.controls.settings.controls.selectMeterData.setValue(true); view.harness.detectChanges();
    let group = root.querySelector<HTMLInputElement>('.group-selections input')!;
    const facility = root.querySelector<HTMLInputElement>('.facility-selection__name input')!;
    expect(group.checked).toBe(true); group.click(); view.harness.detectChanges();
    expect(service.editor.setupValid()).toBe(false); expect(root.textContent).toContain('Choose available meter data to continue.');
    expect(root.querySelector('footer button[disabled]')?.textContent).toContain('Continue');
    expect(await service.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].betterClimateReportSetup.includedFacilityGroups[0].groups[0].include).toBe(false);
    facility.click(); view.harness.detectChanges();
    expect(root.querySelector('.group-selections')).toBeNull();
    facility.click(); view.harness.detectChanges();
    group = root.querySelector<HTMLInputElement>('.group-selections input')!;
    expect(group.matches(':disabled')).toBe(false);
    expect(group.checked).toBe(false);
    group.click(); view.harness.detectChanges();
    expect(service.editor.setupValid()).toBe(true);
    expect(await service.editor.beginDeletion()).toBe(true); view.harness.detectChanges();
    expect(facility.disabled).toBe(true); expect(group.disabled).toBe(true);
    service.editor.cancelDeletion(); view.harness.detectChanges();
    expect(facility.disabled).toBe(false); expect(group.disabled).toBe(false);
  });

  it('refreshes available groups without saving or replacing an existing checkbox control', async () => {
    vi.stubGlobal('Worker', undefined);
    const snapshot = emissionsReportFixture();
    snapshot.accountReports[0].betterClimateReportSetup.selectMeterData = true;
    const view = await setupAccountReportWorkbench(snapshot, [{ provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } }]);
    await view.open();
    const root: HTMLElement = view.harness.fixture.nativeElement;
    const original = root.querySelector<HTMLInputElement>('.group-selections input')!;
    const added = { ...snapshot.meterGroups[0], id: 81, guid: 'new-group', name: 'New group' };
    view.store.publishCommittedPatch({ collections: [{ collection: 'meterGroups', upsert: [added] }] });
    view.harness.detectChanges();
    const inputs = root.querySelectorAll<HTMLInputElement>('.group-selections input');
    expect(inputs).toHaveLength(2); expect(inputs[0]).toBe(original);
    expect(inputs[0].checked).toBe(true); expect(inputs[1].checked).toBe(false);
    expect(view.updateSetup).not.toHaveBeenCalled();
    view.store.publishCommittedPatch({ collections: [{ collection: 'meterGroups', deleteGuids: [added.guid] }] });
    view.harness.detectChanges();
    expect(root.querySelectorAll('.group-selections input')).toHaveLength(1);
    expect(view.updateSetup).not.toHaveBeenCalled();
  });
});
