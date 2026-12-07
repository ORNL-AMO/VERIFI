import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { PerformanceRow } from '../performance-report.view';

export type FacilityMetric = 'savings' | 'contribution';
export interface FacilityExplorerInput {
  readonly rows: readonly PerformanceRow[];
  readonly annualTotals: readonly { readonly year: number; readonly savings: number }[];
  readonly reportYear: number;
  readonly fiscal: boolean;
  readonly metrics: readonly FacilityMetric[];
}
export interface FacilityExplorerRow {
  readonly id: string;
  readonly name: string;
  readonly label: string;
  readonly savings: readonly (number | null)[];
  readonly contribution: readonly (number | null)[];
}
export const FACILITY_METRIC_LABELS: Record<FacilityMetric, string> = { savings: 'Savings', contribution: 'Contribution' };
const finite = (value: number | undefined): number | null => Number.isFinite(value) ? value! : null;
export const facilityPeriod = (year: number, fiscal: boolean) => `${fiscal ? 'FY ' : ''}${year}`;
export function facilityMetricValue(value: number | null, metric: FacilityMetric): string {
  return value === null ? '—' : `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${metric === 'savings' ? '%' : 'pp'}`;
}

/** Use the existing report results without recomputing or normalizing facility percentages. */
export function facilityExplorerData(view: FacilityExplorerInput) {
  const years = [...new Set(view.annualTotals.map(total => total.year))].filter(year => Number.isInteger(year) && year <= view.reportYear).sort((a, b) => a - b);
  const names = new Map<string, number>(), occurrences = new Map<string, number>();
  for (const row of view.rows) names.set(row.name, (names.get(row.name) ?? 0) + 1);
  const rows: FacilityExplorerRow[] = [...view.rows].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map(row => {
    const occurrence = (occurrences.get(row.name) ?? 0) + 1; occurrences.set(row.name, occurrence);
    const annual = new Map(row.annualData.map(value => [value.year, value]));
    return { id: row.id, name: row.name, label: names.get(row.name)! > 1 ? `${row.name} (${occurrence})` : row.name,
      savings: years.map(year => finite(annual.get(year)?.savings)), contribution: years.map(year => finite(annual.get(year)?.contribution)) };
  });
  return { years, rows, reportYear: view.reportYear, fiscal: view.fiscal,
    period: years.length ? `${facilityPeriod(years[0], view.fiscal)}–${facilityPeriod(years[years.length - 1], view.fiscal)}` : '',
    corporateSavings: years.map(year => finite(view.annualTotals.find(total => total.year === year)?.savings)) };
}
export type FacilityExplorerData = ReturnType<typeof facilityExplorerData>;

export function filterFacilityExplorer(data: FacilityExplorerData, search: string) {
  const query = search.trim().toLocaleLowerCase();
  return data.rows.filter(row => row.name.toLocaleLowerCase().includes(query));
}

function heatmapPoint(value: unknown): readonly number[] | undefined {
  return Array.isArray(value) && value.length >= 2 && Number.isInteger(value[0]) && Number.isInteger(value[1]) ? value : undefined;
}

const HEATMAP_LAYOUT = { labelWidth: 136, left: 152, right: 8, top: 64, bottom: 70, rowHeight: 48, minimumCellWidth: 48 };
export function facilityHeatmapMinimumWidth(data: FacilityExplorerData, metric: FacilityMetric,
  measureLabel: (label: string) => number = label => label.length * 7): number {
  const labelWidth = (label: string) => Math.ceil(measureLabel(label)) + 8;
  const yearWidth = data.years.reduce((width, year) => Math.max(width, labelWidth(facilityPeriod(year, data.fiscal))), HEATMAP_LAYOUT.minimumCellWidth);
  const cellWidth = data.rows.reduce((width, row) => row[metric].reduce((largest, value) =>
    Math.max(largest, labelWidth(facilityMetricValue(value, metric))), width), yearWidth);
  return HEATMAP_LAYOUT.left + HEATMAP_LAYOUT.right + data.years.length * cellWidth;
}
export function facilityHeatmapHeight(rowCount: number): number {
  return HEATMAP_LAYOUT.top + HEATMAP_LAYOUT.bottom + rowCount * HEATMAP_LAYOUT.rowHeight;
}

export function facilityHeatmapOption(data: FacilityExplorerData, rows: readonly FacilityExplorerRow[], metric: FacilityMetric,
  selectedId: string | undefined, pageLabel: string): V1EChartsOption {
  const magnitude = data.rows.reduce((largest, row) => row[metric].reduce<number>((max, value) => Math.max(max, Math.abs(value ?? 0)), largest), 0) || 1;
  const entries = rows.flatMap((row, rowIndex) => row[metric].map((value, yearIndex) => ({
    value: [yearIndex, rowIndex, value ?? 0], missing: value === null
  })));
  const selectedIndex = rows.findIndex(row => row.id === selectedId);
  const label = FACILITY_METRIC_LABELS[metric];
  return {
    animation: false, legend: { show: false },
    aria: { enabled: true, label: { description: `${label} by facility and year. ${data.period}. ${pageLabel}. Positive values indicate savings, negative values losses. Missing values are marked with a dash. Accessible values follow.` } },
    title: { text: `${data.period} · ${pageLabel}`, left: 'center', top: 0, textStyle: { color: 'var(--v1-muted)', fontSize: 12, fontWeight: 400 } },
    tooltip: { trigger: 'item', renderMode: 'richText', formatter: params => {
      const point = heatmapPoint((Array.isArray(params) ? params[0] : params).value);
      if (!point || !rows[point[1]] || data.years[point[0]] === undefined) return '';
      return `${rows[point[1]].label}\n${facilityPeriod(data.years[point[0]], data.fiscal)}\n${label}: ${facilityMetricValue(rows[point[1]][metric][point[0]], metric)}`;
    } },
    grid: { top: HEATMAP_LAYOUT.top, left: HEATMAP_LAYOUT.left, right: HEATMAP_LAYOUT.right, bottom: HEATMAP_LAYOUT.bottom },
    xAxis: { type: 'category', position: 'top', data: data.years.map(year => facilityPeriod(year, data.fiscal)), axisTick: { show: false } },
    yAxis: { type: 'category', inverse: true, data: rows.map(row => row.label), axisTick: { show: false },
      axisLabel: { align: 'left', margin: HEATMAP_LAYOUT.left - 4, width: HEATMAP_LAYOUT.labelWidth,
        overflow: 'break', height: 34, lineOverflow: 'truncate', lineHeight: 16, hideOverlap: false } },
    visualMap: [{ type: 'continuous', seriesIndex: 0, dimension: 2, min: -magnitude, max: magnitude, calculable: false, hoverLink: false,
      orient: 'horizontal', left: 'center', bottom: 0, text: ['Savings', 'Loss'],
      formatter: value => facilityMetricValue(Number(value), metric),
      inRange: { color: ['var(--v1-danger)', 'var(--v1-surface)', 'var(--v1-success)'], colorAlpha: [.36, .36] } },
      // Each heatmap series requires a visual map, including the patterned missing cells.
      { type: 'continuous', show: false, seriesIndex: 1, dimension: 2, min: 0, max: 1,
        inRange: { color: ['var(--v1-surface)', 'var(--v1-surface)'] } }],
    series: [
      { type: 'heatmap', name: label, data: entries.filter(entry => !entry.missing),
        itemStyle: { borderWidth: 1, borderColor: 'var(--v1-surface)' },
        emphasis: { itemStyle: { borderWidth: 1, borderColor: 'var(--v1-facility)' } },
        // One frame around the entire row avoids overlapping borders between selected cells.
        markArea: { silent: true, z: 5, label: { show: false },
          itemStyle: { color: 'transparent', borderColor: 'var(--v1-facility)', borderWidth: 1 },
          data: selectedIndex >= 0 ? [[{ y: HEATMAP_LAYOUT.top + selectedIndex * HEATMAP_LAYOUT.rowHeight },
            { y: HEATMAP_LAYOUT.top + (selectedIndex + 1) * HEATMAP_LAYOUT.rowHeight }]] : [] },
        label: { show: true,
        formatter: params => {
          const point = heatmapPoint(params.value);
          if (!point) return '';
          return facilityMetricValue(rows[point[1]][metric][point[0]], metric);
        }, color: 'var(--v1-text)', fontSize: 12, fontWeight: 600 } },
      { type: 'heatmap', name: 'Unavailable', data: entries.filter(entry => entry.missing),
        itemStyle: { borderWidth: 1, borderColor: 'var(--v1-surface)', color: 'var(--v1-surface)',
          decal: { symbol: 'rect', dashArrayX: [1, 3], dashArrayY: [2, 4], color: 'var(--v1-text)' } },
        emphasis: { itemStyle: { borderWidth: 1, borderColor: 'var(--v1-facility)' } },
        label: { show: true, formatter: '—', color: 'var(--v1-text)', fontSize: 12 } }
    ]
  };
}

export function facilityFocusedTrendOption(data: FacilityExplorerData, row: FacilityExplorerRow, metric: FacilityMetric): V1EChartsOption {
  const unit = metric === 'savings' ? '%' : 'pp';
  return {
    animation: false, aria: { enabled: true },
    title: { text: data.period, top: 0, left: 'center', textStyle: { color: 'var(--v1-muted)', fontSize: 12, fontWeight: 400 } },
    tooltip: { trigger: 'axis', valueFormatter: value => facilityMetricValue(typeof value === 'number' && Number.isFinite(value) ? value : null, metric) },
    legend: { type: 'scroll', bottom: 0, textStyle: { width: 180, overflow: 'truncate' } },
    grid: { top: 44, left: 58, right: 24, bottom: 70, containLabel: true },
    xAxis: { type: 'category', data: data.years.map(year => facilityPeriod(year, data.fiscal)), axisLabel: { hideOverlap: true } },
    yAxis: { type: 'value', axisLabel: { formatter: `{value} ${unit}` } },
    series: [{ id: row.id, type: 'line', name: row.label, data: [...row[metric]], connectNulls: false,
      itemStyle: { color: 'var(--v1-facility)' }, lineStyle: { width: 3 },
      markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: 'var(--v1-muted)', type: 'dotted' }, data: [{ yAxis: 0 }] } },
    ...(metric === 'savings' ? [{ id: 'corporate', type: 'line' as const, name: 'Corporate savings (all facilities)', data: [...data.corporateSavings], connectNulls: false,
      itemStyle: { color: 'var(--v1-text)' }, lineStyle: { color: 'var(--v1-text)', type: 'dashed' as const, width: 3 } }] : [])]
  };
}
