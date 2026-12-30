import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { server } from 'vitest/browser';
import { calculateCostSavingsReport } from '@domain/reports/cost-savings-report';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportArtifact } from '@shared/report-output/report-output.models';
import { CostSavingsReportService } from './cost-savings-report.service';
import { CostSavingsOutputService } from './cost-savings-output.service';

describe('Cost Savings PDF delivery', () => {
  it('generates a chart-bearing PDF without preview and cancels late delivery on stage changes', async () => {
    const { request, report, facility, analysis } = costSavingsReportFixture('water');
    Object.assign(report.costSavingsReportSettings, { monthlySavingsTable: true, groupMonthlyTable: true });
    const results = calculateCostSavingsReport(request), stage = signal('report');
    const flush = vi.fn(async () => true), downloaded: ReportArtifact[] = [];
    TestBed.configureTestingModule({ providers: [CostSavingsOutputService,
      { provide: CostSavingsReportService, useValue: {
        context: { stage, key: () => 'cost-savings', report: () => report, facility: () => facility },
        editor: { selectedAnalysis: () => analysis, flush }, groupNames: () => ({ group: 'Water intake' }),
        state: () => ({ state: 'ready', value: { results } })
      } },
      { provide: ReportFileDeliveryService, useValue: { download: (artifact: ReportArtifact) => downloaded.push(artifact) } }
    ] });
    const output = TestBed.inject(CostSavingsOutputService).output;
    expect(document.querySelector('app-savings-document')).toBeNull();
    const pdfBuild = vi.spyOn(TestBed.inject(PdfReportWriter), 'build');
    await output.generate('pdf');
    expect(downloaded).toHaveLength(1);
    expect(flush).toHaveBeenCalledOnce();
    const [pdf] = downloaded;
    expect(pdf.fileName).toBe(facility.name + ' - ' + report.name + '.pdf');
    await saveArtifact(pdf, 'facility-cost-savings.pdf');
    const text = new TextDecoder().decode(await pdf.blob.arrayBuffer());
    expect(text).toContain('%PDF-'); expect(text).toContain('/DCTDecode'); expect(text).toContain('/Outlines');
    expect(text).toContain('Water intake');
    expect(pdfBuild.mock.calls[0][0].sections).toContainEqual(expect.objectContaining({
      type: 'table', title: 'Annual Avoided Cost Savings', rows: [['2023', '$ 483.00', '$ 483.00']]
    }));
    pdfBuild.mockRestore();
    let finish!: (value: Blob) => void;
    const held = new Promise<Blob>(resolve => { finish = resolve; });
    const build = vi.spyOn(TestBed.inject(PdfReportWriter), 'build').mockReturnValueOnce(held);
    const exporting = output.generate('pdf');
    await expect.poll(() => build.mock.calls.length).toBe(1);
    stage.set('setup'); TestBed.tick(); finish(pdf.blob);
    await exporting;
    expect(output.available()).toBe(false); expect(downloaded).toHaveLength(1);
  }, 30000);
});

async function saveArtifact(file: ReportArtifact, name: string): Promise<void> {
  const directory = server.config.env['VERIFI_EXPORT_ARTIFACT_DIR'] as string | undefined;
  if (!directory) return;
  const encoded = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file.blob);
  });
  await server.commands.writeFile(directory + '/' + name, encoded, 'base64');
}
