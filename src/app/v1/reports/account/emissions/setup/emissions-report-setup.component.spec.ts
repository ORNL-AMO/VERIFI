import { TestBed } from '@angular/core/testing';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';
import { EmissionsReportService } from '../emissions-report.service';

describe('Emissions Setup', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.unstubAllGlobals(); });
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
    const group = root.querySelector<HTMLButtonElement>('.group-selections button')!;
    expect(group.getAttribute('aria-pressed')).toBe('true'); group.click(); view.harness.detectChanges();
    expect(service.editor.setupValid()).toBe(false); expect(root.textContent).toContain('Choose available meter data to continue.');
    expect(root.querySelector('footer button[disabled]')?.textContent).toContain('Continue');
    expect(await service.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].betterClimateReportSetup.includedFacilityGroups[0].groups[0].include).toBe(false);
  });
});
