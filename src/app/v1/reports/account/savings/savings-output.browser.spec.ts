import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { server } from 'vitest/browser';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportArtifact } from '@shared/report-output/report-output.models';
import { AccountSavingsReportService } from './savings-report.service';
import { AccountSavingsOutputService } from './savings-output.service';
import { accountSavingsSnapshot } from './testing/savings-report-fixtures';

describe('Account Savings files', () => {
  it('generates complete PDF and editable PowerPoint without a mounted preview and suppresses late delivery', async () => {
    const snapshot = accountSavingsSnapshot('water'), record = snapshot.accountReports[0];
    Object.assign(record.accountSavingsReportSetup, { includePerformanceActual: true, includePerformanceAdjusted: true,
      includePerformanceSavings: true, includePerformanceContribution: true });
    Object.assign(record.accountSavingsReportSetup.analysisTableColumns, { SEnPI: true, bankedSavings: true,
      savingsUnbanked: true, savings: true, rollingSavings: true, rolling12MonthImprovement: true });
    const predictor = { id: 'retained-production', name: 'Retained production variable', unit: 'units',
      production: true, productionInAnalysis: true, regressionCoefficient: 1 };
    snapshot.facilityAnalyses[0].groups[0].predictorVariables = [predictor];
    record.accountSavingsReportSetup.analysisTableColumns.productionVariables = true;
    record.accountSavingsReportSetup.analysisTableColumns.predictors = [{ predictor, display: true, usedInAnalysis: true }];
    record.endMonth = 5;
    const results = calculateAccountSavings({ inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 5, endYear: 2023 } });
    const stage = signal('report'), flush = vi.fn(async () => true), downloaded: ReportArtifact[] = [];
    TestBed.configureTestingModule({ providers: [AccountSavingsOutputService,
      { provide: AccountSavingsReportService, useValue: { context: { stage, key: () => 'account-savings', report: () => record,
        workspace: { snapshot: () => snapshot } }, editor: { selectedAnalysis: () => snapshot.accountAnalyses[0], flush },
        state: () => ({ state: 'ready', value: { results } }) } },
      { provide: ReportFileDeliveryService, useValue: { download: (artifact: ReportArtifact) => downloaded.push(artifact) } }
    ] });
    const output = TestBed.inject(AccountSavingsOutputService).output;
    expect(document.querySelector('app-savings-document')).toBeNull();
    await output.generate('pdf'); await output.generate('pptx');
    expect(downloaded).toHaveLength(2); expect(flush).toHaveBeenCalledTimes(2);
    const [pdf, ppt] = downloaded;
    expect(pdf.fileName).toBe(snapshot.account.name + ' - ' + record.name + '.pdf');
    expect(ppt.fileName).toBe(snapshot.account.name + ' - ' + record.name + '.pptx');
    await saveArtifact(pdf, 'account-savings.pdf'); await saveArtifact(ppt, 'account-savings.pptx');
    const pdfText = new TextDecoder().decode(await pdf.blob.arrayBuffer());
    expect(pdfText).toContain('%PDF-'); expect(pdfText).toContain('/Outlines');
    expect(pdfText).toContain('Account results'); expect(pdfText).toContain('Facility performance');
    const outlineTitles = Array.from(pdfText.matchAll(/\/Title\s*\(([^)]*)\)/g), match => match[1]);
    expect(outlineTitles.filter(title => title === 'Facility performance')).toHaveLength(1);
    expect(outlineTitles.some(title => title.startsWith('Facility performance - '))).toBe(false);
    expect(outlineTitles[outlineTitles.indexOf('Facility performance') + 1]).toBe('Savings by facility');
    expect(pdfText).not.toContain('Retained production variable');
    expect(pdfText).not.toContain('Production Variables');
    const zip = await JSZip.loadAsync(await ppt.blob.arrayBuffer()), paths = Object.keys(zip.files);
    expect(paths.some(path => /^ppt\/charts\/chart\d+\.xml$/.test(path))).toBe(true);
    const slides = await Promise.all(paths.filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).map(path => zip.file(path)!.async('string')));
    const cover = new DOMParser().parseFromString(await zip.file('ppt/slides/slide1.xml')!.async('string'), 'application/xml');
    const coverText = Array.from(cover.getElementsByTagName('a:t'), run => run.textContent);
    expect(coverText).toEqual([record.name, snapshot.account.name,
      new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })]);
    const incremental = slides.filter(slide => slide.includes('Results - Incremental Improvement'));
    expect(incremental).toHaveLength(4); // Account annual, two monthly pages, and facility annual.
    for (const [title, columnCount] of [['Consumption', 7], ['Incremental Improvement', 8]] as const) {
      const monthly = slides.filter(slide => slide.includes('Monthly Results - ' + title));
      expect(monthly).toHaveLength(2);
      const tables = monthly.map(slide => new DOMParser().parseFromString(slide, 'application/xml').getElementsByTagName('a:tbl')[0]);
      expect(tables.map(table => table.getElementsByTagName('a:tr').length - 2)).toEqual([12, 6]);
      expect(tables.map(table => table.getElementsByTagName('a:gridCol').length)).toEqual([columnCount, columnCount]);
      const firstColumn = tables.flatMap(table => Array.from(table.getElementsByTagName('a:tr')).slice(2)
        .map(row => row.getElementsByTagName('a:tc')[0].textContent?.trim()));
      expect(firstColumn[0]).toBe('Jan 2022'); expect(firstColumn.at(-1)).toBe('Jun 2023');
      expect(new Set(firstColumn).size).toBe(18);
    }
    const content = slides.join(' ');
    expect(content).not.toContain('Retained production variable');
    expect(content).not.toContain('Production Variables');
    expect(content).toContain('<a:tbl>'); expect(content).toContain('Plant A');
    const cells = slides.flatMap(slide => Array.from(new DOMParser().parseFromString(slide, 'application/xml').getElementsByTagName('a:tc'))
      .map(cell => Array.from(cell.getElementsByTagName('a:t')).map(run => run.textContent).join(' ').replace(/\s+/g, ' ')));
    expect(cells.some(cell => cell.includes('Jun 2023'))).toBe(true);
    expect(cells).toContain('Savings (%)'); expect(cells).toContain('Change (%)');
    expect(cells).toContain('Actual (kgal)'); expect(cells).toContain('Contribution (%)');
    let finish!: (value: Blob) => void;
    const held = new Promise<Blob>(resolve => finish = resolve);
    const build = vi.spyOn(TestBed.inject(PdfReportWriter), 'build').mockReturnValueOnce(held);
    const exporting = output.generate('pdf'); await expect.poll(() => build.mock.calls.length).toBe(1);
    stage.set('setup'); TestBed.tick(); finish(pdf.blob); await exporting;
    expect(output.available()).toBe(false); expect(downloaded).toHaveLength(2);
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
