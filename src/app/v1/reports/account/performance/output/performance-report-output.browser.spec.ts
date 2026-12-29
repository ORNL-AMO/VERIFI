import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { server } from 'vitest/browser';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { ReportArtifact } from '@shared/report-output/report-output.models';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { PerformanceReportService } from '../performance-report.service';
import { PerformanceReportOutputService } from './performance-report-output.service';
import { performanceExportFixture } from './performance-export.testing';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { PerformancePdfChart, performancePdfDocument } from './performance-report-pdf';
import { performanceDocumentSections } from '../performance-document.view';

describe('Performance PDF in Chromium', () => {
  afterEach(() => TestBed.resetTestingModule());
  it.each(['energy', 'water'] as const)('exports real %s charts and native tables without a mounted report', async category => {
    const fixture = performanceExportFixture(category), workspace = new AccountWorkspaceStore(); workspace.publish(fixture.workspace);
    const delivered: ReportArtifact[] = [], flush = vi.fn(async () => true);
    TestBed.configureTestingModule({ providers: [PerformanceReportOutputService,
      { provide: AccountReportWorkbenchContext, useValue: { workspace, key: () => 'account:report', stage: signal('report'), report: computed(() => workspace.accountReports()[0]) } },
      { provide: PerformanceEditor, useValue: { setupValid: signal(true), flush } },
      { provide: PerformanceReportService, useValue: { state: signal({ state: 'ready', value: { inputs: fixture.inputs, performance: fixture.result } }) } },
      { provide: ReportFileDeliveryService, useValue: { download: (artifact: ReportArtifact) => delivered.push(artifact) } }
    ] });
    const output = TestBed.inject(PerformanceReportOutputService).output;
    await output.generate('pdf'); expect(output.state(), output.state().message).toMatchObject({ phase: 'idle' }); expect(delivered).toHaveLength(1);
    const artifact = delivered[0], bytes = await artifact.blob.arrayBuffer(), raw = new TextDecoder('windows-1252').decode(bytes);
    expect(artifact.mimeType).toBe('application/pdf');
    expect(artifact.fileName).toBe(`${fixture.workspace.account.name} - ${fixture.report.name}.pdf`);
    expect(raw.startsWith('%PDF-')).toBe(true); expect(raw).toContain('/Subtype /Image'); expect(raw).toContain('/Outlines');
    for (const title of ['Performance Summary', 'Utility Performance', 'Facility Performance Details', 'Group Performance Details']) expect(raw).toContain(title);
    const outline = outlineEntries(raw);
    for (const scope of ['Facility', 'Group']) {
      const rankings = outline.filter(entry => entry.title === `${scope} Top / Low Performers`);
      expect(rankings).toHaveLength(1);
      expect(rankings[0].page).toBe(outline.find(entry => entry.title === `${scope} Performance`)!.page + 1);
      if (scope === 'Facility') {
        expect(outline.find(entry => entry.title === 'Savings By Facility')!.page).toBeGreaterThan(rankings[0].page);
      }
    }
    expect(outline.some(entry => /\(\d+\/\d+\)/.test(entry.title))).toBe(false);
    expect(outline.some(entry => entry.title.startsWith('Plant A -'))).toBe(false);
    expect(outline.find(entry => entry.title === 'Savings Breakdown by Facility')!.page)
      .toBe(outline.find(entry => entry.title === 'Performance Summary')!.page + 2);
    for (const scope of ['Utility', 'Facility', 'Group']) {
      const chapter = outline.find(entry => entry.title === `${scope} Performance`)!.page;
      const details = outline.filter(entry => entry.title === `${scope} Performance Details`);
      expect(details).toHaveLength(1); expect(details[0].page).toBeGreaterThan(chapter);
      for (const metric of ['Actual', 'Adjusted baseline use', 'Savings', 'Contribution']) expect(outline.some(entry => entry.title === `${scope} ${metric}`)).toBe(false);
      if (scope === 'Utility') {
        expect(details[0].page).toBe(chapter + 1);
        const savings = outline.find(entry => entry.title === 'Savings By Utility')!.page;
        expect(savings).toBe(details[0].page + 4);
        expect(outline.find(entry => entry.title === 'Contribution By Utility')!.page).toBe(savings + 1);
      }
    }
    expect(document.querySelector('[data-report-chart-capture], app-performance-preview')).toBeNull();
    expect(flush).toHaveBeenCalledOnce();
    await saveArtifact(artifact.blob, `performance-${category}`);
  }, 60000);
  it('exports long facility tables and bounded heatmap panels without dropping years or facilities', async () => {
    const fixture = performanceExportFixture(), years = Array.from({ length: 23 }, (_, index) => 2001 + index);
    const facilities = Array.from({ length: 27 }, (_, index) => ({ ...fixture.workspace.facilities[0], guid: `facility-${index}`,
      name: `Manufacturing facility ${String(index + 1).padStart(2, '0')} - regional production operations` }));
    const annual = fixture.result.annualFacilityData[0].annualData.at(-1)!;
    const result = { ...fixture.result, facilityTotals: years.map(year => ({ ...fixture.result.facilityTotals.at(-1)!, year })),
      annualFacilityData: facilities.map(facility => ({ facility, annualData: years.map(year => ({ ...annual, year,
        actual: annual.actual / 27, adjusted: annual.adjusted / 27, contribution: annual.contribution / 27 })) })) };
    const settings = { ...fixture.settings, includeOverview: false, includeUtilityPerformanceDetails: false, includeGroupPerformanceDetails: false,
      includeFacilityRankings: false, includeFacilitySavingsChart: false, includeFacilityContributionChart: false, includeFacilityFocusedTrend: false };
    const pdfDocument = performancePdfDocument({ ...fixture.snapshot, overview: undefined,
      description: 'Energy Analysis - Source energy (MMBtu) - 2001-2023',
      sections: performanceDocumentSections(result, { ...fixture.report.performanceReportSetup, ...settings }, { ...fixture.context, baselineYear: 2001, facilities }) });
    TestBed.configureTestingModule({}); const images = TestBed.inject(EChartsImageService);
    for (const section of pdfDocument.sections) if (section.type === 'chart') {
      const chart = section as PerformancePdfChart;
      chart.imageDataProvider = () => images.capture(chart.option, { ...PDF_CHART_IMAGE_OPTIONS, height: chart.height });
    }
    const blob = await TestBed.inject(PdfReportWriter).build(pdfDocument, { strictAssets: true, orientation: 'landscape', format: 'a4' });
    const raw = new TextDecoder('windows-1252').decode(await blob.arrayBuffer());
    expect(pdfDocument.sections.filter(section => section.type === 'chart')).toHaveLength(18);
    expect((raw.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(20);
    expect(pdfDocument.sections.filter(section => section.type === 'table')).toHaveLength(2);
    const outline = outlineEntries(raw);
    expect(outline.filter(entry => entry.title === 'Savings by facility and year (%)')).toHaveLength(1);
    expect(outline.filter(entry => entry.title === 'Contribution by facility and year (pp)')).toHaveLength(1);
    expect(outline.some(entry => /\(\d+\/\d+\)/.test(entry.title))).toBe(false);
    expect(document.querySelector('[data-report-chart-capture]')).toBeNull();
    await saveArtifact(blob, 'performance-dense');
  }, 60000);
});

function outlineEntries(raw: string): { title: string; page: number }[] {
  const pages = [...raw.matchAll(/(\d+) 0 obj\s*<<\s*\/Type \/Page\b/g)].map(match => match[1]);
  return [...raw.matchAll(/\/Title \(((?:\\.|[^\\)])*)\)[\s\S]*?\/Dest \[(\d+) 0 R/g)]
    .map(match => ({ title: match[1].replace(/\\([()\\])/g, '$1'), page: pages.indexOf(match[2]) + 1 }));
}

async function saveArtifact(blob: Blob, name: string): Promise<void> {
  const directory = server.config.env['VERIFI_EXPORT_ARTIFACT_DIR'] as string | undefined;
  if (!directory) return;
  const encoded = await new Promise<string>((resolve, reject) => { const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
  await server.commands.writeFile(`${directory}/${name}.pdf`, encoded, 'base64');
}
