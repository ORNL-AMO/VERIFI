import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PortalModule } from '@angular/cdk/portal';
import { page, userEvent } from 'vitest/browser';
import { of, Subject, throwError } from 'rxjs';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateFacilitySavings, FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { SavingsReportCalculationService } from '@app/v1/reports/shared/savings/savings-report-calculation.service';
import { SavingsReportWorkerRequest } from '@platform/web-workers/savings-report-worker.contract';
import { AnalysisReportWorkerRequest } from '@platform/web-workers/analysis-report-worker.contract';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { facilityAnalysisReportFixture } from '../analysis/testing/analysis-report-test-fixtures';
import { setupReportWorkbench } from '../testing/report-workbench-test-setup';
import { FacilitySavingsReportService } from './savings-report.service';

@Component({ standalone: true, imports: [PortalModule], host: { style: 'display: contents' },
  template: '<ng-container [cdkPortalOutlet]="modal.activePortal()"/>' })
class SavingsPresentationPortalHost {
  readonly modal = inject(ModalPortalService);
}

describe('facility Savings through the v1 workbench', () => {
  afterEach(async () => { await page.viewport(1280, 720); });

  async function setup(category: 'energy' | 'water' = 'energy', fiscal = false) {
    const source = analysisReportFixture(category);
    if (fiscal) Object.assign(source.facilities[0], { fiscalYear: 'nonCalendarYear', fiscalYearMonth: 9, fiscalYearCalendarEnd: false });
    const { snapshot, facility, analysis, meters } = facilityAnalysisReportFixture(source);
    const report = { ...getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []),
      id: 40, guid: 'savings', name: 'Plant savings', analysisItemId: analysis.guid };
    report.savingsReportSettings.endMonth = 11;
    report.savingsReportSettings.endYear = 2023;
    if (fiscal) Object.assign(report.savingsReportSettings, { endMonth: 5, endYear: analysis.baselineYear });
    report.savingsReportSettings.facilityTrailingTwelveMonthsSavings = false;
    report.savingsReportSettings.analysisTableColumns.bankedSavings = true;
    report.savingsReportSettings.analysisTableColumns.savingsUnbanked = true;
    const second = { ...structuredClone(report), id: 41, guid: 'savings-second', name: 'Summer savings' };
    second.savingsReportSettings.endMonth = 5;
    const execute = vi.fn((request: SavingsReportWorkerRequest) => of(calculateFacilitySavings((request as Extract<SavingsReportWorkerRequest, { operation: 'facility' }>).input)));
    const review = vi.fn((request: AnalysisReportWorkerRequest) => {
      if (request.operation !== 'checks') throw Error('Unexpected analysis Worker request.');
      return of({ ok: true, operation: 'checks', value: request.years.map(year => calculateAnalysisDataChecks(request.inputs, year)) });
    });
    const writeReview = vi.fn();
    const view = await setupReportWorkbench([report, second], [
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => of({ state: 'ready', accountGuid: snapshot.account.guid, meters }) } },
      { provide: AnalysisReportCalculationService, useValue: { execute: review, fingerprint: async (value: string) => value } },
      { provide: SavingsReportCalculationService, useValue: { execute } },
      { provide: WorkspaceCommandBoundary, useValue: { execute: writeReview } }
    ], { ...snapshot, facilityReports: [report, second] });
    return { ...view, report, execute, review, writeReview };
  }

  it('blocks a saved period before the fiscal baseline and allows the first baseline month', async () => {
    const view = await setup('energy', true);
    const workbench = await view.open('savings');
    const report = workbench.workbench.session()!.injector.get(FacilitySavingsReportService);
    const month = page.getByLabelText('End month');
    await expect.element(month).toHaveAttribute('aria-invalid', 'true');
    await expect.element(page.getByText('Choose a month on or after the analysis baseline starts.')).toBeVisible();
    expect(report.editor.setupValid()).toBe(false);
    expect(view.execute).not.toHaveBeenCalled();
    const option = Array.from((month.element() as HTMLSelectElement).options).find(item => item.text === 'October')!;
    await month.selectOptions(option.value);
    expect(report.editor.setupValid()).toBe(true);
  });

  it('reopens saved choices without writing, completes clean checks, and pages the rendered monthly history', async () => {
    await page.viewport(480, 820);
    const view = await setup();
    const workbench = await view.open('savings');
    const host = view.harness.fixture.nativeElement as HTMLElement;
    host.classList.add('v1-root', 'v1-theme-dark', 'v1-contrast-strong');
    await expect.element(page.getByLabelText('End month')).toHaveDisplayValue('December');
    await expect.element(page.getByLabelText('End year')).toHaveDisplayValue('2023');
    expect(view.updateSetup).not.toHaveBeenCalled();
    expect(view.execute).not.toHaveBeenCalled();
    expect(view.review).not.toHaveBeenCalled();

    await view.open('savings', 'data-checks');
    await view.harness.fixture.whenStable();
    expect(workbench.workbench.workflow()?.completed).toBe(true);
    expect(view.writeReview).not.toHaveBeenCalled();
    expect(view.review.mock.calls[0][0]).toMatchObject({ years: [2023] });
    expect(view.execute).not.toHaveBeenCalled();

    await view.open('savings', 'report');
    await expect.element(page.getByRole('heading', { name: 'Facility results', exact: true })).toBeVisible();
    expect(view.execute).toHaveBeenCalledOnce();
    const document = host.querySelector('app-savings-document')!;
    const subtitle = document.querySelector('.document-title p')?.textContent;
    expect(subtitle).toContain('Energy Analysis');
    expect(subtitle).not.toContain('Plant A');
    expect(subtitle).not.toContain('Through');
    expect(document.querySelector('app-savings-figure')).not.toBeNull();
    expect(document.querySelector('app-savings-figure details')).toBeNull();
    const chartData = document.querySelector('app-savings-figure .visually-hidden table')!;
    expect(chartData.querySelector('caption')?.textContent).toContain('Monthly actual and adjusted baseline use data');
    expect(chartData.querySelector('tbody th[scope="row"]')?.textContent).toBe('Jan 2022');
    expect(chartData.querySelector('tbody td')?.textContent?.trim()).toMatch(/\.\d{4}$/);
    const annualTable = document.querySelector('table[aria-label="Facility results Annual results"]')!;
    expect(annualTable.querySelector('thead')?.textContent).toContain('Banked savings');
    expect(annualTable.querySelector('thead')?.textContent).toContain('Unbanked savings');
    const latestMonth = annualTable.querySelector('.v1-analysis-results__latest-month')!;
    expect(latestMonth.querySelector('.latest-month-marker')?.textContent?.trim()).toBe('*');
    expect(annualTable.querySelector('tbody tr th')?.textContent?.trim()).toBe('2022');
    annualTable.querySelector<HTMLButtonElement>('thead th[aria-sort="ascending"] button')!.focus();
    await userEvent.keyboard('{Enter}');
    expect(annualTable.querySelector('thead th[aria-sort]')?.getAttribute('aria-sort')).toBe('descending');
    expect(annualTable.querySelector('tbody tr th')?.textContent?.trim()).toBe('2023');
    expect(annualTable.querySelector('tbody tr:last-child')).toBe(latestMonth);
    const bankedColumn = Array.from(annualTable.querySelectorAll('thead tr:last-child th'))
      .findIndex(header => header.textContent?.trim() === 'Banked savings');
    expect(latestMonth.children[bankedColumn]?.textContent?.trim()).toBe('—');
    expect(document.querySelector('.table-note')?.textContent).toContain('This represents the rolling 12-month energy use and savings for the last month of the report');
    const table = host.querySelector('app-savings-results-table table[aria-label="Facility results Monthly results"]')!;
    expect(table.querySelector('thead tr:last-child th:nth-child(2)')?.textContent?.trim()).toBe('Period');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(12);
    const pages = page.getByRole('navigation', { name: 'Facility results monthly results pages' });
    const next = pages.getByRole('button', { name: 'Next page' });
    await next.click();
    expect(table.querySelector('tbody tr')?.textContent).toContain('Jan 2023');
    expect(table.querySelector('tbody tr td:first-of-type')?.textContent?.trim()).toBe('2023');
    table.querySelector<HTMLButtonElement>('thead th[aria-sort="ascending"] button')!.focus();
    await userEvent.keyboard('{Enter}');
    expect(table.querySelector('th[aria-sort]')?.getAttribute('aria-sort')).toBe('descending');
    expect(table.querySelector('tbody tr')?.textContent).toContain('Dec 2023');
    expect(document.scrollWidth).toBeLessThanOrEqual(document.clientWidth + 1);
    await expect.element(page.getByRole('button', { name: 'PowerPoint', exact: true })).toBeEnabled();
  });

  it('blocks direct report entry on a current warning and saves edited options as a partial patch', async () => {
    const view = await setup();
    view.status.items.set([{ id: 'warning', code: 'report.analysis.warning', severity: 'warning', description: 'Review current findings.',
      entity: { kind: 'facility-report', guid: view.report.guid, facilityGuid: view.report.facilityId, accountGuid: view.report.accountId } } as never]);
    await view.open('savings', 'report');
    await expect.element(page.getByRole('link', { name: 'Review Data Checks', exact: true })).toBeVisible();
    expect(view.execute).not.toHaveBeenCalled();
    expect(view.writeReview).not.toHaveBeenCalled();

    const workbench = await view.open('savings');
    const report = workbench.workbench.session()!.injector.get(FacilitySavingsReportService);
    const month = page.getByLabelText('End month');
    const option = Array.from((month.element() as HTMLSelectElement).options).find(item => item.text === 'June')!;
    await month.selectOptions(option.value);
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenCalledWith(view.report.facilityId, view.report.guid, { savingsReportSettings: { endMonth: 5 } });
    expect(view.store.facilityReports()[0].savingsReportSettings.facilityTrailingTwelveMonthsSavings).toBe(false);
  });

  it('presents the ready document and restores the report without recalculating or saving', async () => {
    const view = await setup();
    await view.open('savings', 'report');
    await expect.element(page.getByRole('heading', { name: 'Facility results', exact: true })).toBeVisible();
    const root = view.harness.fixture.nativeElement as HTMLElement;
    const preview = root.querySelector('app-savings-preview')!;
    const mount = root.parentElement!;
    const portal = TestBed.createComponent(SavingsPresentationPortalHost);
    portal.autoDetectChanges();
    mount.appendChild(root);
    root.appendChild(portal.nativeElement);
    const denyFullscreen = vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Denied'));
    try {
      const present = page.getByRole('button', { name: 'Present', exact: true });
      await expect.element(present).toBeEnabled();
      await present.click();
      const dialog = page.getByRole('dialog', { name: 'Plant savings presentation' });
      await expect.element(dialog.getByRole('heading', { name: 'Facility results', exact: true })).toBeVisible();
      expect(preview.querySelector('app-savings-document')).toBeNull();
      await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
      await expect.element(dialog.getByRole('button', { name: 'Reset zoom to 100%', exact: true })).toHaveTextContent('110%');
      await userEvent.keyboard('{Escape}');
      await expect.element(present).toHaveFocus();
      expect(preview.querySelector('app-savings-document')).not.toBeNull();
      expect(view.execute).toHaveBeenCalledOnce();
      expect(view.updateSetup).not.toHaveBeenCalled();
    } finally {
      portal.destroy();
      denyFullscreen.mockRestore();
    }
  });

  it('releases stale result work on a report switch and retries the current reporting period', async () => {
    const view = await setup(), pending = new Subject<FacilitySavingsResult>();
    view.execute.mockReturnValueOnce(pending).mockReturnValueOnce(throwError(() => new Error('Calculation test failure.')));
    await view.open('savings', 'report');
    await expect.poll(() => pending.observed).toBe(true);
    await view.open('savings-second', 'report');
    const retry = page.getByRole('button', { name: 'Retry report' });
    await expect.element(retry).toBeVisible();
    expect(pending.observed).toBe(false);
    expect(view.harness.routeNativeElement!.querySelector('app-savings-document')).toBeNull();

    await retry.click();
    await expect.element(page.getByRole('heading', { name: 'Summer savings', level: 2 })).toBeVisible();
    expect(view.execute.mock.lastCall?.[0].input.period).toEqual({ endMonth: 5, endYear: 2023 });
  });

  it.each([
    ['energy', 'Energy', 'Actual Use'],
    ['water', 'Consumption', 'Actual Consumption']
  ] as const)('shows v0 %s column labels and preserves excluded content settings', async (category, heading, actualLabel) => {
    const view = await setup(category);
    const workbench = await view.open('savings');
    const editor = workbench.workbench.session()!.injector.get(FacilitySavingsReportService).editor;
    const custom = page.getByRole('button', { name: 'Custom', exact: true });
    const annual = page.getByRole('button', { name: 'Facility Annual Summary', exact: true });
    const monthlyCharts = page.getByRole('checkbox', { name: 'Group reports: Monthly results charts', exact: true });
    await expect.element(page.getByRole('heading', { name: heading + ' Columns', exact: true })).toBeVisible();
    await expect.element(page.getByRole('checkbox', { name: actualLabel, exact: true })).toBeVisible();
    await expect.element(page.getByRole('checkbox', { name: 'Baseline adjustment', exact: true })).toBeVisible();
    await expect.element(page.getByRole('checkbox', { name: 'Banked Savings', exact: true })).toBeEnabled();
    await expect.element(page.getByRole('checkbox', { name: 'Unbanked Savings', exact: true })).toBeEnabled();
    await expect.element(page.getByRole('button', { name: 'Use Default Columns', exact: true })).toBeVisible();
    expect(page.getByRole('checkbox', { name: 'Modeled use', exact: true }).query()).toBeNull();
    await expect.element(custom).toHaveAttribute('aria-pressed', 'true');
    await annual.click();
    await expect.element(annual).toHaveAttribute('aria-pressed', 'true');
    await expect.element(monthlyCharts).toBeDisabled();
    expect(await editor.flush()).toBe(true);
    expect(view.store.facilityReports()[0].savingsReportSettings).toMatchObject({
      groupReports: false, groupMonthlyResults: true, groupMonthlyResultsGraphs: true
    });

    const full = page.getByRole('button', { name: 'Full Savings', exact: true });
    await full.click();
    await expect.element(full).toHaveAttribute('aria-pressed', 'true');
    await expect.element(monthlyCharts).toBeChecked();
    await monthlyCharts.click();
    await expect.element(custom).toHaveAttribute('aria-pressed', 'true');

    await page.viewport(480, 820);
    await page.getByRole('button', { name: 'Hide All', exact: true }).click();
    const setupPage = view.harness.routeNativeElement!.querySelector('app-savings-setup')!;
    expect(setupPage.querySelector('.analysis-column-summary')).toBeNull();
    const matrix = setupPage.querySelector<HTMLTableElement>('.content-matrix')!;
    expect(getComputedStyle(matrix.tHead!).display).toBe('none');
    expect(matrix.scrollWidth).toBeLessThanOrEqual(matrix.clientWidth + 1);
    expect(await editor.flush()).toBe(true);
    expect(view.store.facilityReports()[0].savingsReportSettings.analysisTableColumns).toMatchObject({
      actualEnergy: false, modeledEnergy: view.report.savingsReportSettings.analysisTableColumns.modeledEnergy
    });
  });
});
