import { Component, inject } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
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
    // Retain the v1 root's flex layout so its routed child owns workspace scrolling.
    Object.assign(root.style, { width: '75%', minWidth: '0', transform: 'translateZ(0)' });
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.years()).toEqual([2022, 2023, 2024]); });
    expect(view.updateSetup).not.toHaveBeenCalled();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Emissions revised');
    await page.getByRole('radio', { name: 'Select meter groups to include', exact: true }).click();
    const selectedData = root.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1];
    for (const goal of ['Location-based', 'Market-based']) {
      await page.getByRole('radio', { name: goal, exact: true }).click();
      expect(selectedData.checked).toBe(true);
      expect(service.editor.draft().settings.selectMeterData).toBe(true);
    }
    const facility = page.getByRole('checkbox', { name: 'Include facility ' + snapshot.facilities[0].name, exact: true });
    await facility.click();
    await vi.waitFor(() => { view.harness.detectChanges(); expect(root.querySelector('.group-selections')).toBeNull(); });
    await userEvent.keyboard(' ');
    await vi.waitFor(() => { view.harness.detectChanges(); expect(root.querySelector('.group-selections input')).not.toBeNull(); });
    const group = root.querySelector<HTMLInputElement>('.group-selections input')!;
    expect(group.checked).toBe(true);
    group.focus(); await userEvent.keyboard(' ');
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.editor.setupValid()).toBe(false); });
    await userEvent.keyboard(' ');
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.editor.setupValid()).toBe(true); });
    await page.getByRole('link', { name: 'Continue', exact: true }).click();
    await vi.waitFor(() => { view.harness.detectChanges(); expect(service.state().state).toBe('ready'); });
    expect(workbench.workbench.session()).toBe(session); expect(view.store.accountReports()[0].name).toBe('Emissions revised');
    expect(root.querySelectorAll('.document-section')).toHaveLength(9);
    const metricTable = root.querySelector('.column-groups')!.closest('table')!;
    const boundaries = metricTable.querySelectorAll<HTMLElement>('tbody tr:first-child .metric-group-start');
    expect(boundaries).toHaveLength(3);
    for (const boundary of boundaries) expect(getComputedStyle(boundary).borderInlineStartWidth).toBe('3px');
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
    const documents = root.querySelectorAll<HTMLElement>('.report-document');
    expect(documents).toHaveLength(9);
    expect(chart.parentElement!.querySelectorAll('.chart-data tbody tr')).toHaveLength(3);
    const documentSurface = root.querySelector<HTMLElement>('.report-document')!;
    expect(documentSurface.scrollWidth).toBeLessThanOrEqual(documentSurface.clientWidth + 1);
    const mount = root.parentElement!;
    const portal = TestBed.createComponent(EmissionsPortalHost); portal.autoDetectChanges();
    const portalRoot = portal.nativeElement as HTMLElement;
    portalRoot.querySelector<HTMLElement>('.v1-root')!.className = root.className;
    // The production shell keeps its portal outside the workspace's scroll/transform boundary.
    mount.appendChild(root); mount.appendChild(portalRoot);
    await vi.waitFor(() => { view.harness.detectChanges(); expect(root.querySelector('footer')?.textContent).toContain('Present'); });
    const present = [...root.querySelectorAll<HTMLButtonElement>('footer button')].find(button => button.textContent?.trim() === 'Present')!;
    const workspace = root.querySelector<HTMLElement>('app-account-report-workbench')!;
    documents.item(documents.length - 1).scrollIntoView({ block: 'start', behavior: 'instant' });
    expect(workspace.scrollTop).toBeGreaterThan(0);
    expect(root.scrollTop).toBe(0);
    const workspaceTop = workspace.scrollTop, pageTop = document.scrollingElement!.scrollTop;
    const writes = view.updateSetup.mock.calls.length, revision = view.store.revision();
    await page.getByRole('button', { name: 'Present', exact: true }).click(); await portal.whenStable();
    expect(root.scrollTop).toBe(0);
    expect(document.scrollingElement!.scrollTop).toBe(pageTop);
    expect(portalRoot.querySelectorAll('.report-document')).toHaveLength(9);
    const surface = portalRoot.querySelector<HTMLElement>('[role="dialog"]')!;
    const close = surface.querySelector<HTMLButtonElement>('[aria-label="Close presentation"]')!;
    await vi.waitFor(() => {
      const surfaceBounds = surface.getBoundingClientRect();
      expect(surfaceBounds.width).toBeCloseTo(document.documentElement.clientWidth, 0);
      expect(surfaceBounds.height).toBeCloseTo(window.innerHeight, 0);
      const bounds = close.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
      expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
    });
    await page.getByRole('button', { name: 'Close presentation', exact: true }).click(); await portal.whenStable();
    expect(portalRoot.querySelector('[role="dialog"]')).toBeNull();
    expect(workspace.scrollTop).toBeCloseTo(workspaceTop, 0);
    expect(root.scrollTop).toBe(0);
    expect(document.scrollingElement!.scrollTop).toBe(pageTop);
    expect(document.activeElement).toBe(present); expect(view.updateSetup).toHaveBeenCalledTimes(writes); expect(view.store.revision()).toBe(revision);
    portal.destroy();
  });
});
