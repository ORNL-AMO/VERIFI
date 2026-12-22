import { ReportDocument } from '@shared/report-output/report-document.model';
import { ReportSection, ChartSection, TableSection } from '@shared/report-output/report-section.model';
import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { performanceDocumentSections } from '../performance-document.view';
import { performanceChartLayout, performanceChartOption } from '../performance-report.view';
import { facilityPerformanceTables, performanceMetricTables, PerformanceMetricTable } from '../performance-metric-tables';
import { PerformanceOverviewView, PerformanceContributionStep, performanceOverviewChartOption } from '../overview/performance-overview.view';
import { rankedContributionOption } from '../ranked-contribution-chart/ranked-contribution-chart.view';
import { facilityExplorerData, facilityHeatmapData, facilityHeatmapHeight, facilityHeatmapOption } from '../facility-explorer/facility-explorer.view';
import { groupChartData, groupWaterfall, groupWaterfallOption } from '../group-charts/group-charts.view';

export interface PerformanceExportSnapshot {
  readonly identity: string;
  readonly name: string;
  readonly scopeName: string;
  readonly description: string;
  readonly reportYear: number;
  readonly count: number;
  readonly overview?: PerformanceOverviewView;
  readonly sections: ReturnType<typeof performanceDocumentSections>;
  readonly heatmap: boolean;
}
export interface PerformancePdfChart extends ChartSection {
  readonly option: V1EChartsOption;
  readonly height: number;
}
export interface PerformancePdfDocument extends ReportDocument { sections: (ReportSection | PerformancePdfChart)[]; }
// Leave room for the section heading on landscape A4 rather than orphaning it on a page.
const WIDTH = 1200, PANEL_ROWS = 10, PANEL_YEARS = 10;
const pdfText = (value: string) => value.replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u00a0/g, ' ');
const chunks = <T>(rows: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, (index + 1) * size));
const titlePart = (title: string, index: number, total: number) => title + (total > 1 ? ` (${index + 1}/${total})` : '');

/** Compose all included content from detached values, independent of local preview filters or mounting. */
export function performancePdfDocument(snapshot: PerformanceExportSnapshot): PerformancePdfDocument {
  const sections: PerformancePdfDocument['sections'] = [];
  const outlineTitles = new Set<string>();
  const heading = (title: string) => {
    outlineTitles.clear();
    sections.push({ type: 'styledText', pageBreakBefore: true, pageBreakAfter: true, verticalCenter: true,
      content: [{ text: pdfText(title), fontSize: 22, bold: true, align: 'center' }],
      tocInclude: true, tocLabel: pdfText(title), bookmarkLevel: 0 });
  };
  const note = (content: string, title?: string) => sections.push({ type: 'text', title: title && pdfText(title), content: pdfText(content) });
  const chart = (title: string, option: V1EChartsOption, height = 600, outlineTitle = title) => {
    const label = pdfText(outlineTitle), include = !outlineTitles.has(label);
    outlineTitles.add(label);
    sections.push({ type: 'chart', title: pdfText(title), pageBreakBefore: true, tocInclude: include,
      tocLabel: include ? label : undefined, bookmarkLevel: 1, option, height } as PerformancePdfChart);
  };
  const ranked = (title: string, rows: readonly PerformanceContributionStep[], period: string, labels?: Parameters<typeof rankedContributionOption>[6]) => {
    if (!snapshot.count) { note('The performer count is set to 0. Select a higher count in Setup to show rankings.', title); return; }
    if (!rows.length) { note('No valid report-year values are available.', title); return; }
    const ordered = [...rows].sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    const size = Math.min(PANEL_ROWS, snapshot.count), pages = chunks(ordered, size);
    pages.forEach((page, index) => chart(titlePart(title, index, pages.length),
      rankedContributionOption(page, ordered, period, 'All included data', index * size, WIDTH, labels), Math.max(360, page.length * 50 + 105), title));
  };
  const waterfall = (title: string, steps: readonly PerformanceContributionStep[], option: (page: readonly PerformanceContributionStep[]) => V1EChartsOption) => {
    const pages = chunks(steps, PANEL_ROWS), axes = option(steps).xAxis;
    const axis = Array.isArray(axes) ? axes[0] : axes;
    const bounds = steps.flatMap(step => [step.start, step.end]), minimum = Math.min(0, ...bounds), maximum = Math.max(0, ...bounds);
    const padding = Math.max(1, maximum - minimum) * .05;
    const fullAxis = { ...axis, min: axis?.min ?? minimum - padding, max: axis?.max ?? maximum + padding };
    pages.forEach((page, index) => chart(titlePart(title, index, pages.length), { ...option(page), xAxis: fullAxis }, Math.max(360, page.length * 50 + 105), title));
  };
  const tables = (scope: string, list: readonly PerformanceMetricTable[]) => {
    for (const [index, table] of list.entries()) {
      const output: TableSection = { type: 'table', title: `${scope} ${table.title}`, pageBreakBefore: true, tocInclude: index === 0,
        repeatLeadingColumns: scope === 'Group' ? 2 : 1,
        tocLabel: index === 0 ? `${scope} Performance Details` : undefined, bookmarkLevel: 1,
        headers: [scope === 'Facility' ? 'Facility' : 'Name', ...(scope === 'Group' ? ['Utility'] : []), ...table.columns.map(column => `${column.group} - ${column.label}`)],
        rows: [...table.rows.map(row => [row.name, ...(scope === 'Group' ? [row.utility ?? ''] : []), ...row.cells.map(cell => cell.label)]),
          ['Totals', ...(scope === 'Group' ? [''] : []), ...table.totals]] };
      output.headers = output.headers.map(header => typeof header === 'string' ? pdfText(header) : header);
      output.rows = output.rows.map(row => row.map(pdfText)); sections.push(output);
    }
  };
  if (snapshot.overview) {
    const overview = snapshot.overview;
    heading('Performance Summary');
    sections.push({ type: 'table', title: pdfText(overview.period), headers: overview.metrics.map(metric => metric.label),
      rows: [overview.metrics.map(metric => pdfText(`${metric.value} ${metric.unit}`))] });
    if (overview.waterfallMessage) note(overview.waterfallMessage, 'Savings Breakdown by Facility');
    else {
      waterfall('Savings Breakdown by Facility', overview.steps, steps => performanceOverviewChartOption({ ...overview, steps }, WIDTH));
      ranked('Ranked Facility Contributions', overview.steps.filter(row => !row.total), overview.period);
    }
  }
  for (const section of snapshot.sections) {
    heading(section.title);
    const scope = section.id[0].toUpperCase() + section.id.slice(1);
    const details = () => {
      if (!section.showTable) return;
      const list = section.id === 'facility' ? facilityPerformanceTables(section.columns, section.tableRows, section.totals)
        : performanceMetricTables(section.columns, section.tableRows, section.totals, section.id !== 'utility');
      tables(scope, list);
      if (!list.length) note('Choose table columns in Setup to display performance details.');
    };
    if (section.id === 'utility') details();
    for (const [index, ranking] of section.rankings.entries()) sections.push({ type: 'table', title: pdfText(ranking.title),
      tocInclude: index === 0, bookmarkLevel: 1,
      tocLabel: index === 0 ? `${scope} Top / Low Performers` : undefined,
      headers: ['Rank', 'Top performer', 'Value', 'Low performer', 'Value'],
      rows: ranking.rows.map(row => [String(row.rank), row.high ?? '-', row.highValue, row.low ?? '-', row.lowValue].map(pdfText)) });
    const trends = () => {
      for (const trend of section.charts) {
        const corporate = trend.series.filter(series => series.corporate), selected = trend.series.filter(series => series.selected && !series.corporate);
        const panels = chunks(selected, 8);
        if (!panels.length && corporate.length) panels.push([]);
        if (!panels.length) note('No series are highlighted. Select a higher performer count in Setup to show series.', trend.title);
        panels.forEach((series, index) => {
          const view = { ...trend, series: [...series, ...corporate] };
          chart(titlePart(trend.title, index, panels.length), performanceChartOption(view, WIDTH), performanceChartLayout(view, WIDTH).height, trend.title);
        });
      }
    };
    if (section.id !== 'group') trends();
    if (section.id === 'facility') details();
    if (snapshot.heatmap && section.facilityExplorer) {
      const data = facilityHeatmapData(facilityExplorerData(section.facilityExplorer));
      if (!data.rows.length || !data.years.length) note('No facility performance data is available.');
      else {
        for (const metric of section.facilityExplorer.heatmapMetrics ?? section.facilityExplorer.metrics) {
          const rowPages = chunks(data.rows, PANEL_ROWS - 1), yearPages = chunks(data.years, PANEL_YEARS);
          const title = `${metric === 'savings' ? 'Savings' : 'Contribution'} by facility and year (${metric === 'savings' ? '%' : 'pp'})`;
          rowPages.forEach((rows, rowPage) => yearPages.forEach((years, yearPage) => {
            const offset = yearPage * PANEL_YEARS;
            const visible = rows.map(row => ({ ...row, savings: row.savings.slice(offset, offset + years.length), contribution: row.contribution.slice(offset, offset + years.length) }));
            const totals = { ...data.totals, savings: data.totals.savings.slice(offset, offset + years.length),
              contribution: data.totals.contribution.slice(offset, offset + years.length) };
            chart(titlePart(title,
              rowPage * yearPages.length + yearPage, rowPages.length * yearPages.length),
              facilityHeatmapOption({ ...data, years, totals }, visible, metric, undefined, `${rows.length} of ${data.rows.length} facilities`, years.includes(data.reportYear)), facilityHeatmapHeight(rows.length), title);
          }));
        }
      }
    }
    if (section.groupCharts) for (const metric of section.groupCharts.metrics) {
      const data = groupChartData(section.groupCharts, metric), label = metric === 'savings' ? 'Savings' : 'Contribution';
      const rows = [...data.rows].sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
      if (section.groupCharts.graphs?.includes('breakdown')) {
        if (data.message) note(data.message, `${label} Breakdown by Group`);
        else waterfall(`${label} Breakdown by Group - ${data.period}`, groupWaterfall(rows, rows, data.total),
          steps => groupWaterfallOption(steps, data.period, data.waterfallUnit, WIDTH));
      }
      if (section.groupCharts.graphs?.includes('ranked')) {
        if (data.incomplete) note('Some groups have unavailable values. Rankings include only valid report-year values.');
        ranked(`Ranked Group ${label} - ${data.period}`, rows.map(row => ({ id: row.id, label: row.label, value: row.value,
          members: [row.label], start: 0, end: row.value, total: false })), data.period,
          { description: `Ranked group ${label.toLowerCase()}`, axis: `${label} (${data.rankUnit})`, impact: label, unit: data.rankUnit, series: 'Group performance' });
      }
    }
    if (section.id === 'group') { details(); trends(); }
  }
  return { metadata: { title: pdfText(snapshot.name), subtitle: pdfText(snapshot.scopeName),
    dateGenerated: new Date().toISOString(), moduleColor: [55, 87, 108] }, sections };
}
