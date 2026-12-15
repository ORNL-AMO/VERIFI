import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmissionsAssets } from '@platform/reports/emissions-assets.service';
import { PdfReportOptions, PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { ReportDocument } from '@shared/report-output/report-document.model';
import { ChartSection } from '@shared/report-output/report-section.model';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { EmissionsReportSnapshot } from '../emissions-report-snapshot';
import { EmissionsReportService } from '../emissions-report.service';
import { EMISSIONS_SECTION_OPTIONS } from '../emissions-report-options';
import { emissionsOutputSnapshot } from '../testing/emissions-report-output-fixture';
import { EmissionsReportOutputService } from './emissions-report-output.service';

function setup() {
  const snapshot = signal<EmissionsReportSnapshot | undefined>(emissionsOutputSnapshot());
  const stage = signal('report'), valid = signal(true), state = signal({ state: 'ready', message: '' });
  const flush = vi.fn(async () => true), download = vi.fn();
  const build = vi.fn(async (_document: ReportDocument, _options?: PdfReportOptions) => new Blob(['%PDF-test'], { type: 'application/pdf' }));
  const capture = vi.fn(async () => 'chart-image'), template = vi.fn(async (_signal?: AbortSignal) => new ArrayBuffer(0));
  TestBed.configureTestingModule({ providers: [EmissionsReportOutputService,
    { provide: EmissionsReportService, useValue: { exportSnapshot: snapshot, context: { stage }, state, editor: { setupValid: valid, flush } } },
    { provide: PdfReportWriter, useValue: { build } }, { provide: EChartsImageService, useValue: { capture } },
    { provide: EmissionsAssets, useValue: { template } }, { provide: ReportFileDeliveryService, useValue: { download } }
  ] });
  const service = TestBed.inject(EmissionsReportOutputService);
  return { service, output: service.output, snapshot, stage, valid, state, flush, build, capture, template, download };
}

describe('Emissions report output lifecycle', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('flushes before capturing saved settings and uses strict shared PDF rendering and delivery', async () => {
    const view = setup();
    view.flush.mockImplementationOnce(async () => {
      view.snapshot.update(value => ({ ...value!, report: { ...value!.report, name: 'Saved emissions' } }));
      return true;
    });
    await view.output.generate('pdf');
    expect(view.output.formats).toEqual(['pdf', 'xlsx']);
    expect(view.flush).toHaveBeenCalledOnce();
    expect(view.build.mock.calls[0][0].metadata.title).toBe('Saved emissions');
    expect(view.build.mock.calls[0][1]).toMatchObject({ strictAssets: true, orientation: 'landscape', format: 'a4' });
    const chart = view.build.mock.calls[0][0].sections.find((section): section is ChartSection => section.type === 'chart')!;
    await chart.imageDataProvider!();
    expect(view.capture).toHaveBeenCalledWith(expect.objectContaining({ series: expect.any(Array) }), PDF_CHART_IMAGE_OPTIONS, expect.any(AbortSignal));
    expect(view.download).toHaveBeenCalledWith(expect.objectContaining({
      fileName: view.snapshot()!.account.name + ' - Saved emissions.pdf', mimeType: 'application/pdf'
    }), expect.any(AbortSignal));
    expect(view.output.state().message).toContain('Download started');
  });

  it('gates invalid, empty, waiting and non-Report states without loading assets', async () => {
    const view = setup();
    view.stage.set('setup'); expect(view.output.available()).toBe(false);
    view.stage.set('report'); view.valid.set(false); expect(view.output.available()).toBe(false);
    view.valid.set(true); view.snapshot.set(undefined); view.state.set({ state: 'loading', message: 'Preparing' });
    expect(view.service.source()).toMatchObject({ state: 'unavailable', transient: true });
    const empty = emissionsOutputSnapshot();
    for (const section of EMISSIONS_SECTION_OPTIONS) empty.report.betterClimateReportSetup[section.key] = false;
    empty.report.betterClimateReportSetup.includeCalculationsForGraphs = false;
    view.snapshot.set(empty); view.state.set({ state: 'ready', message: '' });
    expect(view.output.available()).toBe(false);
    await view.output.generate('xlsx');
    expect(view.template).not.toHaveBeenCalled(); expect(view.download).not.toHaveBeenCalled();
  });

  it('ignores unused metadata but invalidates output settings, goals and facility labels', () => {
    const view = setup(), original = view.service.source();
    if (original.state !== 'ready') throw new Error('Expected ready source');
    const before = original.key;
    const unused = structuredClone(view.snapshot()!);
    unused.report.betterClimateReportSetup.initiativeNotes = [{ year: 2024, note: 'Not exported' }];
    unused.summary.annualFacilitiesSummaries[0].facility.city = 'Unrelated city';
    view.snapshot.set(unused);
    expect(view.service.source()).toMatchObject({ state: 'ready', key: before });
    const name = structuredClone(unused); name.summary.annualFacilitiesSummaries[0].facility.name = 'Renamed facility';
    view.snapshot.set(name); expect(view.service.source()).not.toMatchObject({ key: before });
    const settings = structuredClone(unused); settings.report.betterClimateReportSetup.includePercentReductionsInTables = false;
    view.snapshot.set(settings); expect(view.service.source()).not.toMatchObject({ key: before });
    const goals = structuredClone(unused); goals.account.sustainabilityQuestions.greenhouseReductionTargetYear = 2045;
    view.snapshot.set(goals); expect(view.service.source()).not.toMatchObject({ key: before });
  });

  it.each(['cancel', 'identity', 'settings', 'stage', 'destroy'] as const)(
    'blocks duplicate exports and suppresses late delivery after %s', async change => {
      const view = setup(); let finish!: (blob: Blob) => void;
      view.build.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      const generating = view.output.generate('pdf');
      await vi.waitFor(() => expect(view.build).toHaveBeenCalledOnce());
      await view.output.generate('xlsx'); expect(view.template).not.toHaveBeenCalled();
      if (change === 'cancel') view.output.cancel();
      if (change === 'identity') view.snapshot.update(value => ({ ...value!, identity: { ...value!.identity, accountGuid: 'another-account' } }));
      if (change === 'settings') view.snapshot.update(value => ({ ...value!, report: { ...value!.report,
        betterClimateReportSetup: { ...value!.report.betterClimateReportSetup,
          emissionsDisplay: value!.report.betterClimateReportSetup.emissionsDisplay === 'market' ? 'location' : 'market' } } }));
      if (change === 'stage') view.stage.set('setup');
      if (change === 'destroy') TestBed.resetTestingModule(); else TestBed.tick();
      finish(new Blob(['late'])); await generating;
      expect(view.download).not.toHaveBeenCalled();
      expect(view.build.mock.calls[0][1]?.signal?.aborted).toBe(true);
    });

  it('retains detached work during unrelated pending saves and delivers only when the same source returns', async () => {
    const view = setup(); let finish!: (blob: Blob) => void;
    const snapshot = view.snapshot()!;
    view.build.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const generating = view.output.generate('pdf');
    await vi.waitFor(() => expect(view.build).toHaveBeenCalledOnce());
    view.snapshot.set(undefined); view.state.set({ state: 'waiting', message: 'Saving' }); TestBed.tick();
    finish(new Blob(['ready'])); await Promise.resolve();
    expect(view.download).not.toHaveBeenCalled();
    view.snapshot.set(snapshot); view.state.set({ state: 'ready', message: '' }); TestBed.tick();
    await generating; expect(view.download).toHaveBeenCalledOnce();
  });

  it('surfaces save, asset and required-chart failures without partial delivery and allows retry', async () => {
    const view = setup();
    view.flush.mockResolvedValueOnce(false); await view.output.generate('pdf');
    expect(view.build).not.toHaveBeenCalled(); expect(view.output.state().phase).toBe('error');
    view.template.mockRejectedValueOnce(new Error('Template unavailable'));
    await view.output.generate('xlsx');
    expect(view.output.state().message).toBe('Template unavailable'); expect(view.download).not.toHaveBeenCalled();
    view.capture.mockRejectedValueOnce(new Error('Chart unavailable'));
    view.build.mockImplementationOnce(async document => {
      const chart = document.sections.find((section): section is ChartSection => section.type === 'chart')!;
      await chart.imageDataProvider!();
      return new Blob(['partial']);
    });
    await view.output.generate('pdf');
    expect(view.output.state().message).toBe('Chart unavailable'); expect(view.download).not.toHaveBeenCalled();
    await view.output.generate('pdf'); expect(view.download).toHaveBeenCalledOnce();
  });
});
