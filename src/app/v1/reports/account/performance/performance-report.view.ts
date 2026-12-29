import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { PerformanceReportAnnualData } from '@domain/calculations/performance-report-calculations/performanceReport';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { PerformanceReportSetup } from '@data/models/overview-report';
import { IdbFacility } from '@data/models/idbModels/facility';
import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { AnalysisResultNumberPipe } from '@app/v1/shared/analysis-results/number/analysis-result-number.pipe';

export type PerformanceMetric = Exclude<keyof PerformanceReportAnnualData, 'year'>;
export interface PerformanceRow {
  readonly id: string; readonly name: string; readonly color?: string;
  readonly facilityName?: string; readonly utility?: string;
  readonly annualData: readonly PerformanceReportAnnualData[];
}
export interface PerformanceSection {
  readonly id: 'utility' | 'facility' | 'group'; readonly title: string; readonly rows: readonly PerformanceRow[];
}
export interface PerformanceColumn { readonly id: string; readonly label: string; readonly group: string; readonly year: number; readonly metric: PerformanceMetric; }
export interface PerformanceCell { readonly value?: number; readonly label: string; readonly tone?: 'positive' | 'negative'; readonly strength?: number; readonly fill?: number; }
export interface PerformanceTableRow { readonly id: string; readonly name: string; readonly utility?: string; readonly cells: readonly PerformanceCell[]; }
export interface PerformanceRanking { readonly metric: PerformanceMetric; readonly title: string; readonly rows: readonly { readonly rank: number; readonly high?: string; readonly highValue: string; readonly highNumber?: number; readonly low?: string; readonly lowValue: string; readonly lowNumber?: number }[]; }

const LABELS: Record<PerformanceMetric, string> = { actual: 'Actual', adjusted: ADJUSTED_BASELINE_USE_LABEL, savings: 'Savings', contribution: 'Contribution',
  changeInSavings: 'Change in Savings', changeInContribution: 'Change in Contribution', changeInAdjustedBaseline: 'Change in Performance (Annual Savings)' };
export function performanceMetricLabel(metric: PerformanceMetric): string { return LABELS[metric]; }
const number = new AnalysisResultNumberPipe();
export function performanceValue(value: number | undefined, metric: PerformanceMetric): string {
  if (!Number.isFinite(value)) return '—';
  return metric === 'actual' || metric === 'adjusted' ? number.transform(value)
    : `${value!.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} %`;
}

export function performanceSections(result: PerformanceReportResult, setup: PerformanceReportSetup, facilities: readonly IdbFacility[],
  groupNames: Readonly<Record<string, string>>): readonly PerformanceSection[] {
  const owner = (facility: IdbFacility) => facilities.find(item => item.guid === facility.guid) ?? facility;
  const sections: PerformanceSection[] = [];
  if (setup.includeFacilityPerformanceDetails) sections.push({ id: 'facility', title: 'Facility Performance', rows: result.annualFacilityData.map(item => ({
    id: item.facility.guid, name: owner(item.facility).name, color: owner(item.facility).color, annualData: item.annualData })) });
  if (setup.includeUtilityPerformanceDetails) sections.push({ id: 'utility', title: 'Utility Performance', rows: result.annualUtilityData.map(item => ({
    id: item.utilityClassification, name: item.utilityClassification, annualData: item.annualData })) });
  if (setup.includeGroupPerformanceDetails) sections.push({ id: 'group', title: 'Group Performance', rows: result.annualGroupData.map(item => ({
    id: `${item.facility.guid}:${item.group.idbGroupId}`, name: `${owner(item.facility).name} (${groupNames[item.group.idbGroupId] ?? 'Unavailable group'})`,
    facilityName: owner(item.facility).name, utility: groupNames[item.group.idbGroupId] ?? 'Unavailable group',
    color: owner(item.facility).color, annualData: item.annualData })) });
  return sections;
}

export function performanceColumns(years: readonly number[], setup: PerformanceReportSetup, unit: string, fiscal: boolean): readonly PerformanceColumn[] {
  const metrics: PerformanceMetric[] = [];
  if (setup.includeActual) metrics.push('actual');
  if (setup.includeAdjusted) metrics.push('adjusted');
  if (setup.includeSavings) metrics.push('savings');
  if (setup.includeContribution) metrics.push('contribution');
  const period = (year: number) => `${fiscal ? 'FY ' : ''}${year}`;
  const column = (year: number, metric: PerformanceMetric): PerformanceColumn => ({ id: `${year}:${metric}`, year, metric,
    label: `${LABELS[metric]}${metric === 'actual' || metric === 'adjusted' ? ` (${unit})` : ''}`, group: period(year) });
  const columns = setup.groupPerformanceByYear ? years.flatMap(year => metrics.map(metric => column(year, metric)))
    : metrics.flatMap(metric => years.map(year => ({ ...column(year, metric), label: period(year), group: `${LABELS[metric]}${metric === 'actual' || metric === 'adjusted' ? ` (${unit})` : ''}` })));
  if (years.length) for (const metric of ['changeInSavings', 'changeInContribution'] as const) columns.push({ ...column(years[years.length - 1], metric), group: 'Annual change' });
  return columns;
}

export function performanceTableRows(section: PerformanceSection, columns: readonly PerformanceColumn[], result: PerformanceReportResult, goal: number): readonly PerformanceTableRow[] {
  return section.rows.map(row => ({ id: row.id, name: row.facilityName ?? row.name, utility: row.utility, cells: columns.map(column => {
    const value = row.annualData.find(item => item.year === column.year)?.[column.metric];
    const total = result.facilityTotals.find(item => item.year === column.year);
    let scale: number | undefined;
    if (column.metric === 'savings') scale = goal;
    else if (column.metric === 'contribution') scale = value! < 0 ? total?.minContribution : total?.maxContribution;
    else if (column.metric === 'changeInSavings') scale = value! < 0 ? total?.minChangeInSavings : total?.maxChangeInSavings;
    else if (column.metric === 'changeInContribution') scale = value! < 0 ? total?.minChangeInContribution : total?.maxChangeInContribution;
    const usage = column.metric === 'actual' || column.metric === 'adjusted';
    return { value, label: performanceValue(value, column.metric),
      ...(Number.isFinite(value) && !usage && value !== 0 ? { tone: value! > 0 ? 'positive' as const : 'negative' as const,
        strength: scale && Number.isFinite(scale) ? Math.min(1, Math.abs(value! / scale)) : 0 } : {}),
      ...(usage && Number.isFinite(value) && total?.[column.metric] ? { fill: Math.min(100, Math.max(0, Math.abs(value!) / total[column.metric] * 100)) } : {}) };
  }) }));
}

export function performanceTotals(columns: readonly PerformanceColumn[], result: PerformanceReportResult): readonly string[] {
  return columns.map(column => performanceValue(result.facilityTotals.find(item => item.year === column.year)?.[column.metric], column.metric));
}

export function sortPerformanceRows(rows: readonly PerformanceTableRow[], field: string, descending: boolean): readonly PerformanceTableRow[] {
  return [...rows].sort((a, b) => {
    const index = Number(field);
    const av = field === 'name' ? a.name : field === 'utility' ? a.utility ?? '' : a.cells[index]?.value;
    const bv = field === 'name' ? b.name : field === 'utility' ? b.utility ?? '' : b.cells[index]?.value;
    const validA = typeof av === 'string' || Number.isFinite(av), validB = typeof bv === 'string' || Number.isFinite(bv);
    if (!validA || !validB) return Number(validB) - Number(validA);
    const order = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv);
    return descending ? -order : order;
  });
}

function rankedRows(rows: readonly PerformanceRow[], metric: PerformanceMetric, year: number): PerformanceRow[] {
  // Stable sorting retains the legacy input order for equal values.
  return [...rows].sort((a, b) => {
    const av = a.annualData.find(item => item.year === year)?.[metric], bv = b.annualData.find(item => item.year === year)?.[metric];
    if (!Number.isFinite(av) || !Number.isFinite(bv)) return Number(Number.isFinite(bv)) - Number(Number.isFinite(av));
    return bv! - av!;
  });
}

export function performanceRankings(section: PerformanceSection, setup: PerformanceReportSetup, year: number): readonly PerformanceRanking[] {
  if (section.id === 'utility' || !setup.includeTopPerformersTable) return [];
  const metrics: PerformanceMetric[] = [];
  if (setup.includeSavings) metrics.push('savings');
  if (setup.includeContribution) metrics.push('contribution');
  // Compatibility: the legacy Annual Savings ranking uses adjusted-baseline change.
  metrics.push('changeInAdjustedBaseline', 'changeInContribution');
  return metrics.map(metric => {
    const ordered = rankedRows(section.rows, metric, year);
    const target = section.id === 'facility' ? 'Facilities' : 'Groups';
    const description = metric === 'savings' ? `Performing ${target} (Savings)` : metric === 'contribution' ? `Contributing ${target}` : LABELS[metric];
    return { metric, title: `Top ${setup.numberOfTopPerformers} / Low ${setup.numberOfTopPerformers} ${description}`, rows: Array.from({ length: setup.numberOfTopPerformers }, (_, index) => {
      const high = ordered[index], low = ordered[ordered.length - 1 - index];
      return { rank: index + 1, high: high?.name, low: low?.name,
        highNumber: high?.annualData.find(item => item.year === year)?.[metric], lowNumber: low?.annualData.find(item => item.year === year)?.[metric],
        highValue: performanceValue(high?.annualData.find(item => item.year === year)?.[metric], metric),
        lowValue: performanceValue(low?.annualData.find(item => item.year === year)?.[metric], metric) };
    }) };
  });
}

export interface PerformanceChartView { readonly title: string; readonly years: readonly number[]; readonly series: readonly { readonly id: string; readonly name: string; readonly values: readonly (number | null)[]; readonly selected: boolean; readonly corporate?: boolean; readonly color?: string }[]; }
export function performanceChart(section: PerformanceSection, result: PerformanceReportResult, setup: PerformanceReportSetup, metric: 'savings' | 'contribution'): PerformanceChartView {
  const highlighted = new Set<string>(), ordered = rankedRows(section.rows, metric, result.reportYear);
  for (let index = 0; index < setup.numberOfTopPerformers; index++) {
    if (ordered[index]) highlighted.add(ordered[index].id);
    if (ordered[ordered.length - 1 - index]) highlighted.add(ordered[ordered.length - 1 - index].id);
  }
  const years = result.facilityTotals.map(item => item.year);
  const names = new Map<string, number>();
  const series: PerformanceChartView['series'][number][] = section.rows.map(row => {
    const count = (names.get(row.name) ?? 0) + 1; names.set(row.name, count);
    return { id: row.id, name: count === 1 ? row.name : `${row.name} (${count})`, color: row.color,
      values: years.map(year => { const value = row.annualData.find(item => item.year === year)?.[metric]; return Number.isFinite(value) ? value! : null; }),
      selected: section.id === 'utility' || highlighted.has(row.id) };
  });
  if (metric === 'savings') series.push({ id: 'corporate', name: 'Corporate', values: result.facilityTotals.map(item => Number.isFinite(item.savings) ? item.savings : null), selected: true, corporate: true });
  return { title: `${LABELS[metric]} By ${section.id === 'utility' ? 'Utility' : section.id === 'facility' ? 'Facility' : 'Group'}`, years, series };
}
export function performanceChartLayout(view: PerformanceChartView, width = 900,
  measureLabel: (label: string) => number = label => label.length * 7.5) {
  const availableWidth = Math.max(120, Math.floor(width) - 32);
  const gap = 24;
  const items: { left: number; top: number; width: number; labelWidth: number }[] = [];
  let row: { width: number; labelWidth: number; height: number }[] = [];
  let rowWidth = 0;
  let top = 360;
  const finishRow = () => {
    if (!row.length) return;
    let left = 16 + (availableWidth - rowWidth) / 2;
    for (const item of row) {
      items.push({ left, top, width: item.width, labelWidth: item.labelWidth });
      left += item.width + gap;
    }
    top += Math.max(...row.map(item => item.height)) + 12;
    row = [];
    rowWidth = 0;
  };
  for (const series of view.series) {
    const naturalWidth = Math.ceil(measureLabel(series.name)) + 2;
    const labelWidth = Math.max(1, Math.min(availableWidth - 32, naturalWidth));
    const itemWidth = labelWidth + 32;
    if (row.length && rowWidth + gap + itemWidth > availableWidth) finishRow();
    const lines = Math.max(1, Math.ceil(naturalWidth / labelWidth)) + (naturalWidth > labelWidth ? 1 : 0);
    row.push({ width: itemWidth, labelWidth, height: lines * 18 });
    rowWidth += (row.length > 1 ? gap : 0) + itemWidth;
  }
  finishRow();
  const legendHeight = items.length ? top - 360 + 8 : 0;
  return { items, legendHeight, height: 360 + legendHeight };
}

export function performanceZeroAxisLine() {
  return { show: true, onZero: true, onZeroAxisIndex: 0,
    lineStyle: { width: 2, color: 'var(--v1-chart-annotation)', type: 'solid' as const } };
}

export function performanceChartOption(view: PerformanceChartView, width = 900, measureLabel?: (label: string) => number): V1EChartsOption {
  const layout = performanceChartLayout(view, width, measureLabel);
  return { animation: false, aria: { enabled: true }, tooltip: { trigger: 'axis', valueFormatter: value => typeof value === 'number' ? `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} %` : '—' },
    // Pack measured entries into comfortably spaced rows, retaining native legend interaction and PNG output.
    legend: view.series.map((item, index) => ({ id: `performance-legend-${item.id}`, type: 'plain' as const, orient: 'horizontal' as const, align: 'left' as const,
      left: layout.items[index].left, top: layout.items[index].top,
      width: layout.items[index].width, padding: 0, itemWidth: 20, itemHeight: 12, itemGap: 0, data: [item.name],
      textStyle: { width: layout.items[index].labelWidth, overflow: 'break', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 12, lineHeight: 18 },
      selected: { [item.name]: item.selected } })),
    grid: { left: 60, right: 20, top: 20, bottom: layout.legendHeight + 45, containLabel: true }, dataZoom: [{ type: 'inside', filterMode: 'none' }],
    xAxis: { type: 'category', data: view.years.map(String), axisLine: performanceZeroAxisLine(), axisLabel: { hideOverlap: true } }, yAxis: { type: 'value', axisLabel: { formatter: '{value} %' } },
    series: view.series.map(item => ({ id: item.id, name: item.name, type: 'line' as const, data: [...item.values], connectNulls: false,
      ...(item.corporate ? { itemStyle: { color: 'var(--v1-text)' } } : item.color ? { itemStyle: { color: item.color } } : {}),
      lineStyle: { ...(item.corporate ? { color: 'var(--v1-text)' } : {}), width: item.corporate ? 5 : 2, type: item.corporate ? 'dotted' as const : 'solid' as const } })) };
}
