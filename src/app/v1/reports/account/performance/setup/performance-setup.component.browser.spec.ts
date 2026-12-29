import { Component, inject } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { echarts } from '@app/v1/shared/charts/echarts';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { of } from 'rxjs';
import { dbConfig } from '@data/indexedDB/_dbConfig';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { AnalysisReviewCommandHandler } from '@data/account-workspace/handlers/analysis-review-command-handler.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { analysisReviewFingerprint } from '@platform/reports/analysis-review-fingerprint';
import { AnalysisReportWorkerRequest, AnalysisReportWorkerResponse } from '@platform/web-workers/analysis-report-worker.contract';
import { runWorker } from '@platform/web-workers/run-worker';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { StatusItem } from '@app/v1/status/status.models';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';
import { PerformanceReportService } from '../performance-report.service';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { performanceContentPresetChanges } from './performance-content-options';

@Component({ standalone: true, imports: [PortalModule], host: { style: 'display:contents' },
  template: '<div class="v1-root" style="display:contents"><ng-container [cdkPortalOutlet]="modal.activePortal()"/></div>' })
class PerformancePortalHost { readonly modal = inject(ModalPortalService); }

describe('Performance Setup, checks and report in Chromium', () => {
  let database: IndexedDbTestHarness;
  afterEach(async () => {
    TestBed.resetTestingModule(); vi.restoreAllMocks(); await database?.destroy();
    if (document.fullscreenElement) await document.exitFullscreen();
    await page.viewport(1280, 720);
  });
  it.each([['energy', false], ['water', true]] as const)('retains %s content and shared review through the complete journey (single: %s)', async (category, single) => {
    const original = analysisReportFixture(category);
    const snapshot = { ...original, account: { ...original.account, isSingleFacilityCompany: single }, accountReports: [{ ...original.accountReports[0],
      reportType: 'performance' as const, name: 'Performance report', performanceReportSetup: { ...original.accountReports[0].performanceReportSetup,
        analysisItemId: 'account-analysis', includeGroupPerformanceDetails: true } }] };
    database = await IndexedDbTestHarness.create('performance-journey');
    await database.seed({ accounts: [snapshot.account], facilities: [...snapshot.facilities], accountReports: snapshot.accountReports,
      analysisItems: [...snapshot.facilityAnalyses], accountAnalysisItems: [...snapshot.accountAnalyses], utilityMeter: [...snapshot.meters], utilityMeterData: [...snapshot.meterData] });
    TestBed.resetTestingModule();
    const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: database.databaseName } });
    const meters = getCalanderizedMeterData([...snapshot.meters], [...snapshot.meterData], snapshot.account, false,
      { energyIsSource: true, neededUnits: category === 'energy' ? 'MMBtu' : 'kgal' }, [], [], [...snapshot.facilities], snapshot.account.assessmentReportVersion, []);
    const workerUrl = new URL('../../../../../platform/web-workers/analysis-report.worker', import.meta.url);
    const execute = vi.fn((request: AnalysisReportWorkerRequest) => runWorker<AnalysisReportWorkerResponse>(new Worker(workerUrl, { type: 'module' }), request));
    const view = await setupAccountReportWorkbench(snapshot, [
      { provide: WorkspaceCommandBoundary, useFactory: () => new WorkspaceCommandBoundary(inject(AccountWorkspaceStore), {} as AccountWorkspaceService) },
      { provide: AnalysisReviewCommandHandler, useValue: new AnalysisReviewCommandHandler(transactions) },
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => of({ state: 'ready', meters }), project: () => ({ state: 'ready', meters }) } },
      { provide: AnalysisReportCalculationService, useValue: { execute, fingerprint: analysisReviewFingerprint } }
    ]);
    const workbench = await view.open('report');
    const root = view.harness.fixture.nativeElement as HTMLElement; root.classList.add('v1-root');
    Object.assign(root.style, { display: 'block', width: '100%', '--v1-rail-width': '0px', '--v1-section-nav-width': '0px', '--v1-support-panel-width': '0px', '--v1-header-height': '0px' });
    const session = workbench.workbench.session()!, coordinator = session.injector.get(PerformanceReportService), editor = session.injector.get(PerformanceEditor);
    expect(execute).not.toHaveBeenCalled(); expect(view.updateSetup).not.toHaveBeenCalled();
    const performers = root.querySelector<HTMLSelectElement>('#performance-count')!;
    expect([...performers.options].map(option => option.textContent?.trim())).toEqual(['0', '1']);
    expect(performers.selectedOptions[0].textContent?.trim()).toBe('1');
    expect(editor.form.controls.performance.controls.numberOfTopPerformers.value).toBe(5);
    for (const count of [0, 1]) {
      await page.getByRole('combobox', { name: 'Top / low performers to highlight', exact: true })
        .selectOptions([...performers.options].find(option => option.textContent?.trim() === String(count))!.value);
      view.harness.detectChanges(); await editor.flush();
      expect(view.store.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(count);
    }
    expect(root.querySelector('.content-matrix thead')!.textContent).toContain('Tables');
    expect(root.querySelector('.content-matrix thead')!.textContent).toContain('Graphs');
    expect(root.querySelector('.performance-table-columns')).toBeNull();
    for (const id of ['facility', 'utility', 'group']) {
      const heading = root.querySelector<HTMLElement>(`[data-content-section="${id}-details"] th`)!;
      expect(parseFloat(getComputedStyle(heading).paddingInlineStart)).toBeGreaterThan(16);
      const actualLabel = root.querySelector<HTMLElement>(`[data-content-section="${id}-actual"] th`)!;
      expect(actualLabel.textContent?.trim()).toBe('Actual');
      expect(parseFloat(getComputedStyle(actualLabel).paddingInlineStart)).toBeGreaterThan(parseFloat(getComputedStyle(heading).paddingInlineStart));
      expect(root.querySelector(`[data-content-section="${id}-actual"] .content-format input`)).not.toBeNull();
    }
    expect([...root.querySelectorAll('[data-content-section]')].map(row => row.getAttribute('data-content-section'))).toEqual([
      'facility-rankings', 'facility-savings', 'facility-contribution', 'facility-details',
      'facility-actual', 'facility-adjusted', 'facility-savings-heatmap', 'facility-contribution-heatmap',
      'utility-details', 'utility-actual', 'utility-adjusted', 'utility-savings', 'utility-contribution',
      'group-rankings', 'group-comparisons', 'group-details',
      'group-actual', 'group-adjusted', 'group-savings', 'group-contribution'
    ]);
    expect(root.querySelector('app-performance-setup')!.textContent).not.toContain('Group table columns by year');
    const actual = root.querySelector<HTMLInputElement>('app-performance-setup input[type=checkbox]')!;
    actual.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
    expect(view.updateSetup).toHaveBeenCalled();
    for (const label of ['Utility Performance', 'Facility Performance', 'Group Performance']) {
      const parent = root.querySelector<HTMLInputElement>(`input[aria-label="Include ${label}"]`)!;
      const children = [...root.querySelectorAll<HTMLInputElement>(`input[aria-label^="${label}:"]`)];
      expect(children.length).toBeGreaterThan(0);
      if (parent.indeterminate || !parent.checked) {
        parent.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      }
      parent.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      expect(children.every(input => !input.checked)).toBe(true);
      expect(parent.checked).toBe(false);
      expect(parent.indeterminate).toBe(false);
      children[0].focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      expect(parent.checked).toBe(true);
      expect(parent.indeterminate).toBe(true);
      parent.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      expect(children.every(input => input.checked)).toBe(true);
      expect(parent.indeterminate).toBe(false);
      expect(parent).toBe(document.activeElement);
      for (const child of children) {
        child.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      }
      expect(parent.checked).toBe(false);
      expect(parent.indeterminate).toBe(false);
      for (const child of children) {
        child.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      }
      expect(parent.checked).toBe(true);
      expect(parent.indeterminate).toBe(false);
      expect(await editor.flush()).toBe(true);
    }
    for (const scope of ['utility', 'group']) for (const metric of ['savings', 'contribution']) {
      const row = root.querySelector<HTMLElement>(`[data-content-section="${scope}-${metric}"]`)!;
      expect(row.querySelector('th')!.textContent?.trim()).toBe(metric === 'savings' ? 'Savings' : 'Contribution');
      const [table, graph] = [...row.querySelectorAll<HTMLInputElement>('input')];
      expect(row.querySelectorAll('input')).toHaveLength(2);
      table.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      expect(table.checked).toBe(false); expect(graph.checked).toBe(true);
      table.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      graph.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
      expect(graph.checked).toBe(false); expect(table.checked).toBe(true);
      graph.focus(); await userEvent.keyboard(' '); view.harness.detectChanges();
    }
    const facilityGraph = root.querySelector<HTMLInputElement>('[data-content-section="facility-savings"] input')!;
    for (const [id, key] of [
      ['facility-actual', 'includeFacilityActualTable'], ['facility-adjusted', 'includeFacilityAdjustedTable'],
      ['facility-savings-heatmap', 'includeFacilitySavingsHeatmap'], ['facility-contribution-heatmap', 'includeFacilityContributionHeatmap']
    ] as const) {
      const checkbox = root.querySelector<HTMLInputElement>(`[data-content-section="${id}"] input`)!;
      checkbox.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
      expect(editor.form.controls.performance.controls[key].value).toBe(false);
      expect(editor.form.controls.performance.controls.includeFacilityFocusedTrend.value).toBe(true);
      expect(editor.form.controls.performance.controls.includeUtilityActualTable.value).toBe(true);
      expect(editor.form.controls.performance.controls.includeGroupActualTable.value).toBe(true);
      checkbox.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
      expect(editor.form.controls.performance.controls[key].value).toBe(true);
    }
    facilityGraph.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
    expect(editor.form.controls.performance.controls.includeFacilitySavingsChart.value).toBe(false);
    expect(editor.form.controls.performance.controls.includeFacilityHeatmap.value).toBe(true);
    expect(editor.form.controls.performance.controls.includeFacilityFocusedTrend.value).toBe(true);
    for (const [id, first, second] of [
      ['group-comparisons', 'includeGroupBreakdown', 'includeGroupRankedChart']
    ] as const) {
      const checkbox = root.querySelector<HTMLInputElement>(`[data-content-section="${id}"] input`)!;
      expect(root.querySelectorAll(`[data-content-section="${id}"] input`)).toHaveLength(1);
      checkbox.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
      expect(checkbox.checked).toBe(false);
      expect(editor.form.controls.performance.controls[first].value).toBe(false);
      expect(editor.form.controls.performance.controls[second].value).toBe(false);
      checkbox.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
      expect(checkbox.checked).toBe(true);
      expect(editor.form.controls.performance.controls[first].value).toBe(true);
      expect(editor.form.controls.performance.controls[second].value).toBe(true);
      for (const value of [true, false]) {
        editor.form.controls.performance.patchValue({ [first]: value, [second]: !value }); view.harness.detectChanges(); await editor.flush();
        expect(checkbox.indeterminate).toBe(true);
        checkbox.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
        expect(checkbox.indeterminate).toBe(false);
        expect(checkbox.checked).toBe(true);
        expect(editor.form.controls.performance.controls[first].value).toBe(true);
        expect(editor.form.controls.performance.controls[second].value).toBe(true);
      }
    }
    expect(editor.form.controls.performance.controls.includeUtilitySavingsChart.value).toBe(true);
    editor.form.controls.performance.controls.includeUtilityPerformanceDetails.setValue(true); await editor.flush();
    view.status.items.set([{ id: 'warning-report', code: 'report.analysis.warning', severity: 'warning', category: 'configuration',
      title: 'Review linked analysis', description: 'Review the current analysis warnings.', todo: true, evidence: {}, destination: { kind: 'unavailable' },
      entity: { kind: 'account-report', guid: 'report', accountGuid: 'account', name: 'Performance report' } } satisfies StatusItem]);
    await view.open('report', 'report');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.state().state).toBe('review-required'); }, { timeout: 15000 });
    expect(root.querySelector('app-performance-preview table')).toBeNull();
    await view.open('report', 'data-checks');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.workflow().canConfirm).toBe(true); }, { timeout: 15000 });
    expect(view.store.accountAnalyses()[0].dataCheckReviews).toBeUndefined();
    const acknowledgment = root.querySelector<HTMLInputElement>('app-analysis-checks-acknowledgment input')!;
    acknowledgment.focus(); await userEvent.keyboard(' ');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.workflow().completed).toBe(true); }, { timeout: 15000 });
    expect((single ? view.store.facilityAnalyses()[0] : view.store.accountAnalyses()[0]).dataCheckReviews?.map(item => item.reportYear)).toEqual([2023]);
    await view.open('report', 'report');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.state().value?.performance).toBeDefined(); }, { timeout: 15000 });
    expect(workbench.workbench.session()!.injector.get(PerformanceReportService)).toBe(coordinator);
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(10);
    const groupSection = root.querySelector('article[aria-label="Group Performance"]')!;
    const groupDetails = groupSection.querySelector('app-group-details')!;
    expect(groupDetails).not.toBeNull();
    expect(groupSection.querySelectorAll('app-performance-table')).toHaveLength(4);
    expect(groupDetails.querySelectorAll('app-performance-table')).toHaveLength(4);
    expect([...groupDetails.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Group Performance Details']);
    const groupComparisons = groupSection.querySelector('app-group-performance-charts')!;
    expect(groupSection.querySelector('app-performance-ranking')!.compareDocumentPosition(groupComparisons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(groupComparisons.compareDocumentPosition(groupDetails) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(groupDetails.compareDocumentPosition(groupSection.querySelector('app-performance-chart')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.textContent).toContain(category === 'energy' ? 'MMBtu' : 'kgal');
    await view.harness.fixture.whenStable();
    const present = [...root.querySelectorAll<HTMLButtonElement>('footer button')].find(button => button.textContent?.trim() === 'Present')!;
    expect(present).toBeDefined(); expect(session.runtime.presentation?.available()).toBe(true);
    const pdf = [...root.querySelectorAll<HTMLButtonElement>('footer button')].find(button => button.textContent?.trim() === 'PDF')!;
    expect(pdf).toBeDefined(); expect(pdf.disabled).toBe(false);
    expect(session.runtime.output?.formats).toEqual(['pdf']);
    expect(root.querySelector('footer')!.textContent).not.toContain('Back to reports');
    const inlinePreview = root.querySelector<HTMLElement>('app-performance-preview')!;
    const subsectionGap = getComputedStyle(inlinePreview.querySelector('.document-section')!).rowGap;
    const sectionLabels = [...inlinePreview.querySelectorAll('article')].map(article => article.getAttribute('aria-label'));
    const savedBeforePresent = structuredClone(view.store.accountReports()), resultBeforePresent = coordinator.state().value;
    const savesBeforePresent = view.updateSetup.mock.calls.length, workersBeforePresent = execute.mock.calls.length;
    const mount = root.parentElement!, portal = TestBed.createComponent(PerformancePortalHost); portal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(portal.nativeElement);
    await portal.whenStable();
    if (category === 'water') {
      vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Denied'));
      await page.viewport(390, 900);
    }
    await page.getByRole('button', { name: 'Present', exact: true }).click(); await portal.whenStable();
    const dialog = (portal.nativeElement as HTMLElement).querySelector<HTMLElement>('.report-presentation')!;
    expect(dialog).not.toBeNull();
    if (category === 'energy') await vi.waitFor(() => {
      expect(document.fullscreenElement).toBe(dialog);
      expect(dialog.getBoundingClientRect().width).toBeCloseTo(screen.width, 0);
    });
    else expect(dialog.querySelector('[role=status]')!.textContent).toContain('Fullscreen is unavailable');
    expect(inlinePreview.querySelector('article')).toBeNull();
    expect([...dialog.querySelectorAll('article')].map(article => article.getAttribute('aria-label'))).toEqual(sectionLabels);
    expect(getComputedStyle(dialog.querySelector('.document-section')!).rowGap).toBe(subsectionGap);
    const viewport = dialog.querySelector<HTMLElement>('.report-presentation__scroll')!;
    const documentElement = dialog.querySelector<HTMLElement>('.report-presentation__document')!;
    const frame = dialog.querySelector<HTMLElement>('.report-presentation__frame')!;
    // Wait for the fullscreen document's scroll bounds before navigating to a deferred chart.
    await vi.waitFor(() => {
      const style = getComputedStyle(viewport);
      const availableWidth = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const expectedWidth = Math.min(availableWidth, parseFloat(getComputedStyle(documentElement).maxWidth));
      expect(documentElement.getBoundingClientRect().width).toBeCloseTo(expectedWidth, 0);
      expect(frame.getBoundingClientRect().height).toBeCloseTo(documentElement.getBoundingClientRect().height, 0);
    });
    const chartElement = dialog.querySelector<HTMLElement>('app-performance-chart .performance-chart')!;
    chartElement.scrollIntoView({ block: 'center', behavior: 'instant' });
    await vi.waitFor(() => {
      expect(echarts.getInstanceByDom(chartElement)).toBeDefined();
      expect(echarts.getInstanceByDom(chartElement)!.getWidth()).toBeGreaterThan(0);
    });
    const presentedChart = echarts.getInstanceByDom(chartElement)!;
    // Fullscreen resizes after entry; measure zoom only once the unzoomed document fits its viewport.
    await vi.waitFor(() => {
      expect(presentedChart.getOption()).toMatchObject({ xAxis: [{ axisLine: { show: true, onZero: true,
        lineStyle: { width: 2, type: 'solid' } } }] });
      const style = getComputedStyle(viewport);
      const availableWidth = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const expectedWidth = Math.min(availableWidth, parseFloat(getComputedStyle(documentElement).maxWidth));
      expect(dialog.querySelector('.report-document')!.getBoundingClientRect().width).toBeCloseTo(expectedWidth, 0);
      expect(presentedChart.getWidth()).toBeCloseTo(chartElement.clientWidth, 0);
    });
    const documentWidth = dialog.querySelector('.report-document')!.getBoundingClientRect().width;
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click(); await portal.whenStable();
    expect(dialog.querySelector('.report-document')!.getBoundingClientRect().width).toBeCloseTo(documentWidth * 1.1, 0);
    await page.getByRole('button', { name: 'Reset zoom to 100%', exact: true }).click(); await portal.whenStable();
    for (const selector of ['app-utility-history', 'app-facility-details', 'app-group-details']) {
      const details = dialog.querySelector(selector)!;
      expect(details.querySelector('[aria-expanded], [hidden]')).toBeNull();
      const tables = [...details.querySelectorAll<HTMLElement>('.performance-detail-tables > app-performance-table')];
      expect(tables).toHaveLength(selector === 'app-facility-details' ? 2 : 4);
      for (const table of tables) expect(table.getBoundingClientRect().height).toBeGreaterThan(0);
    }
    const picker = dialog.querySelector<HTMLButtonElement>('app-facility-performance-explorer app-performance-facility-select button')!;
    picker.scrollIntoView(); await page.elementLocator(picker).click(); await portal.whenStable();
    const menu = document.querySelector<HTMLElement>('.facility-menu')!;
    expect(menu).not.toBeNull(); expect(dialog.contains(menu)).toBe(true);
    await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('no matching facility'); await portal.whenStable();
    expect(menu.textContent).toContain('No matching facilities');
    await userEvent.keyboard('{Escape}'); await portal.whenStable();
    expect(document.querySelector('.facility-menu')).toBeNull(); expect(dialog.isConnected).toBe(true);
    await page.getByRole('button', { name: 'Close presentation', exact: true }).click(); await portal.whenStable();
    await vi.waitFor(() => expect(document.fullscreenElement).toBeNull());
    expect(inlinePreview.querySelectorAll('article')).toHaveLength(sectionLabels.length);
    expect(presentedChart.isDisposed()).toBe(true); expect(document.activeElement).toBe(present);
    expect(coordinator.state().value).toBe(resultBeforePresent); expect(view.store.accountReports()).toEqual(savedBeforePresent);
    expect(view.updateSetup).toHaveBeenCalledTimes(savesBeforePresent); expect(execute).toHaveBeenCalledTimes(workersBeforePresent);
    portal.destroy(); await page.viewport(1200, 900);
    const explorer = root.querySelector<HTMLElement>('app-facility-performance-explorer')!;
    expect(explorer).not.toBeNull();
    const setupSaveCount = view.updateSetup.mock.calls.length, workerCount = execute.mock.calls.length;
    const explorerMetric = explorer.querySelector<HTMLButtonElement>('.explorer-metrics button:last-child');
    if (explorerMetric) { explorerMetric.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); }
    await page.elementLocator(explorer.querySelector<HTMLButtonElement>('app-performance-facility-select button')!).click(); view.harness.detectChanges();
    await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('not a matching facility'); view.harness.detectChanges();
    expect(document.querySelector('.facility-options [role=status]')!.textContent).toContain('No matching facilities');
    expect(explorer.querySelector('.explorer-heatmap')).not.toBeNull();
    await userEvent.keyboard('{Escape}'); view.harness.detectChanges();
    expect(explorer.querySelector('.explorer-heatmap')).not.toBeNull();
    const details = root.querySelector<HTMLElement>('app-facility-details')!;
    expect(details).not.toBeNull();
    expect(details.querySelector('select, input, app-performance-facility-select')).toBeNull();
    const facilityTables = details.querySelectorAll('app-performance-table');
    expect(facilityTables).toHaveLength(2);
    expect([...facilityTables].map(table => table.querySelector('[role=region]')!.getAttribute('aria-label')))
      .toEqual(['Facility Actual', 'Facility Adjusted baseline use']);
    expect(facilityTables[0].querySelector('thead')!.textContent).toContain('2022');
    expect(facilityTables[0].querySelector('thead')!.textContent).toContain('2023');
    expect(view.updateSetup).toHaveBeenCalledTimes(setupSaveCount);
    expect(execute).toHaveBeenCalledTimes(workerCount);
    for (const classes of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...classes].join(' ');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); view.harness.detectChanges();
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        expectReportHierarchy(root);
        for (const region of root.querySelectorAll<HTMLElement>('app-performance-table [role=region]')) expect(region.tabIndex).toBe(0);
      }
    }
    const calculationCount = execute.mock.calls.filter(([request]) => request.operation === 'performance').length;
    await view.open('report', 'setup'); editor.form.controls.name.setValue('Updated report'); await editor.flush();
    await view.open('report', 'report');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.state().value?.performance).toBeDefined(); }, { timeout: 15000 });
    expect(execute.mock.calls.filter(([request]) => request.operation === 'performance')).toHaveLength(calculationCount);
    const graphPortal = TestBed.createComponent(PerformancePortalHost); graphPortal.autoDetectChanges();
    mount.appendChild(root); root.appendChild(graphPortal.nativeElement);
    if (category === 'energy') vi.spyOn(HTMLElement.prototype, 'requestFullscreen').mockRejectedValue(new Error('Denied'));
    for (const [key, selector] of [
      ['includeFacilitySavingsHeatmap', '.explorer-heatmap-chart'], ['includeFacilityContributionHeatmap', '.explorer-heatmap-chart'],
      ['includeGroupBreakdown', '.group-waterfall'], ['includeGroupRankedChart', '.group-ranked']
    ] as const) {
      await view.open('report', 'setup');
      editor.form.controls.performance.patchValue({ ...performanceContentPresetChanges('charts'), includeOverview: false,
        includeUtilitySavingsChart: false, includeUtilityContributionChart: false,
        includeFacilitySavingsChart: false, includeFacilityContributionChart: false,
        includeGroupSavingsChart: false, includeGroupContributionChart: false,
        includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: false, includeFacilityFocusedTrend: false,
        includeGroupBreakdown: false, includeGroupRankedChart: false, [key]: true });
      await editor.flush(); await view.open('report', 'report');
      await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(root.querySelector(selector)).not.toBeNull(); });
      if (key.startsWith('includeFacility')) {
        expect(root.querySelector('.explorer-trend-chart')).not.toBeNull();
        expect(root.querySelector('.explorer-metrics')).toBeNull();
        expect(root.querySelector('.explorer-focus h4')!.textContent).toContain(key === 'includeFacilitySavingsHeatmap' ? 'Savings' : 'Contribution');
      }
      expect(root.querySelectorAll('article.report-document')).toHaveLength(1);
      await page.getByRole('button', { name: 'Present', exact: true }).click(); await graphPortal.whenStable();
      const surface = (graphPortal.nativeElement as HTMLElement).querySelector<HTMLElement>('.report-presentation')!;
      expect(surface.querySelectorAll('article.report-document')).toHaveLength(1);
      const selectedChart = surface.querySelector<HTMLElement>(selector)!;
      selectedChart.scrollIntoView();
      await vi.waitFor(() => expect(echarts.getInstanceByDom(selectedChart)?.getWidth()).toBeGreaterThan(0));
      expect(surface.querySelector('app-performance-chart, app-performance-table')).toBeNull();
      await page.getByRole('button', { name: 'Close presentation', exact: true }).click(); await graphPortal.whenStable();
    }
    expect(execute.mock.calls.filter(([request]) => request.operation === 'performance')).toHaveLength(calculationCount);
    graphPortal.destroy();
    await database.reopen();
    expect((await database.getAll(single ? 'analysisItems' : 'accountAnalysisItems'))[0]['dataCheckReviews']).toHaveLength(1);
  });
});

function expectReportHierarchy(root: HTMLElement): void {
  const report = root.querySelector<HTMLElement>('app-performance-preview')!;
  const sections = [...report.querySelectorAll<HTMLElement>('.document-section > h3')];
  const typography = (heading: HTMLElement) => {
    const style = getComputedStyle(heading);
    return [style.fontFamily, style.fontSize, style.fontWeight, style.fontStyle, style.lineHeight, style.textAlign];
  };
  expect(sections.length).toBeGreaterThan(1);
  expect(new Set(sections.map(heading => JSON.stringify(typography(heading)))).size).toBe(1);
  expect(getComputedStyle(sections[0]).textAlign).toBe('center');
  const headings = [...report.querySelectorAll<HTMLElement>('h4, h5')]
    .filter(heading => !heading.closest('.explorer-heatmap'));
  expect(headings.length).toBeGreaterThan(1);
  expect(new Set(headings.map(heading => JSON.stringify(typography(heading)))).size).toBe(1);
  for (const heading of headings) {
    const style = getComputedStyle(heading);
    expect(style.textAlign).toBe('left'); expect(style.textDecorationLine).toContain('underline');
  }
  const heatmapHeading = report.querySelector<HTMLElement>('.explorer-heatmap h4')!;
  expect(getComputedStyle(heatmapHeading).textAlign).toBe('center');
  expect(getComputedStyle(heatmapHeading).textDecorationLine).toBe('none');
  for (const section of report.querySelectorAll('app-utility-history, app-facility-details, app-group-details')) {
    const tables = [...section.querySelectorAll<HTMLElement>('app-performance-table')].filter(table => table.getBoundingClientRect().height > 0);
    for (let index = 1; index < tables.length; index++) {
      expect(tables[index].getBoundingClientRect().top - tables[index - 1].getBoundingClientRect().bottom).toBeGreaterThanOrEqual(24);
    }
  }
  expect(parseFloat(getComputedStyle(heatmapHeading).fontSize)).toBeLessThan(parseFloat(getComputedStyle(headings[0]).fontSize));
  const focused = report.querySelector<HTMLElement>('.focused-facility-control')!;
  const trendHeading = report.querySelector<HTMLElement>('.explorer-focus figcaption')!;
  expect(focused.getBoundingClientRect().top).toBeGreaterThanOrEqual(trendHeading.getBoundingClientRect().bottom);
  const details = report.querySelector<HTMLElement>('app-facility-details')!;
  expect(details.querySelector('select, input, app-performance-facility-select')).toBeNull();
  for (const section of report.querySelectorAll('.document-section')) {
    const children = [...section.children].filter(child => child.getBoundingClientRect().height > 0);
    for (let index = 1; index < children.length; index++) {
      expect(children[index].getBoundingClientRect().top - children[index - 1].getBoundingClientRect().bottom).toBeGreaterThanOrEqual(32);
    }
  }
}
