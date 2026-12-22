import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { PerformanceReportService } from '../performance-report.service';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { EChartsImageService } from '@app/v1/shared/charts/echarts-image.service';
import { PerformanceReportOutputService } from './performance-report-output.service';
import { PerformancePdfDocument } from './performance-report-pdf';
import { performanceExportFixture } from './performance-export.testing';
import { performanceSummaryResult } from '../testing/performance-summary-fixture';

function setup() {
  const fixture = performanceExportFixture(), workspace = new AccountWorkspaceStore(); workspace.publish(fixture.workspace);
  const stage = signal('report'), valid = signal(true);
  const ready = { state: 'ready', value: { inputs: fixture.inputs, performance: fixture.result } };
  const state = signal<{ state: string; message?: string; value?: typeof ready.value }>(ready);
  const flush = vi.fn(async () => true), download = vi.fn(), capture = vi.fn(async (_option: unknown, _options: unknown, _signal?: AbortSignal) => 'data:image/jpeg;base64,test');
  const blob = new Blob(['%PDF-test'], { type: 'application/pdf' });
  const build = vi.fn(async (document: PerformancePdfDocument, _options: unknown) => {
    for (const section of document.sections) if (section.type === 'chart') await section.imageDataProvider!();
    return blob;
  });
  TestBed.configureTestingModule({ providers: [PerformanceReportOutputService,
    { provide: AccountReportWorkbenchContext, useValue: { workspace, stage, key: () => 'account:report', report: computed(() => workspace.accountReports()[0]) } },
    { provide: PerformanceEditor, useValue: { setupValid: valid, flush } }, { provide: PerformanceReportService, useValue: { state } },
    { provide: PdfReportWriter, useValue: { build } }, { provide: EChartsImageService, useValue: { capture } },
    { provide: ReportFileDeliveryService, useValue: { download } }
  ] });
  const service = TestBed.inject(PerformanceReportOutputService);
  return { ...fixture, workspace, stage, valid, state, ready, flush, download, build, capture, blob, service, output: service.output };
}
describe('Performance PDF export lifecycle', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('exports the capped count and facility ranking rows without changing the saved preference', async () => {
    const view = setup();
    view.state.set({ ...view.ready, value: { ...view.ready.value, performance: performanceSummaryResult([3, -1, 2]) } });
    const source = view.service.source();
    expect(source.state).toBe('ready');
    if (source.state !== 'ready') throw new Error('Expected an exportable report.');
    expect(source.value.count).toBe(3);
    expect(source.value.sections.find(section => section.id === 'facility')!.rankings.every(ranking => ranking.rows.length === 3)).toBe(true);
    await view.output.generate('pdf');
    expect(view.download).toHaveBeenCalledOnce();
    expect(view.build.mock.calls[0][0].sections.some(section => section.title?.startsWith('Top 5 / Low 5'))).toBe(false);
    expect(view.workspace.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(5);
  });
  it('flushes edits, captures independent charts, and starts one named PDF download', async () => {
    const view = setup();
    view.flush.mockImplementationOnce(async () => {
      const renamed = { ...view.workspace.accountReports()[0], name: 'Saved report' };
      view.workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [renamed] }] }); return true;
    });
    expect(view.output.formats).toEqual(['pdf']); await view.output.generate('pdf');
    expect(view.flush).toHaveBeenCalledOnce();
    expect(view.build.mock.calls[0][0].metadata.title).toBe('Saved report');
    expect(view.build.mock.calls[0][0].metadata.subtitle).toBe(view.workspace.account()!.name);
    expect(view.build.mock.calls[0][1]).toMatchObject({ strictAssets: true, orientation: 'landscape', format: 'a4' });
    expect(view.capture).toHaveBeenCalled();
    expect(view.capture.mock.calls[0][1]).toMatchObject({ format: 'jpeg', width: 1200 });
    expect(view.download).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileName: `${view.workspace.account()!.name} - Saved report.pdf`, blob: view.blob }), expect.any(AbortSignal));
    expect(document.querySelector('app-performance-preview')).toBeNull();
  });
  it('gates Setup, invalid drafts, review, loading, errors and empty content', () => {
    const view = setup();
    view.stage.set('setup'); expect(view.output.available()).toBe(false);
    view.stage.set('report'); view.valid.set(false); expect(view.output.available()).toBe(false); view.valid.set(true);
    for (const state of ['waiting', 'loading', 'review-required', 'error']) {
      view.state.set({ state }); expect(view.output.available()).toBe(false);
      expect(view.service.source()).toMatchObject({ state: 'unavailable', transient: ['waiting', 'loading'].includes(state) });
    }
    view.state.set(view.ready);
    const saved = view.workspace.accountReports()[0], empty = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup,
      includeOverview: false, includeUtilityPerformanceDetails: false, includeFacilityPerformanceDetails: false, includeGroupPerformanceDetails: false } };
    view.workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [empty] }] }); expect(view.output.available()).toBe(false);
  });
  it('suppresses stale downloads when report content changes during generation', async () => {
    const view = setup(); let resolve!: (blob: Blob) => void;
    view.build.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const exporting = view.output.generate('pdf'); await vi.waitFor(() => expect(view.build).toHaveBeenCalled());
    const renamed = { ...view.workspace.accountReports()[0], name: 'Changed during export' };
    view.workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [renamed] }] }); TestBed.tick();
    resolve(view.blob); await exporting; expect(view.download).not.toHaveBeenCalled(); expect(view.output.busy()).toBe(false);
  });
  it('excludes focused trends from PDF freshness and blocks focused-only report exports', () => {
    const view = setup(), before = view.service.source(), saved = view.workspace.accountReports()[0];
    const changedFocus = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeFacilityFocusedTrend: false } };
    view.workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [changedFocus] }] });
    expect(view.service.source()).toEqual(before);
    const focusedOnly = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeOverview: false,
      includeUtilityPerformanceDetails: false, includeGroupPerformanceDetails: false,
      includeFacilityActualTable: false, includeFacilityAdjustedTable: false, includeFacilityRankings: false, includeFacilitySavingsChart: false,
      includeFacilityContributionChart: false, includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: false, includeFacilityFocusedTrend: true } };
    view.workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [focusedOnly] }] });
    expect(view.output.available()).toBe(false);
  });
  it('keeps its content key through unrelated facility changes', () => {
    const view = setup(), before = view.service.source();
    const unrelated = { ...view.workspace.facilities()[0], id: 999, guid: 'outside-report', name: 'Outside report' };
    view.workspace.publishCommittedPatch({ collections: [{ collection: 'facilities', upsert: [unrelated] }] });
    expect(view.service.source()).toEqual(before);
  });
  it('blocks partial files on image failure, supports retry, and cancels late work', async () => {
    const view = setup(); view.capture.mockRejectedValueOnce(new Error('Image failed'));
    await view.output.generate('pdf'); expect(view.download).not.toHaveBeenCalled(); expect(view.output.state().phase).toBe('error');
    await view.output.generate('pdf'); expect(view.download).toHaveBeenCalledOnce();
    let resolve!: (blob: Blob) => void; view.build.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const pending = view.output.generate('pdf'); await vi.waitFor(() => expect(view.build).toHaveBeenCalledTimes(3));
    view.output.cancel(); resolve(view.blob); await pending; expect(view.download).toHaveBeenCalledOnce();
  });
});
