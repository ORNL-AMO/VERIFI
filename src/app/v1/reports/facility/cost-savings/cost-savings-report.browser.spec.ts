import { TestBed } from '@angular/core/testing';
import { Component, inject } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { page, userEvent, server } from 'vitest/browser';
import { of, Subject, throwError } from 'rxjs';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { calculateCostSavingsReport, CostSavingsResult, prepareCostSavingsRates } from '@domain/reports/cost-savings-report';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { getNeededUnits } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { CostSavingsWorkerRequest } from '@platform/web-workers/cost-savings-report-worker.contract';
import { AnalysisReportWorkerRequest } from '@platform/web-workers/analysis-report-worker.contract';
import { setupReportWorkbench } from '../testing/report-workbench-test-setup';
import { CostSavingsCalculationService } from './cost-savings-calculation.service';
import { CostSavingsReportService } from './cost-savings-report.service';
import { CostSavingsSetupComponent } from './setup/cost-savings-setup.component';
import { By } from '@angular/platform-browser';

@Component({ standalone: true, imports: [PortalModule], host: { style: 'display: contents' },
  template: '<ng-container [cdkPortalOutlet]="modal.activePortal()"/>' })
class CostSavingsPortalHost {
  readonly modal = inject(ModalPortalService);
}

describe('Cost Savings through the v1 workbench', () => {
  afterEach(async () => { await page.viewport(1280, 720); });

  async function setup(category: 'energy' | 'water' = 'energy', multipleMeters = false, excludedPeriod?: 'includeAnnual' | 'includeMonthly') {
    const f = costSavingsReportFixture(category);
    if (excludedPeriod) f.report.costSavingsReportSettings[excludedPeriod] = false;
    const snapshot = multipleMeters ? { ...f.snapshot,
      meters: [...f.snapshot.meters, { ...f.snapshot.meters[0], id: 90, guid: 'meter-second', name: 'Second meter' }],
      meterData: [...f.snapshot.meterData, ...f.snapshot.meterData.map((row, index) => ({ ...row, id: 1000 + index, guid: 'second-' + row.guid, meterId: 'meter-second' }))] } : f.snapshot;
    const facility = f.facility, analysis = f.analysis;
    f.report.costSavingsReportSettings.isDataComplete = false; // Readiness must use the actual cells.
    const other = { ...structuredClone(f.report), id: 61, guid: 'other-costs', name: 'Other costs' };
    const meters = getCalanderizedMeterData([...snapshot.meters], [...snapshot.meterData], facility, false,
      { energyIsSource: false, neededUnits: getNeededUnits(analysis) }, [], [], [facility], snapshot.account.assessmentReportVersion, []);
    const execute = vi.fn((request: CostSavingsWorkerRequest) => of(request.operation === 'report'
      ? calculateCostSavingsReport(request.input) : prepareCostSavingsRates(request.input)));
    const review = vi.fn((request: AnalysisReportWorkerRequest) => {
      if (request.operation !== 'checks') throw Error('Unexpected review request');
      return of({ ok: true, operation: 'checks', value: request.years.map(year => calculateAnalysisDataChecks(request.inputs, year)) });
    });
    const writeReview = vi.fn();
    const view = await setupReportWorkbench([f.report, other], [
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => of({ state: 'ready', accountGuid: snapshot.account.guid, meters }) } },
      { provide: AnalysisReportCalculationService, useValue: { execute: review, fingerprint: async (value: string) => value } },
      { provide: CostSavingsCalculationService, useValue: { execute } },
      { provide: WorkspaceCommandBoundary, useValue: { execute: writeReview } }
    ], { ...snapshot, facilityReports: [f.report, other] });
    (view.harness.fixture.nativeElement as HTMLElement).classList.add('v1-root');
    const open = async (stage = 'setup') => {
      const workbench = await view.open(f.report.guid, stage);
      return workbench.workbench.session()!.injector.get(CostSavingsReportService);
    };
    return { ...view, ...f, execute, review, writeReview, open };
  }

  it.each(['energy', 'water'] as const)('opens saved %s rates silently, completes clean checks, and renders shared accessible content', async category => {
    await page.viewport(480, 820);
    const view = await setup(category), report = await view.open();
    expect(report.editor.setupValid()).toBe(true);
    expect(view.updateSetup).not.toHaveBeenCalled();
    expect(view.execute).not.toHaveBeenCalled();
    expect(view.review).not.toHaveBeenCalled();
    await view.open('data-checks');
    await view.harness.fixture.whenStable();
    expect(report.workflow().completed).toBe(true);
    expect(view.writeReview).not.toHaveBeenCalled();
    expect(view.review.mock.calls[0][0]).toMatchObject({ years: [2023] });
    await view.open('report');
    await expect.element(page.getByRole('heading', { name: 'Annual Avoided Cost Savings', exact: true })).toBeVisible();
    expect(view.execute).toHaveBeenCalledOnce();
    expect(view.harness.routeNativeElement!.textContent).toContain('$ 483.00');
    expect(view.harness.routeNativeElement!.querySelector('app-savings-figure .visually-hidden table')).not.toBeNull();
    const exports = view.harness.routeNativeElement!.querySelector('footer app-report-output-actions')!;
    expect(exports.textContent).toContain('PDF');
    expect(exports.textContent).not.toContain('PowerPoint');
  });

  it('groups report tables and charts with visible spacing, a prominent notice, shaded columns, and no unnecessary table scrolling', async () => {
    await page.viewport(1600, 1400);
    const view = await setup(); await view.open('report');
    const root = view.harness.routeNativeElement!;
    await expect.element(page.getByRole('heading', { name: 'Annual Avoided Cost Savings', exact: true })).toBeVisible();
    const heading = page.getByRole('heading', { name: 'Annual Avoided Cost Savings', exact: true }).element();
    const block = heading.closest<HTMLElement>('.document-subsection')!;
    expect(block.querySelector('app-savings-data-table')).not.toBeNull();
    expect(block.querySelector('app-savings-figure')).not.toBeNull();
    expect([...root.querySelectorAll('h3')].some(node => node.textContent?.trim() === 'Facility results')).toBe(false);
    const notice = root.querySelector<HTMLElement>('.document-introduction')!;
    expect(notice.textContent).toContain('The below cost savings are the estimated savings from avoided utility costs.');
    expect(Number(getComputedStyle(notice).fontWeight)).toBeGreaterThanOrEqual(700);
    const tableScroll = block.querySelector<HTMLElement>('.performance-scroll')!;
    expect(tableScroll.scrollWidth).toBe(tableScroll.clientWidth);
    expect(tableScroll.offsetWidth).toBe(tableScroll.clientWidth);
    expect(tableScroll.offsetHeight).toBe(tableScroll.clientHeight);
    expect(tableScroll.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(15);
    const cells = block.querySelectorAll('tbody tr:first-child > *');
    expect(getComputedStyle(cells[0]).backgroundColor).toBe(getComputedStyle(cells[2]).backgroundColor);
    expect(getComputedStyle(cells[0]).backgroundColor).not.toBe(getComputedStyle(cells[1]).backgroundColor);
    const next = block.nextElementSibling!;
    expect(next.getBoundingClientRect().top - block.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(50);
    const directory = server.config.env['VERIFI_EXPORT_ARTIFACT_DIR'] as string | undefined;
    if (directory) {
      await expect.poll(() => !!block.querySelector('.savings-chart canvas, .savings-chart svg')).toBe(true);
      await page.screenshot({ path: directory + '/cost-savings-preview.png' });
    }
  });

  it('saves individual edited cells, keeps January valid, and preserves pending edits after a save failure', async () => {
    const view = await setup(), report = await view.open();
    const rate = page.getByLabelText('Utilities rate for 2023 ($/MMBtu)');
    await rate.fill('0');
    expect(report.editor.draft().settings.unitCostTable[2023].group).toBe(0);
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenCalledWith(view.facility.guid, view.report.guid, { costSavingsReportSettings: { unitCostTable: { 2023: { group: 0 } } } });
    report.editor.form.controls.settings.controls.endMonth.setValue(0);
    expect(report.editor.setupValid()).toBe(true);
    view.updateSetup.mockRejectedValueOnce(new Error('Save interrupted'));
    expect(await report.editor.flush()).toBe(false);
    expect(report.editor.needsProtection()).toBe(true);
    expect(report.editor.draft().settings.endMonth).toBe(0);
    report.editor.retry();
    await expect.poll(() => report.editor.state()).toBe('saved');
    await rate.fill('');
    expect(report.editor.setupValid()).toBe(false);
    expect(await report.editor.flush()).toBe(true);
  });

  it.each(['typed', 'pasted'] as const)('ignores %s costs beyond two decimals without showing a message', async method => {
    const view = await setup(), report = await view.open();
    const rate = page.getByLabelText('Utilities rate for 2023 ($/MMBtu)');
    await rate.fill('12.34');
    if (method === 'typed') {
      await userEvent.keyboard('{End}5');
    } else {
      const input = rate.element() as HTMLInputElement;
      input.value = '12.345';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: '12.345' }));
      TestBed.tick();
    }
    await expect.element(rate).toHaveValue('12.34');
    expect(view.harness.routeNativeElement!.textContent).not.toContain('Use no more than 2 decimal places.');
    expect(report.editor.draft().settings.unitCostTable[2023].group).toBe(12.34);
    expect(report.editor.setupValid()).toBe(true);
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenLastCalledWith(view.facility.guid, view.report.guid, {
      costSavingsReportSettings: { unitCostTable: { 2023: { group: 12.34 } } }
    });
    expect(report.editor.needsProtection()).toBe(false);
    await rate.fill('98.76'); await userEvent.keyboard('{End}0');
    await expect.element(rate).toHaveValue('98.76');
    expect(report.editor.draft().settings.unitCostTable[2023].group).toBe(98.76);
  });

  it('calculates rates explicitly, reports zero-cost evidence, and cancels stale rate delivery', async () => {
    const view = await setup(), report = await view.open();
    const setupPage = view.harness.routeDebugElement!.query(By.directive(CostSavingsSetupComponent)).componentInstance as CostSavingsSetupComponent;
    await setupPage.calculateRates();
    TestBed.tick();
    expect(setupPage.warnings()[0].dates).toHaveLength(24);
    expect(report.editor.draft().settings.unitCostTable[2023].group).toBe(0);
    expect(report.editor.draft().settings.useCalculatedCostsInsteadOfBillData).toBe(false);
    await report.editor.flush();
    const held = new Subject<ReturnType<typeof prepareCostSavingsRates>>();
    view.execute.mockReturnValueOnce(held);
    const preparing = setupPage.calculateRates();
    report.editor.form.controls.settings.controls.endMonth.setValue(0);
    held.next(prepareCostSavingsRates(view.request)); held.complete();
    await preparing;
    expect(report.editor.draft().settings.endMonth).toBe(0);
    expect(view.updateSetup).toHaveBeenCalledTimes(1);
  });

  it('recovers a result error and suppresses late results after switching reports', async () => {
    const view = await setup();
    view.execute.mockReturnValueOnce(throwError(() => new Error('Calculation interrupted')));
    const report = await view.open('report');
    await expect.poll(() => report.state().state).toBe('error');
    report.retry();
    await expect.poll(() => report.state().state).toBe('ready');
    const held = new Subject<CostSavingsResult>();
    const original = report;
    await view.open('setup');
    report.editor.form.controls.settings.controls.endMonth.setValue(0);
    await report.editor.flush();
    view.execute.mockReturnValueOnce(held);
    await view.open('report');
    await expect.poll(() => held.observed).toBe(true);
    await view.harness.navigateByUrl(`/v1/workspace/facility/${view.facility.guid}/reports/workbench/other-costs/setup`);
    expect(held.observed).toBe(false);
    held.next(calculateCostSavingsReport(view.request)); held.complete();
    expect(view.harness.routeNativeElement!.querySelector('app-cost-savings-preview')).toBeNull();
    expect(original.state().value?.results).toBeUndefined();
    expect(TestBed.inject(ModalPortalService).activePortal()).toBeNull();
  });

  it('keeps the rate table and opener stable while preparing the calculator asynchronously', async () => {
    await page.viewport(1600, 1200);
    const view = await setup('energy', true); await view.open();
    const root = view.harness.fixture.nativeElement as HTMLElement, mount = root.parentElement!;
    const portal = TestBed.createComponent(CostSavingsPortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    const held = new Subject<ReturnType<typeof prepareCostSavingsRates>>();
    view.execute.mockReturnValueOnce(held);
    try {
      const trigger = page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' });
      const table = root.querySelector<HTMLElement>('.rate-table-scroll')!;
      const before = table.getBoundingClientRect();
      await trigger.click();
      await expect.poll(() => held.observed).toBe(true);
      TestBed.tick();
      const during = table.getBoundingClientRect();
      expect(during.top).toBe(before.top);
      expect(during.height).toBe(before.height);
      await expect.element(trigger).toHaveFocus();
      (trigger.element() as HTMLButtonElement).click();
      expect(view.execute).toHaveBeenCalledOnce();
      held.next(prepareCostSavingsRates(view.request)); held.complete();
      await expect.element(page.getByRole('dialog', { name: 'Calculate Blended Energy Rate' })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(trigger).toHaveFocus();
      expect(view.updateSetup).not.toHaveBeenCalled();
    } finally { held.complete(); portal.destroy(); }
  });

  it('blends meter rates in the shared drawer and restores focus on apply and Escape', async () => {
    const view = await setup('energy', true), report = await view.open();
    const root = view.harness.fixture.nativeElement as HTMLElement, mount = root.parentElement!;
    const portal = TestBed.createComponent(CostSavingsPortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    try {
      await page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' }).click();
      const dialog = page.getByRole('dialog', { name: 'Calculate Blended Energy Rate' });
      await expect.element(dialog).toBeVisible();
      expect(dialog.element().classList.contains('v1-workspace-slideout')).toBe(true);
      expect(dialog.element().classList.contains('v1-workspace-slideout--large')).toBe(true);
      await expect.element(dialog.getByRole('table', { name: 'Meter rates and blended totals' })).toBeVisible();
      const tableScroll = dialog.element().querySelector<HTMLElement>('.calculator-table-scroll')!;
      expect(tableScroll.scrollWidth).toBe(tableScroll.clientWidth);
      const inputs = dialog.element().querySelectorAll<HTMLInputElement>('app-cost-rate-input input');
      inputs[0].value = '2'; inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      inputs[1].value = '4'; inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
      TestBed.tick();
      inputs[0].value = '2.001'; inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      TestBed.tick();
      expect(inputs[0].value).toBe('2');
      await expect.element(dialog.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
      expect(dialog.element().textContent).not.toContain('Use no more than 2 decimal places.');
      inputs[0].value = '2'; inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      TestBed.tick();
      await expect.element(dialog.getByLabelText('Blended Rate', { exact: true })).toHaveValue('3.00');
      await expect.element(dialog.getByLabelText('Converted Blended Rate', { exact: true })).toHaveValue('3.00');
      await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
      expect(report.editor.draft().settings.unitCostTable[2023].group).toBe(3);
      expect(TestBed.inject(ModalPortalService).activePortal()).toBeNull();
      await expect.element(page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' })).toHaveFocus();
      await page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' }).click();
      await userEvent.keyboard('{Escape}');
      expect(TestBed.inject(ModalPortalService).activePortal()).toBeNull();
      await expect.element(page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' })).toHaveFocus();
      await page.getByRole('checkbox', { name: 'Facility results', exact: true }).click();
      await expect.element(page.getByRole('checkbox', { name: 'Facility results: Annual avoided cost savings table', exact: true })).toBeDisabled();
      expect(report.editor.draft().settings.annualSavingsTable).toBe(true);
    } finally { portal.destroy(); }
  });

  it('applies content presets while preserving excluded child settings and the chosen cost basis', async () => {
    const view = await setup(), report = await view.open();
    await page.getByRole('button', { name: 'Full Cost Savings', exact: true }).click();
    expect(report.editor.draft().settings.groupMonthlyTable).toBe(true);
    await page.getByRole('button', { name: 'Facility Annual Summary', exact: true }).click();
    const settings = report.editor.draft().settings;
    expect(settings.includeGroup).toBe(false); expect(settings.includeMonthly).toBe(true);
    expect(settings.groupMonthlyTable).toBe(true); expect(settings.monthlySavingsTable).toBe(false);
    await expect.element(page.getByRole('checkbox', { name: 'Facility results: Monthly avoided cost savings table', exact: true })).toBeEnabled();
    await expect.element(page.getByRole('checkbox', { name: 'Group reports: Monthly savings details table', exact: true })).toBeDisabled();
    await page.getByRole('checkbox', { name: 'Facility results: Annual avoided cost savings charts', exact: true }).click();
    await expect.element(page.getByRole('button', { name: 'Custom', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(report.editor.draft().settings.useCalculatedCostsInsteadOfBillData).toBe(true);
    expect(await report.editor.flush()).toBe(true);
  });

  it('orders Included content like the report with summaries last and only table/chart choices on content rows', async () => {
    const view = await setup(); await view.open();
    const table = view.harness.routeNativeElement!.querySelector<HTMLTableElement>('.content-matrix')!;
    expect([...table.querySelectorAll('[data-content-section]')].map(row => row.getAttribute('data-content-section'))).toEqual([
      'annualSavingsTable', 'monthlySavingsTable', 'annualCumulativeSavingsTable', 'monthlyCumulativeSavingsTable',
      'groupActualVsAdjustedTable', 'groupAnnualTable', 'groupMonthlyTable', 'userCostSummary', 'calculatedCostSummary'
    ]);
    expect(table.querySelectorAll('[data-content-section] > th input')).toHaveLength(0);
    expect(table.querySelector('tbody:last-child .content-scope')?.textContent?.trim()).toBe('Cost summaries');
    expect(view.updateSetup).not.toHaveBeenCalled();
  });

  it.each([
    { parent: 'includeAnnual' as const, label: 'Annual avoided cost savings', title: 'Annual Avoided Cost Savings', key: 'annualSavingsTable' as const },
    { parent: 'includeMonthly' as const, label: 'Monthly avoided cost savings', title: 'Monthly Avoided Cost Savings', key: 'monthlySavingsTable' as const }
  ])('allows direct table selection when an older report has $parent turned off', async ({ parent, label, title, key }) => {
    const view = await setup('energy', false, parent), report = await view.open();
    const table = page.getByRole('checkbox', { name: 'Facility results: ' + label + ' table', exact: true });
    await expect.element(table).toBeEnabled(); await expect.element(table).not.toBeChecked();
    expect(view.updateSetup).not.toHaveBeenCalled();
    await table.click();
    expect(await report.editor.flush()).toBe(true);
    const saved = view.store.facilityReports().find(item => item.guid === view.report.guid)!.costSavingsReportSettings;
    expect(saved[parent]).toBe(true); expect(saved[key]).toBe(true);
    await view.open('report');
    await expect.element(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const block = page.getByRole('heading', { name: title, exact: true }).element().closest('.document-subsection')!;
    expect(block.querySelector('app-savings-data-table')).not.toBeNull();
    expect(block.querySelector('app-savings-figure')).toBeNull();
  });

  it('uses the common v1 Analysis cards and Included content controls without changing the saved selection', async () => {
    const view = await setup(); await view.open();
    await expect.element(page.getByRole('button', { name: 'Inspect Energy Analysis', exact: true })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Included content', exact: true })).toBeVisible();
    await expect.element(page.getByRole('columnheader', { name: 'Tables', exact: true })).toBeVisible();
    await expect.element(page.getByRole('columnheader', { name: 'Charts', exact: true })).toBeVisible();
    expect(view.store.facilityReports()[0].analysisItemId).toBe(view.analysis.guid);
    expect(view.updateSetup).not.toHaveBeenCalled();
    const note = page.getByText('Cost Savings Report is only available for site energy and water analyses.', { exact: true }).element();
    expect(note.closest('section')!.querySelector('h2')!.textContent).toContain('Analysis');
  });

  it('edits and saves group comparison tables and charts independently', async () => {
    const view = await setup(), report = await view.open();
    const table = page.getByRole('checkbox', { name: 'Group reports: Actual vs adjusted costs table', exact: true });
    const chart = page.getByRole('checkbox', { name: 'Group reports: Actual vs adjusted costs charts', exact: true });
    await chart.click();
    await expect.element(table).toBeChecked();
    await expect.element(chart).not.toBeChecked();
    expect(await report.editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenLastCalledWith(view.facility.guid, view.report.guid, {
      costSavingsReportSettings: { groupActualVsAdjustedGraph: false }
    });
    await table.click(); await chart.click();
    await expect.element(table).not.toBeChecked();
    await expect.element(chart).toBeChecked();
    await page.getByRole('checkbox', { name: 'Group reports', exact: true }).click();
    await expect.element(chart).toBeDisabled();
    expect(report.editor.draft().settings.groupActualVsAdjustedGraph).toBe(true);
  });

  it.each(['light', 'dark', 'high-contrast'] as const)('uses theme surfaces and fits the calculator drawer on a narrow screen in %s', async theme => {
    await page.viewport(320, 820);
    const view = await setup('energy', true); await view.open();
    const root = view.harness.fixture.nativeElement as HTMLElement;
    if (theme === 'dark') root.classList.add('v1-theme-dark');
    if (theme === 'high-contrast') root.classList.add('v1-contrast-strong');
    const mount = root.parentElement!;
    const portal = TestBed.createComponent(CostSavingsPortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    try {
      await page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' }).click();
      const drawer = page.getByRole('dialog', { name: 'Calculate Blended Energy Rate' }).element() as HTMLElement;
      const body = drawer.querySelector<HTMLElement>('.v1-workspace-slideout__body')!;
      expect(body.scrollWidth).toBe(body.clientWidth);
      const tableScroll = drawer.querySelector<HTMLElement>('.calculator-table-scroll')!;
      expect(tableScroll.scrollWidth).toBeGreaterThan(tableScroll.clientWidth);
      tableScroll.scrollLeft = tableScroll.scrollWidth;
      expect(tableScroll.scrollLeft).toBeGreaterThan(0);
      const bounds = drawer.getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(320);
      const probe = document.createElement('span'); probe.style.backgroundColor = 'var(--v1-surface)'; root.appendChild(probe);
      expect(getComputedStyle(drawer).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
      probe.remove();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      expect(TestBed.inject(ModalPortalService).activePortal()).toBeNull();
    } finally { portal.destroy(); }
  });

  it.each(['light', 'dark', 'high-contrast'] as const)('distinguishes the cost-basis switch on and off in %s', async theme => {
    const view = await setup();
    const host = view.harness.fixture.nativeElement as HTMLElement;
    if (theme === 'dark') host.classList.add('v1-theme-dark');
    if (theme === 'high-contrast') host.classList.add('v1-contrast-strong');
    await view.open();
    const toggle = page.getByRole('switch', { name: 'Use calculated costs instead of bill data for baseline comparison' });
    await expect.element(toggle).toBeChecked();
    const onColor = getComputedStyle(toggle.element()).backgroundColor;
    await toggle.click();
    await expect.element(toggle).not.toBeChecked();
    expect(getComputedStyle(toggle.element()).backgroundColor).not.toBe(onColor);
    await expect.element(page.getByText('Using bill data', { exact: true })).toBeVisible();
    await toggle.click();
    await expect.element(toggle).toBeChecked();
    expect(getComputedStyle(toggle.element()).backgroundColor).toBe(onColor);
    await expect.element(page.getByText('Using calculated costs', { exact: true })).toBeVisible();
  });

  it.each([1280, 480])('keeps setup controls aligned and contained at %s pixels', async width => {
    await page.viewport(width, 900);
    const view = await setup('energy', true); await view.open();
    const root = view.harness.routeNativeElement!.querySelector<HTMLElement>('app-cost-savings-setup')!;
    expect(root.textContent).not.toContain('The saved analysis is unavailable. Choose another analysis to continue.');
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    const rateTable = root.querySelector<HTMLElement>('.rate-table-scroll')!;
    expect(rateTable.scrollWidth).toBe(rateTable.clientWidth);
    // Fractional row heights must not create a vertical scroll bar on this unbounded table.
    expect(getComputedStyle(rateTable).overflowY).toBe('hidden');
    expect(rateTable.scrollHeight).toBeLessThanOrEqual(rateTable.clientHeight + 1);
    expect(rateTable.offsetWidth).toBe(rateTable.clientWidth);
    expect(rateTable.offsetHeight).toBe(rateTable.clientHeight);
    const name = page.getByLabelText(/^Name/).element().getBoundingClientRect();
    const month = page.getByLabelText(/^End month/).element().getBoundingClientRect();
    if (width >= 992) expect(Math.abs(name.top - month.top)).toBeLessThanOrEqual(2);
    const rate = page.getByLabelText('Utilities rate for 2023 ($/MMBtu)').element().getBoundingClientRect();
    const calculator = page.getByRole('button', { name: 'Calculate blended energy rate for Utilities in 2023' }).element().getBoundingClientRect();
    expect(Math.abs(rate.top - calculator.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(rate.height - calculator.height), JSON.stringify({ rateHeight: rate.height, calculatorHeight: calculator.height })).toBeLessThanOrEqual(1);
    const panel = root.querySelector<HTMLElement>('.cost-basis-panel')!.getBoundingClientRect();
    const toggle = page.getByRole('switch', { name: 'Use calculated costs instead of bill data for baseline comparison' }).element().getBoundingClientRect();
    expect(toggle.left).toBeGreaterThanOrEqual(panel.left); expect(toggle.bottom).toBeLessThanOrEqual(panel.bottom);
  });

  it('presents the ready document with zoom and keyboard return without saving or recalculating', async () => {
    const view = await setup();
    await view.open('report');
    const root = view.harness.fixture.nativeElement as HTMLElement, mount = root.parentElement!;
    const portal = TestBed.createComponent(CostSavingsPortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    const fullscreen = vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Unavailable in embedded view'));
    try {
      const present = page.getByRole('button', { name: 'Present', exact: true });
      await present.click();
      const dialog = page.getByRole('dialog', { name: view.report.name + ' presentation' });
      await expect.element(dialog.getByRole('heading', { name: 'Annual Avoided Cost Savings', exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
      await expect.element(dialog.getByRole('button', { name: 'Reset zoom to 100%', exact: true })).toHaveTextContent('110%');
      await userEvent.keyboard('{Escape}');
      await expect.element(present).toHaveFocus();
      expect(view.execute).toHaveBeenCalledOnce();
      expect(view.updateSetup).not.toHaveBeenCalled();
    } finally { portal.destroy(); fullscreen.mockRestore(); }
  });

  it('requires explicit review for current warnings and never generates through a blocker', async () => {
    const view = await setup();
    const finding = { id: 'report-warning', code: 'report.analysis.warning', severity: 'warning', description: 'Review current findings.', destination: { kind: 'unavailable' },
      entity: { kind: 'facility-report', guid: view.report.guid, facilityGuid: view.facility.guid, accountGuid: view.snapshot.account.guid } } as never;
    view.status.items.set([finding]);
    const report = await view.open('report');
    await expect.element(page.getByRole('link', { name: 'Review Data Checks', exact: true })).toBeVisible();
    expect(view.execute).not.toHaveBeenCalled(); expect(view.writeReview).not.toHaveBeenCalled();
    await view.open('data-checks');
    expect(report.workflow().canConfirm).toBe(true);
    view.writeReview.mockRejectedValueOnce(new Error('Review save interrupted'));
    await report.confirmReview();
    expect(report.workflow().completed).toBe(false);
    expect(report.workflow().error).toContain('Review save interrupted');
    expect(view.writeReview.mock.calls[0][0]).toMatchObject({ entityKind: 'facilityAnalysis', entityGuid: view.analysis.guid });
    view.status.items.set([{ ...finding as object, severity: 'error' } as never]);
    TestBed.tick();
    expect(report.workflow().blocked).toBe(true);
    expect(report.workflow().canConfirm).toBe(false);
  });
});
