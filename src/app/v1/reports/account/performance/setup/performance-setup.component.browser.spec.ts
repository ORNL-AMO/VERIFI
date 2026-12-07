import { inject } from '@angular/core';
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

describe('Performance Setup, checks and report in Chromium', () => {
  let database: IndexedDbTestHarness;
  afterEach(async () => { TestBed.resetTestingModule(); await database?.destroy(); await page.viewport(1280, 720); });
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
    expect(root.querySelector('.content-matrix thead')!.textContent).toContain('Tables');
    expect(root.querySelector('.content-matrix thead')!.textContent).toContain('Graphs');
    const actual = root.querySelector<HTMLInputElement>('app-performance-setup input[type=checkbox]')!;
    actual.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
    expect(view.updateSetup).toHaveBeenCalled();
    for (const label of ['Utility Performance', 'Facility Performance', 'Group Performance']) {
      const parent = root.querySelector<HTMLInputElement>(`input[aria-label="Include ${label}"]`)!;
      const children = [...root.querySelectorAll<HTMLInputElement>(`input[aria-label^="${label}:"]`)];
      expect(children.length).toBeGreaterThan(0);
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
    const facilityGraph = root.querySelector<HTMLInputElement>('[data-content-section="facility-savings"] input')!;
    facilityGraph.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); await editor.flush();
    expect(editor.form.controls.performance.controls.includeFacilitySavingsChart.value).toBe(false);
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
    expect(root.querySelectorAll('app-performance-table')).toHaveLength(3);
    expect(root.textContent).toContain(category === 'energy' ? 'MMBtu' : 'kgal');
    const explorer = root.querySelector<HTMLElement>('app-facility-performance-explorer')!;
    expect(explorer).not.toBeNull();
    const setupSaveCount = view.updateSetup.mock.calls.length, workerCount = execute.mock.calls.length;
    const explorerMetric = explorer.querySelector<HTMLButtonElement>('.explorer-metrics button:last-child');
    if (explorerMetric) { explorerMetric.focus(); await userEvent.keyboard(' '); view.harness.detectChanges(); }
    const search = explorer.querySelector<HTMLInputElement>('input[type=search]')!;
    await page.elementLocator(search).fill('not a matching facility'); view.harness.detectChanges();
    expect(explorer.textContent).toContain('No facilities match');
    await page.elementLocator(explorer.querySelector<HTMLButtonElement>('.explorer-controls .v1-btn')!).click(); view.harness.detectChanges();
    expect(explorer.querySelector('.explorer-heatmap')).not.toBeNull();
    const details = root.querySelector<HTMLElement>('app-facility-details')!;
    expect(details).not.toBeNull();
    expect(details.querySelector('select')).toBeNull();
    expect(details.querySelectorAll('tbody.year-group')).toHaveLength(2);
    expect(details.querySelector('.annual-change h4')!.textContent).toContain('2023');
    const facilitySearch = details.querySelector<HTMLInputElement>('input[type=search]')!;
    await page.elementLocator(facilitySearch).fill('no matching facility'); view.harness.detectChanges();
    expect(details.querySelectorAll('.facility-row')).toHaveLength(0);
    await page.elementLocator(facilitySearch).fill(''); view.harness.detectChanges();
    expect(view.updateSetup).toHaveBeenCalledTimes(setupSaveCount);
    expect(execute).toHaveBeenCalledTimes(workerCount);
    for (const classes of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...classes].join(' ');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); view.harness.detectChanges();
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        for (const region of root.querySelectorAll<HTMLElement>('app-performance-table [role=region]')) expect(region.tabIndex).toBe(0);
      }
    }
    const calculationCount = execute.mock.calls.filter(([request]) => request.operation === 'performance').length;
    await view.open('report', 'setup'); editor.form.controls.name.setValue('Updated report'); await editor.flush();
    await view.open('report', 'report');
    await vi.waitFor(() => { TestBed.tick(); view.harness.detectChanges(); expect(coordinator.state().value?.performance).toBeDefined(); }, { timeout: 15000 });
    expect(execute.mock.calls.filter(([request]) => request.operation === 'performance')).toHaveLength(calculationCount);
    await database.reopen();
    expect((await database.getAll(single ? 'analysisItems' : 'accountAnalysisItems'))[0]['dataCheckReviews']).toHaveLength(1);
  });
});
