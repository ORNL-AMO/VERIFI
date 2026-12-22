import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AnalysisReviewCommandHandler } from '@data/account-workspace/handlers/analysis-review-command-handler.service';
import { ANALYSIS_DATA_CHECKS_VERSION } from '@data/models/analysis-review';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { analysisReviewContent } from '@domain/reports/analysis-review-inputs';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { AccountReportWorkbenchContext } from '../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from './editing/performance-editor.service';
import { PerformanceReportService } from './performance-report.service';
import { AnalysisReportWorkerRequest, AnalysisReportWorkerResponse } from '@platform/web-workers/analysis-report-worker.contract';

function calculate(request: AnalysisReportWorkerRequest) {
  if (request.operation === 'checks') return of<AnalysisReportWorkerResponse>({ ok: true, operation: 'checks', value: request.years.map(year => calculateAnalysisDataChecks(request.inputs, year, request.purpose)) });
  if (request.operation !== 'performance') throw new Error('Unexpected calculation');
  return of<AnalysisReportWorkerResponse>({ ok: true, operation: 'performance', value: calculatePerformanceReport(request.inputs, request.reportYear) });
}
function fixture(category: 'energy' | 'water' = 'energy') {
  const snapshot = analysisReportFixture(category);
  return { ...snapshot, accountReports: [{ ...snapshot.accountReports[0], reportType: 'performance' as const,
    performanceReportSetup: { ...snapshot.accountReports[0].performanceReportSetup, analysisItemId: 'account-analysis' } }] };
}

describe('Performance workflow coordinator', () => {
  let store: AccountWorkspaceStore;
  const findings = signal<{ severity: string }[]>([]);
  const stage = signal<'setup' | 'data-checks' | 'report'>('setup');
  let service: PerformanceReportService;
  let execute: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    findings.set([]); stage.set('setup'); store = new AccountWorkspaceStore(); store.publish(fixture());
    execute = vi.fn(calculate);
    const confirm = vi.fn(async (_account, _analysis, inputs, years) => ({ scope: 'account', analysis: { ...store.accountAnalyses()[0],
      dataCheckReviews: years.map(reportYear => ({ checksVersion: ANALYSIS_DATA_CHECKS_VERSION, reportYear,
        inputFingerprint: analysisReviewContent(inputs, reportYear), reviewedAt: '2026-01-01T00:00:00Z' })) } }));
    TestBed.configureTestingModule({ providers: [PerformanceReportService,
      { provide: AnalysisReportCalculationService, useValue: { execute, fingerprint: async (content: string) => content } },
      { provide: AnalysisReviewCommandHandler, useValue: { confirm } },
      { provide: WorkspaceCommandBoundary, useValue: new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService) },
      { provide: PerformanceEditor, useValue: { state: signal('idle') } },
      { provide: AccountReportWorkbenchContext, useValue: { workspace: store, stage,
        key: computed(() => store.accountReports()[0]?.guid ?? ''), report: computed(() => store.accountReports()[0]),
        status: { state: signal('ready') }, findings,
        navigation: { accountReportWorkbenchRoute: (_account, _report, tab) => [tab] }, dashboardRoute: () => ['dashboard'] } }
    ] });
    service = TestBed.inject(PerformanceReportService);
  });
  afterEach(() => TestBed.resetTestingModule());
  async function settle() { TestBed.tick(); await TestBed.inject(ApplicationRef).whenStable(); TestBed.tick(); }
  it.each(['energy', 'water'] as const)('checks only the selected %s year and computes baseline-through-year data', async category => {
    store.publish(fixture(category)); await settle(); expect(execute).not.toHaveBeenCalled();
    stage.set('data-checks'); await settle();
    expect(service.checks.state().value?.checks?.map(check => check.reportYear)).toEqual([2023]);
    expect(service.workflow().completed).toBe(true);
    stage.set('report'); await settle();
    expect(service.state().value?.performance?.facilityTotals.map(item => item.year)).toEqual([2022, 2023]);
    expect(execute.mock.calls.map(([request]) => request.operation)).toEqual(['checks', 'performance']);
  });
  it('supports baseline-only generation through the same checks gate', async () => {
    const snapshot = fixture(); snapshot.accountReports[0].reportYear = 2022; store.publish(snapshot);
    stage.set('report'); await settle();
    expect(service.workflow().completed).toBe(true);
    expect(service.state().value?.performance?.facilityTotals.map(item => item.year)).toEqual([2022]);
  });
  it('requires explicit acknowledgment for warnings and shares canonical receipts', async () => {
    findings.set([{ severity: 'warning' }]); stage.set('report'); await settle();
    expect(service.state().state).toBe('review-required');
    expect(execute.mock.calls.every(([request]) => request.operation === 'checks')).toBe(true);
    expect(store.accountAnalyses()[0].dataCheckReviews).toBeUndefined();
    stage.set('data-checks'); await settle(); await service.confirmReview(); await settle();
    expect(store.accountAnalyses()[0].dataCheckReviews?.map(item => item.reportYear)).toEqual([2023]);
    stage.set('report'); await settle(); expect(service.state().value?.performance).toBeDefined();
  });
  it('suppresses stale values immediately and reuses results for presentation changes', async () => {
    stage.set('report'); await settle();
    const result = service.state().value?.performance; expect(result).toBeDefined();
    const report = store.accountReports()[0];
    const renamed = { ...report, name: 'Renamed', performanceReportSetup: { ...report.performanceReportSetup, includeActual: true } };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [renamed] }] });
    await settle(); expect(service.state().value?.performance).toBe(result);
    expect(execute.mock.calls.filter(([request]) => request.operation === 'performance')).toHaveLength(1);
    const reading = { ...store.meterData()[15], totalEnergyUse: 12 };
    store.publishCommittedPatch({ collections: [{ collection: 'meterData', upsert: [reading] }] });
    expect(service.state().value?.performance).toBeUndefined();
    await settle(); expect(service.state().value?.performance).not.toEqual(result);
  });
  it('returns errors with retry and cancels outstanding work on destruction', async () => {
    execute.mockImplementationOnce(() => throwError(() => new Error('Worker failed')));
    stage.set('report'); await settle(); expect(service.state().state).toBe('error');
    service.retry(); await settle(); expect(service.state().value?.performance).toBeDefined();
    const pending = new Subject<AnalysisReportWorkerResponse>();
    execute.mockImplementation(request => request.operation === 'performance' ? pending : calculate(request));
    service.retry(); await settle(); expect(pending.observed).toBe(true);
    TestBed.resetTestingModule(); expect(pending.observed).toBe(false);
  });
  it('blocks critical issues and invalid period inputs', async () => {
    findings.set([{ severity: 'error' }]); stage.set('report'); await settle();
    expect(service.state().state).toBe('error'); expect(execute).not.toHaveBeenCalled();
    findings.set([]); const snapshot = fixture(); snapshot.accountReports[0].reportYear = 2000; store.publish(snapshot);
    await settle(); expect(service.state().state).toBe('error'); expect(execute).not.toHaveBeenCalled();
  });
});
