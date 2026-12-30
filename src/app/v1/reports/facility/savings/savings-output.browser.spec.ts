import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { server } from 'vitest/browser';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { buildFacilityAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportArtifact } from '@shared/report-output/report-output.models';
import { FacilitySavingsReportService } from './savings-report.service';
import { FacilitySavingsOutputService } from './savings-output.service';

describe('Facility Savings files', () => {
  it('generates PDF and editable PowerPoint from the complete report without a mounted preview', async () => {
    const snapshot = analysisReportFixture('water'), facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    report.name = 'Plant water savings';
    const period = { endMonth: 5, endYear: 2024 };
    Object.assign(report.savingsReportSettings, period);
    report.savingsReportSettings.analysisTableColumns.rollingSavings = true;
    const results = calculateFacilitySavings({ analysis, facility, dependencies: [analysis], assessmentVersion: snapshot.account.assessmentReportVersion,
      meters: [...snapshot.meters], readings: [...snapshot.meterData], predictors: [], predictorData: [], period });
    const checked = calculateAnalysisDataChecks(buildFacilityAnalysisReportInputs(snapshot, facility.guid, analysis.guid), period.endYear);
    const checks = [{ ...checked, groups: checked.groups.map(group => ({ ...group, minor: ['Sample model finding.'] })) }];
    const stage = signal('report');
    const flush = vi.fn(async () => true);
    const downloaded: ReportArtifact[] = [];
    TestBed.configureTestingModule({ providers: [FacilitySavingsOutputService,
      { provide: FacilitySavingsReportService, useValue: {
        context: { stage, key: () => 'facility-savings', report: () => report, facility: () => facility },
        editor: { selectedAnalysis: () => analysis, flush }, groupNames: () => ({ group: 'Water intake' }),
        state: () => ({ state: 'ready', value: { results, checks } })
      } },
      { provide: ReportFileDeliveryService, useValue: { download: (artifact: ReportArtifact) => downloaded.push(artifact) } }
    ] });
    const output = TestBed.inject(FacilitySavingsOutputService).output;
    expect(document.querySelector('app-savings-document')).toBeNull();
    await output.generate('pdf');
    await output.generate('pptx');
    expect(downloaded).toHaveLength(2);
    expect(flush).toHaveBeenCalledTimes(2);

    const [pdf, ppt] = downloaded;
    expect(pdf.fileName).toBe(facility.name + ' - ' + report.name + '.pdf');
    expect(ppt.fileName).toBe(facility.name + ' - ' + report.name + '.pptx');
    await saveArtifact(pdf, 'facility-savings.pdf');
    await saveArtifact(ppt, 'facility-savings.pptx');
    const pdfText = new TextDecoder().decode(await pdf.blob.arrayBuffer());
    expect(pdfText).toContain('%PDF-');
    expect(pdfText).toContain('/DCTDecode');
    expect(pdfText).toContain('/Outlines');
    expect(pdfText).toContain('Water intake');
    const zip = await JSZip.loadAsync(await ppt.blob.arrayBuffer());
    const paths = Object.keys(zip.files);
    const nativeChart = paths.find(path => /^ppt\/charts\/chart\d+\.xml$/.test(path));
    expect(nativeChart).toBeDefined();
    expect(await zip.file(nativeChart!)!.async('string')).toMatch(/<c:tickLblSkip val="3"\/>/);
    expect(paths.some(path => /^ppt\/media\/image/.test(path))).toBe(true);
    const slides = await Promise.all(paths.filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).map(path => zip.file(path)!.async('string')));
    const content = slides.join('\n');
    expect(content).toContain('<a:tbl>');
    expect(content).toContain('Water intake');
    expect(content).toContain('Model Validation Check');
    const cells = slides.flatMap(slide => Array.from(new DOMParser().parseFromString(slide, 'application/xml').getElementsByTagName('a:tc'))
      .map(cell => Array.from(cell.getElementsByTagName('a:t')).map(run => run.textContent).join(' ').replace(/\s+/g, ' ')));
    expect(cells.some(cell => cell.includes('Sample model finding.'))).toBe(true);
    expect(cells.some(cell => cell.includes('Jun 2024'))).toBe(true);
    expect(cells.some(cell => cell.includes('Rolling savings'))).toBe(true);
    expect(cells.some(cell => cell.includes('Jul 2024'))).toBe(false);

    let finish!: (value: Blob) => void;
    const held = new Promise<Blob>(resolve => { finish = resolve; });
    const build = vi.spyOn(TestBed.inject(PdfReportWriter), 'build').mockReturnValueOnce(held);
    const exporting = output.generate('pdf');
    await expect.poll(() => build.mock.calls.length).toBe(1);
    stage.set('setup');
    TestBed.tick();
    finish(pdf.blob);
    await exporting;
    expect(output.available()).toBe(false);
    expect(downloaded).toHaveLength(2);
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
