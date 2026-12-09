import { Injectable, inject } from '@angular/core';
import { AnalysisResultNumberPipe } from '@app/v1/shared/analysis-results/number/analysis-result-number.pipe';
import { resultMarkerDetails } from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { PptReportWriter } from '@platform/reports/ppt-report-writer';
import { PptDocument } from '@shared/report-output/ppt-document';
import { PptSlide } from '@shared/report-output/ppt-slide';
import { ReportDocument } from '@shared/report-output/report-document.model';
import { ReportSection } from '@shared/report-output/report-section.model';
import { ReportExportContext, ReportExportFormat, reportArtifact } from '@shared/report-output/report-output.models';
import { SavingsChart, nativeSavingsChart, savingsChartOption } from './savings-charts';
import { SavingsDocument, SavingsTable, savingsTableMarkers } from './savings-document';

type ChartProvider = (chart: SavingsChart) => () => Promise<string>;

@Injectable({ providedIn: 'root' })
export class SavingsReportOutput {
  private readonly pdf = inject(PdfReportWriter);
  private readonly ppt = inject(PptReportWriter);
  private readonly images = inject(EChartsImageService);

  async build(format: ReportExportFormat, document: SavingsDocument, context: ReportExportContext) {
    const charts = document.sections.flatMap(section => section.entries.filter((entry): entry is SavingsChart => entry.kind === 'chart'));
    const total = charts.filter(chart => format === 'pdf' || !nativeSavingsChart(chart, chart.title)).length;
    let completed = 0;
    const capture: ChartProvider = chart => async () => {
      context.signal.throwIfAborted();
      context.progress('Rendering report charts…', completed, total);
      const image = await this.images.capture(savingsChartOption(chart), format === 'pdf' ? PDF_CHART_IMAGE_OPTIONS : undefined, context.signal);
      context.progress('Rendering report charts…', ++completed, total);
      return image;
    };
    context.progress('Building report…');
    if (format === 'pdf') {
      const blob = await this.pdf.build(savingsPdf(document, capture), {
        signal: context.signal, strictAssets: true, orientation: 'landscape', format: 'a4'
      });
      return reportArtifact(blob, document.title + ' - Savings Report', format);
    }
    if (format === 'pptx') {
      const blob = await this.ppt.build(savingsPowerPoint(document, capture), {
        signal: context.signal, strictAssets: true, layout: 'wide', minimumTableFontSize: 12
      });
      return reportArtifact(blob, 'Savings Report - ' + document.title, format);
    }
    throw new Error('Savings reports support PDF and PowerPoint.');
  }
}

const formatNumber = new AnalysisResultNumberPipe();
const SAVINGS_TABLE_GROUPS = [
  { section: 'use', label: 'Consumption' },
  { section: 'predictors', label: 'Production Variables' },
  { section: 'improvement', label: 'Incremental Improvement' }
] as const;
const SAVINGS_TABLE_TITLES = { annual: 'Annual Results', monthly: 'Monthly Results' } as const;

function outputTable(table: SavingsTable, unit: string, category: SavingsDocument['category']) {
  const columns = table.view.headers, period = table.period === 'annual' ? 'Year' : 'Month';
  const count = (section: typeof columns[number]['section']) => columns.filter(column => column.section === section).length;
  const useLabel = category === 'water' ? 'Consumption' : 'Energy';
  const headers = [
    { content: period, span: 1 + count('period') },
    { content: useLabel + ' (' + unit + ')', span: count('use') },
    { content: 'Production variables', span: count('predictors') },
    { content: 'Incremental improvement', span: count('improvement') }
  ].filter(group => group.span > 0);
  const subHeaders = [period, ...columns.map(column => column.label + (column.usedInAnalysis ? ' *' : '') + (column.unit ? ' (' + column.unit + ')' : ''))];
  const rows = table.view.rows.map(row => [
    [...(row.leadingMarkers ?? []).map(marker => resultMarkerDetails(marker).label), row.label + (row.latestMonth ? ' *' : ''),
      ...row.markers.map(marker => resultMarkerDetails(marker).label)].join(' · '),
    ...row.cells.map(cell => {
      const value = cell.text ?? (cell.percent && cell.value != null
        ? cell.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + '%' : formatNumber.transform(cell.value));
      return cell.missing ? value + ' (missing)' : value;
    })
  ]);
  const notes = [table.note ? '* ' + table.note : undefined, ...savingsTableMarkers(table).map(marker => resultMarkerDetails(marker).label)];
  if (table.view.rows.some(row => row.missing || row.cells.some(cell => cell.missing))) notes.push('Some predictor data is missing.');
  return { headers, subHeaders, rows, note: notes.filter(Boolean).join(' ') || undefined };
}

function savingsTableBlocks(table: SavingsTable): readonly SavingsTable[] {
  const { headers, rows } = table.view;
  const title = SAVINGS_TABLE_TITLES[table.period];
  const periodColumns = headers.flatMap((column, index) => column.section === 'period' ? [index] : []);
  const blocks = SAVINGS_TABLE_GROUPS.flatMap(({ section, label }) => {
    const columns = headers.flatMap((column, index) => column.section === section ? [index] : []);
    if (!columns.length) return [];
    const indexes = [...periodColumns, ...columns];
    return [{
      ...table, title: title + ' - ' + label,
      view: {
        headers: indexes.map(index => headers[index]),
        rows: rows.map(row => ({ ...row, cells: indexes.map(index => row.cells[index]) }))
      }
    }];
  });
  return blocks.length ? blocks : [{ ...table, title }];
}

function savingsPdfBookmark(title: string, tocLabel = title) {
  return { title, pageBreakBefore: true, tocInclude: true, tocLabel, bookmarkLevel: 1 };
}

export function savingsPdf(document: SavingsDocument, capture: ChartProvider): ReportDocument {
  const sections: ReportSection[] = [];
  for (const section of document.sections) {
    sections.push({ type: 'styledText', verticalCenter: true, pageBreakBefore: true, pageBreakAfter: true,
      content: [{ text: section.title, fontSize: 16, bold: true, align: 'center' }],
      tocInclude: true, tocLabel: section.title, bookmarkLevel: 0 });
    for (const entry of section.entries) {
      if (entry.kind === 'chart') {
        sections.push({ type: 'chart', ...savingsPdfBookmark(entry.title), imageDataProvider: capture(entry) });
      } else if (entry.kind === 'notice') {
        sections.push({ type: 'text', content: entry.message });
      } else {
        const title = SAVINGS_TABLE_TITLES[entry.period];
        if (!entry.view.rows.length) {
          sections.push({ type: 'text', ...savingsPdfBookmark(title), content: 'No results are available for this period.' });
          continue;
        }
        for (const [index, block] of savingsTableBlocks(entry).entries()) {
          const table = outputTable(block, document.unit, document.category);
          const bookmark = index === 0 ? savingsPdfBookmark(block.title, title) : { title: block.title, pageBreakBefore: true };
          sections.push({ type: 'table', ...bookmark,
            headers: table.headers.map(header => ({ content: header.content, colSpan: header.span })),
            subHeaders: table.subHeaders, rows: table.rows });
          if (table.note) sections.push({ type: 'text', content: table.note });
        }
      }
    }
  }
  return { metadata: { title: document.title, subtitle: document.subtitle, dateGenerated: new Date().toISOString() }, sections };
}

export function savingsPowerPoint(document: SavingsDocument, capture: ChartProvider): PptDocument {
  const date = new Date().toISOString();
  const slides: PptSlide[] = [{ type: 'title', title: document.title, subtitle: document.subtitle, date }];
  if (document.modelIssues?.length) {
    slides.push({ type: 'title', title: 'Model Validation Check', layout: 'section' });
    for (const severity of ['moderate', 'minor'] as const) {
      const rows = document.modelIssues.filter(item => item[severity].length).map(item => [item.facility, item.group, item[severity].join('\n')]);
      const title = severity === 'moderate' ? 'Moderate issues' : 'Minor issues';
      if (rows.length) slides.push({ type: 'table', title, headers: ['Facility', 'Group', title], rows });
    }
  }
  for (const section of document.sections) {
    slides.push({ type: 'title', title: section.title, layout: 'section' });
    for (const entry of section.entries) {
      if (entry.kind === 'notice') slides.push({ type: 'table', title: 'Report Note', headers: ['Report note'], rows: [[entry.message]] });
      else {
        const { title } = entry;
        if (entry.kind === 'chart') slides.push(nativeSavingsChart(entry, title)
          ?? { type: 'image', title, imageDataProvider: capture(entry), imageWidth: 1200, imageHeight: 675 });
        else if (!entry.view.rows.length) {
          slides.push({ type: 'table', title, headers: ['Report note'], rows: [['No results are available for this period.']] });
        } else {
          for (const block of savingsTableBlocks(entry)) {
            const table = outputTable(block, document.unit, document.category);
            slides.push({ type: 'table', title: block.title,
              headers: table.headers.map(header => ({ content: header.content, colspan: header.span })),
              subHeaders: table.subHeaders, rows: table.rows, note: table.note });
          }
        }
      }
    }
  }
  return { metadata: { title: document.title, subtitle: document.subtitle, date }, slides };
}
