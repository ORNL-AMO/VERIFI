import { Component, inject } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { setupAccountReportWorkbench } from '../testing/account-report-workbench-test-setup';
import { EmissionsReportService } from './emissions-report.service';

@Component({ standalone: true, imports: [PortalModule], host: { style: 'display:contents' },
  template: '<div class="v1-root" style="display:contents"><ng-container [cdkPortalOutlet]="modal.activePortal()"/></div>' })
class EmissionsPortalHost { readonly modal = inject(ModalPortalService); }

describe('Emissions report in Chromium', () => {
  afterEach(async () => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.unstubAllGlobals(); await page.viewport(1280, 900); });
  it.each([
    ['light', [], 1280], ['dark', ['v1-theme-dark'], 760], ['high contrast', ['v1-theme-dark', 'v1-contrast-strong'], 390]
  ] as const)('saves Setup, renders calendarized results and charts, and presents in %s', async (_theme, classes, width) => {
    // UI journeys use the supported synchronous path; the production calendarization Worker
    // has its own native contract suite, with module URLs served directly by the browser runner.
    vi.stubGlobal('Worker', undefined);
    vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Exercise window fallback'));
    await page.viewport(width, 1000);
    const snapshot = emissionsReportFixture();
    const view = await setupAccountReportWorkbench(snapshot, [
      { provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } },
      { provide: WorkspaceCalendarizationService, useClass: WorkspaceCalendarizationService }
    ]);
    const workbench = await view.open(), session = workbench.workbench.session()!;
    const service = session.injector.get(EmissionsReportService);
    const root: HTMLElement = view.harness.fixture.nativeElement;
    root.className = ['v1-root', 'v1-palette-blueprint', ...classes].join(' ');
    Object.assign(root.style, { width: '100%', minWidth: '0', display: 'block' });
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.years()).toEqual([2022, 2023, 2024]); });
    expect(view.updateSetup).not.toHaveBeenCalled();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Emissions revised');
    await page.getByRole('link', { name: 'Continue', exact: true }).click();
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.state().state).toBe('ready'); });
    expect(workbench.workbench.session()).toBe(session); expect(view.store.accountReports()[0].name).toBe('Emissions revised');
    expect(root.querySelectorAll('.document-section')).toHaveLength(9);
    expect(root.textContent).toContain('Scope 2 Location Based Facility Emissions');
    expect(root.querySelector('footer app-report-output-actions')).not.toBeNull();
    expect(root.querySelector('footer app-report-output-actions')?.textContent).toContain('PDF');
    expect(root.querySelector('footer app-report-output-actions')?.textContent).toContain('Excel');
    expect(root.querySelector('footer')?.textContent).not.toContain('Back to reports');
    const chart = root.querySelector<HTMLElement>('.report-chart')!; chart.scrollIntoView();
    await vi.waitFor(() => expect(chart.querySelector('canvas')).not.toBeNull());
    expect(root.querySelectorAll('.chart-heading button')).toHaveLength(root.querySelectorAll('.report-chart').length);
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    chart.parentElement!.querySelector<HTMLButtonElement>('.chart-heading button')!.click();
    expect(download).toHaveBeenCalledOnce();
    const link = download.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe('Emissions-revised---Absolute-Emissions-Metric-tonne-CO-e.png');
    expect(link.href).toMatch(/^data:image\/png;base64,/);
    const image = new Image(); image.src = link.href; await image.decode();
    expect(image.naturalWidth).toBeGreaterThan(0); expect(image.naturalHeight).toBeGreaterThan(0);
    download.mockRestore();
    expect(root.querySelector('details')).toBeNull();
    expect(root.querySelectorAll('.report-document')).toHaveLength(9);
    expect(chart.parentElement!.querySelectorAll('.chart-data tbody tr')).toHaveLength(3);
    const documentSurface = root.querySelector<HTMLElement>('.report-document')!;
    expect(documentSurface.scrollWidth).toBeLessThanOrEqual(documentSurface.clientWidth + 1);
    await page.screenshot({ path: `../../../../../../.angular/emissions-${_theme.replace(' ', '-')}.png` });
    const mount = root.parentElement!;
    const portal = TestBed.createComponent(EmissionsPortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    await vi.waitFor(() => { view.harness.detectChanges(); expect(root.querySelector('footer')?.textContent).toContain('Present'); });
    const present = [...root.querySelectorAll<HTMLButtonElement>('footer button')].find(button => button.textContent?.trim() === 'Present')!;
    const writes = view.updateSetup.mock.calls.length, revision = view.store.revision();
    present.focus(); present.click(); await portal.whenStable();
    expect(portal.nativeElement.querySelectorAll('.report-document')).toHaveLength(9);
    await page.getByRole('button', { name: 'Close presentation', exact: true }).click(); await portal.whenStable();
    expect(document.activeElement).toBe(present); expect(view.updateSetup).toHaveBeenCalledTimes(writes); expect(view.store.revision()).toBe(revision);
    portal.destroy();
  });
});
