import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PortalModule } from '@angular/cdk/portal';
import { page, userEvent } from 'vitest/browser';
import { of } from 'rxjs';
import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { AnalysisReportWorkerRequest } from '@platform/web-workers/analysis-report-worker.contract';
import { SavingsReportWorkerRequest } from '@platform/web-workers/savings-report-worker.contract';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { SavingsReportCalculationService } from '@app/v1/reports/shared/savings/savings-report-calculation.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';
import { accountSavingsSnapshot, savingsBase } from '../testing/savings-report-fixtures';
import { AccountSavingsReportService } from '../savings-report.service';

@Component({ standalone: true, imports: [PortalModule], template: '<ng-container [cdkPortalOutlet]="modal.activePortal()"/>' })
class PresentationHost { readonly modal = inject(ModalPortalService); }

describe('Account Savings workflow', () => {
  afterEach(async () => { await page.viewport(1280, 720); });
  async function setup(category: 'energy' | 'water' = 'energy', configure?: (snapshot: ReturnType<typeof accountSavingsSnapshot>) => void) {
    const snapshot = accountSavingsSnapshot(category);
    configure?.(snapshot);
    const execute = vi.fn((request: Extract<SavingsReportWorkerRequest, { operation: 'account' }>) => of(calculateAccountSavings(request.input)));
    const review = vi.fn((request: AnalysisReportWorkerRequest) => {
      if (request.operation !== 'checks') throw new Error('Unexpected operation');
      return of({ ok: true, operation: 'checks', value: request.years.map(year => calculateAnalysisDataChecks(request.inputs, year)) });
    });
    const view = await setupAccountReportWorkbench(snapshot, [
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => of(savingsBase(snapshot)), currentInputFingerprint: () => 'current' } },
      { provide: SavingsReportCalculationService, useValue: { execute } },
      { provide: AnalysisReportCalculationService, useValue: { execute: review, fingerprint: async (content: string) => content } }
    ]);
    return { ...view, snapshot, execute, review };
  }
  it.each([
    ['light', 1280, []], ['dark', 800, ['v1-theme-dark']], ['high contrast', 420, ['v1-theme-dark', 'v1-contrast-strong']]
  ] as const)('keeps performance controls grouped, aligned and legible in %s', async (_theme, width, classes) => {
    await page.viewport(width, 900);
    const view = await setup(), workbench = await view.open('report');
    const report = workbench.workbench.session()!.injector.get(AccountSavingsReportService);
    const host = view.harness.fixture.nativeElement as HTMLElement;
    host.classList.add('v1-root', ...classes);
    Object.assign(host.style, { display: 'block', width: width + 'px', overflow: 'auto',
      '--v1-rail-width': '0px', '--v1-section-nav-width': '0px', '--v1-support-panel-width': '0px', '--v1-header-height': '0px' });
    view.harness.detectChanges();
    const presets = host.querySelector<HTMLElement>('.content-presets')!;
    expect(presets.getBoundingClientRect().bottom).toBeLessThanOrEqual(host.querySelector('.content-matrix')!.getBoundingClientRect().top);
    expect(presets.querySelectorAll('button')).toHaveLength(6);
    expect(presets.scrollWidth).toBeLessThanOrEqual(presets.clientWidth + 1);
    const panel = host.querySelector<HTMLElement>('.performance-options')!;
    const group = panel.closest('tbody')!;
    expect(group.querySelector('.content-scope')?.textContent).toContain('Facility performance');
    expect(panel.closest('.report-setup-section')?.getAttribute('aria-labelledby')).toBe('account-savings-content');
    expect(panel.getBoundingClientRect().left).toBeGreaterThan(group.getBoundingClientRect().left);
    expect(parseFloat(getComputedStyle(panel).borderLeftWidth)).toBeGreaterThan(0);
    const metrics = Array.from(panel.querySelectorAll<HTMLElement>('.performance-metric-options label'));
    for (let index = 1; index < metrics.length; index++) {
      expect(metrics[index].getBoundingClientRect().top).toBeGreaterThanOrEqual(metrics[index - 1].getBoundingClientRect().bottom);
      expect(metrics[index].getBoundingClientRect().left).toBeCloseTo(metrics[0].getBoundingClientRect().left, 0);
    }
    const metricLegend = getComputedStyle(panel.querySelector('.performance-metrics legend')!);
    const chartLegend = getComputedStyle(panel.querySelector('.performance-chart-options legend')!);
    expect(chartLegend.fontSize).toBe(metricLegend.fontSize);
    expect(chartLegend.fontWeight).toBe(metricLegend.fontWeight);
    const checkboxStyle = getComputedStyle(metrics[0]);
    const dropdownStyle = getComputedStyle(panel.querySelector('label[for="savings-performers"]')!);
    for (const property of ['fontSize', 'fontFamily', 'fontWeight', 'lineHeight'] as const) {
      expect(dropdownStyle[property]).toBe(checkboxStyle[property]);
    }
    expect(panel.querySelector('.performance-chart-options p')).toBeNull();
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    expect(host.scrollWidth).toBeLessThanOrEqual(width + 1);
    expect(view.updateSetup).not.toHaveBeenCalled();
    const table = page.getByRole('checkbox', { name: 'Facility performance: Performance results table', exact: true });
    const chart = page.getByRole('checkbox', { name: 'Facility performance: Performance results charts', exact: true });
    await table.click();
    await expect.element(page.getByRole('checkbox', { name: 'Actual use', exact: true })).toBeDisabled();
    await expect.element(page.getByLabelText('Top and bottom performers', { exact: true })).toBeEnabled();
    await chart.click();
    await expect.element(page.getByLabelText('Top and bottom performers', { exact: true })).toBeDisabled();
    expect(await report.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].accountSavingsReportSetup).toMatchObject({
      includePerformanceResultsTable: false, includePerformanceResultsGraph: false, includePerformanceActual: true
    });
  });
  it('applies and saves account content presets, identifies custom edits, and preserves separate column and performance choices', async () => {
    const view = await setup('energy', snapshot => {
      Object.assign(snapshot.accountReports[0].accountSavingsReportSetup, { numberOfTopPerformers: 2, includePerformanceSavings: false });
      snapshot.accountReports[0].accountSavingsReportSetup.analysisTableColumns.bankedSavings = true;
    });
    const workbench = await view.open('report');
    const report = workbench.workbench.session()!.injector.get(AccountSavingsReportService);
    const before = structuredClone(view.store.accountReports()[0].accountSavingsReportSetup);
    expect(view.updateSetup).not.toHaveBeenCalled();
    await page.getByRole('button', { name: 'Account Annual Summary', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Account Annual Summary', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.element(page.getByRole('checkbox', { name: 'Account results', exact: true })).toBeChecked();
    await expect.element(page.getByRole('checkbox', { name: 'Facility results', exact: true })).not.toBeChecked();
    expect(await report.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].accountSavingsReportSetup).toMatchObject({ includeAnnualResultsTable: true, includeAnnualResultsGraph: false,
      includeAccountMonthlyTable: false, includeAccountMonthlyResults: false, includeFacilityResults: false, includePerformanceResults: false,
      includeFacilityResultsGraph: before.includeFacilityResultsGraph, includePerformanceSavings: false, numberOfTopPerformers: 2,
      analysisTableColumns: before.analysisTableColumns });
    const writes = view.updateSetup.mock.calls.length;
    await page.getByRole('button', { name: 'Custom', exact: true }).click();
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenCalledTimes(writes);
    await page.getByRole('button', { name: 'Account Annual Summary', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Account results: Monthly results table', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Custom', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await report.editor.flush()).toBe(true);
    await page.getByRole('button', { name: 'Full Savings', exact: true }).click();
    expect(await report.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].accountSavingsReportSetup).toMatchObject({ includeAnnualResults: true, includeFacilityResults: true,
      includePerformanceResults: true, includePerformanceResultsTable: true, includePerformanceResultsGraph: true,
      includeAccountMonthlyTable: true, includeAccountMonthlyResults: true, includePerformanceSavings: false,
      numberOfTopPerformers: 2, analysisTableColumns: before.analysisTableColumns });
    await view.open('report', 'data-checks');
    await view.open('report', 'setup');
    await expect.element(page.getByRole('button', { name: 'Full Savings', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
  it('hides account production-variable controls and resets visible columns without clearing saved hidden choices', async () => {
    const view = await setup('water', snapshot => {
      const columns = snapshot.accountReports[0].accountSavingsReportSetup.analysisTableColumns;
      Object.assign(columns, { actualEnergy: false, bankedSavings: true, productionVariables: true, predictorGroupId: 'legacy-group',
        predictors: [{ predictor: { id: 'legacy-predictor', name: 'Legacy production', unit: 'units',
          production: true, productionInAnalysis: true, regressionCoefficient: 1 }, display: true, usedInAnalysis: true }] });
    });
    const workbench = await view.open('report');
    const report = workbench.workbench.session()!.injector.get(AccountSavingsReportService);
    const host = view.harness.fixture.nativeElement as HTMLElement;
    await expect.element(page.getByRole('heading', { name: 'Table columns', exact: true })).toBeVisible();
    expect(host.querySelector('#column-options-predictors')).toBeNull();
    const before = structuredClone(view.store.accountReports()[0].accountSavingsReportSetup.analysisTableColumns);
    await page.getByRole('button', { name: 'Reset Columns', exact: true }).click();
    await expect.element(page.getByRole('checkbox', { name: 'Actual Consumption', exact: true })).toBeChecked();
    expect(await report.editor.flush()).toBe(true);
    expect(view.store.accountReports()[0].accountSavingsReportSetup.analysisTableColumns).toMatchObject({
      actualEnergy: true, bankedSavings: false, predictors: before.predictors, productionVariables: true, predictorGroupId: 'legacy-group'
    });
  });
  it.each(['energy', 'water'] as const)('reopens %s settings without writes, saves typed changes, and renders the full document', async category => {
    await page.viewport(480, 820);
    const view = await setup(category), workbench = await view.open('report');
    const report = workbench.workbench.session()!.injector.get(AccountSavingsReportService);
    const host = view.harness.fixture.nativeElement as HTMLElement; host.classList.add('v1-root', 'v1-theme-dark', 'v1-contrast-strong');
    await expect.element(page.getByLabelText('End month')).toHaveDisplayValue('December');
    expect(view.updateSetup).not.toHaveBeenCalled(); expect(view.execute).not.toHaveBeenCalled(); expect(view.review).not.toHaveBeenCalled();
    const month = page.getByLabelText('End month');
    await month.selectOptions(Array.from((month.element() as HTMLSelectElement).options).find(option => option.text === 'June')!.value);
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenLastCalledWith('report', { endMonth: 5 });
    await view.open('report', 'data-checks'); await view.harness.fixture.whenStable();
    expect(workbench.workbench.workflow()?.completed).toBe(true); expect(view.review.mock.calls[0][0]).toMatchObject({ years: [2023] });
    await view.open('report', 'report');
    await expect.element(page.getByRole('heading', { name: 'Account results', exact: true })).toBeVisible();
    expect(view.execute).toHaveBeenCalledTimes(1);
    const document = host.querySelector('app-savings-document')!;
    expect(document.textContent).toContain('Facility performance analysis'); expect(document.textContent).toContain('Jun 2023');
    expect(document.querySelector('.performance-scroll')?.getAttribute('tabindex')).toBe('0');
    expect(document.querySelector('app-savings-figure .visually-hidden table')).not.toBeNull();
    expect(document.scrollWidth).toBeLessThanOrEqual(document.clientWidth + 1);
    await expect.element(page.getByRole('button', { name: 'PDF', exact: true })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'PowerPoint', exact: true })).toBeEnabled();
    const mount = host.parentElement!;
    const portal = TestBed.createComponent(PresentationHost); portal.autoDetectChanges(); mount.appendChild(host); host.appendChild(portal.nativeElement);
    const deny = vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Denied'));
    try {
      await page.getByRole('button', { name: 'Present', exact: true }).click();
      await expect.element(page.getByRole('button', { name: 'Close presentation', exact: true })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(page.getByRole('button', { name: 'Present', exact: true })).toBeVisible();
      expect(view.execute).toHaveBeenCalledTimes(1);
    } finally { deny.mockRestore(); portal.destroy(); }
  });
  it('blocks a direct Report visit while warnings still require acknowledgment', async () => {
    const view = await setup();
    view.status.items.set([{ id: 'warning', code: 'report.analysis.warning', severity: 'warning', description: 'Review findings', destination: { kind: 'account-report-setup', accountGuid: 'account', reportGuid: 'report' },
      entity: { kind: 'account-report', guid: 'report', accountGuid: 'account' } } as never]);
    await view.open('report', 'report');
    await expect.element(page.getByRole('link', { name: 'Review Data Checks', exact: true })).toBeVisible();
    expect(view.execute).not.toHaveBeenCalled();
  });
});
