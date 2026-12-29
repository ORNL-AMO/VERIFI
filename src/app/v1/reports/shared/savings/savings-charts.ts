import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { AnnualAnalysisSummary, MonthlyAnalysisSummaryData } from '@data/models/analysis';
import { monthlySavingsChartView, monthlyUseChartRows } from '@app/v1/shared/analysis-results/chart/analysis-result-chart.view';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { finiteAnalysisResultValue } from '@app/v1/shared/analysis-results/columns/analysis-result-columns';
import { ChartSlide, getPptAxisSpec } from '@shared/report-output/ppt-slide';
import type { CustomSeriesOption } from 'echarts';

interface SavingsSeries {
  readonly name: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
  readonly selected?: boolean;
  readonly total?: boolean;
}

interface TargetBand extends SavingsSeries {
  readonly lower: readonly (number | null)[];
  readonly upper: readonly (number | null)[];
}

export interface SavingsChart {
  readonly kind: 'chart';
  readonly id: string;
  readonly title: string;
  readonly unit: string;
  readonly labels: readonly string[];
  readonly type: 'line' | 'bar';
  readonly series: readonly SavingsSeries[];
  readonly bands?: readonly TargetBand[];
  readonly grouping?: 'grouped' | 'stacked' | 'total-overlay';
  /** Fit the value axis to the data rather than forcing zero into its range. */
  readonly scaleYAxis?: boolean;
  /** Shade the positive adjusted-minus-actual gap between these line series. */
  readonly savingsArea?: { readonly actualSeries: number; readonly adjustedSeries: number };
}

export function annualSavingsCharts(rows: readonly AnnualAnalysisSummary[], unit: string): SavingsChart[] {
  const labels = rows.map(row => String(row.year));
  return [
    { kind: 'chart', id: 'annual-use', title: 'Annual actual and adjusted baseline use', type: 'bar', grouping: 'grouped', unit, labels,
      series: [
        { name: 'Actual use', color: 'var(--v1-muted)', values: rows.map(row => finiteAnalysisResultValue(row.energyUse)) },
        { name: ADJUSTED_BASELINE_USE_LABEL, color: 'var(--v1-chart-series-4)', values: rows.map(row => finiteAnalysisResultValue(row.adjusted)) }
      ] },
    { kind: 'chart', id: 'annual-improvement', title: 'Annual percent improvement', type: 'line', unit: '%', labels,
      series: [
        { name: 'Annual improvement', color: 'var(--v1-chart-series-4)', values: rows.map(row => finiteAnalysisResultValue(row.annualSavingsPercentImprovement)) },
        { name: 'Total improvement', color: 'var(--v1-chart-series-3)', values: rows.map(row => finiteAnalysisResultValue(row.totalSavingsPercentImprovement)) }
      ] }
  ];
}

const TARGETS = [
  { percent: 5, consumption: 'fivePercentTarget', savings: 'fivePercentSavings' },
  { percent: 10, consumption: 'tenPercentTarget', savings: 'tenPercentSavings' },
  { percent: 15, consumption: 'fifteenPercentTarget', savings: 'fifteenPercentSavings' },
  { percent: 20, consumption: 'twentyPercentTarget', savings: 'twentyPercentSavings' },
  { percent: 25, consumption: 'twentyFivePercentTarget', savings: 'twentyFivePercentSavings' }
] as const;

function targetBandOpacityPercent(index: number): number {
  return 13 + 10 * index;
}

export function monthlySavingsCharts(rows: readonly MonthlyAnalysisSummaryData[], category: 'energy' | 'water',
  unit: string, banking: boolean): SavingsChart[] {
  const subject = category === 'water' ? 'Water Consumption' : 'Energy Use';
  const use = monthlyUseChartRows(rows);
  const improvements = monthlySavingsChartView(rows, banking && rows.some(row => row.isBanked));
  const labels = use.map(row => row.periodLabel);
  return [
    { kind: 'chart', id: 'monthly-use', title: 'Monthly actual and adjusted baseline use', type: 'line', labels, unit, series: [
      { name: 'Actual ' + subject, color: 'var(--v1-muted)', values: use.map(row => row.values['actual']) },
      { name: ADJUSTED_BASELINE_USE_LABEL, color: 'var(--v1-chart-series-4)', values: rows.map(row => finiteAnalysisResultValue(row.adjusted)) }
    ] },
    { kind: 'chart', id: 'monthly-improvement', title: 'Monthly percent savings', type: 'bar', labels, unit: '%',
      series: improvements.metrics.map(metric => ({ name: metric.label, color: metric.color,
        values: improvements.rows.map(row => row.values[metric.id]) })) }
  ];
}

export function rollingSavingsChart(rows: readonly MonthlyAnalysisSummaryData[], kind: 'rollingConsumption' | 'rollingSavings',
  category: 'energy' | 'water', unit: string): SavingsChart | undefined {
  const months = rows.slice(12);
  if (!months.length) return undefined;
  const consumption = kind === 'rollingConsumption';
  const subject = category === 'water' ? 'water' : 'energy';
  const title = 'Trailing 12-month ' + subject + (consumption ? ' consumption' : ' savings');
  const values = (field: keyof MonthlyAnalysisSummaryData) => months.map(row => finiteAnalysisResultValue(row[field]));
  const actual = values(consumption ? 'rollingActual' : 'rollingSavings');
  const targets = (consumption ? [...TARGETS].reverse() : TARGETS).map(target => ({
    name: target.percent + '% Target', values: values(consumption ? target.consumption : target.savings)
  }));
  const zero = months.map(() => 0);
  const upper = rows.reduce((max, row) => Math.max(max, finiteAnalysisResultValue(row.thirtyPercentSavings) ?? 0,
    (finiteAnalysisResultValue(row.rollingSavings) ?? 0) * 1.3), 0);
  const bands = targets.map((target, index) => ({
    ...target,
    color: consumption ? 'var(--v1-chart-series-2)' : 'var(--v1-chart-series-3)',
    lower: consumption ? targets[index - 1]?.values ?? zero : target.values,
    upper: consumption ? target.values : targets[index + 1]?.values ?? months.map(() => upper)
  }));
  return { kind: 'chart', id: kind, title, unit, type: 'line',
    labels: monthlyUseChartRows(months).map(row => row.periodLabel),
    series: [{ name: title, color: 'var(--v1-chart-series-1)', values: actual }], bands };
}

const costNumber = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const costLabel = (value: unknown): string => typeof value === 'number' && Number.isFinite(value) ? costNumber.format(value) : '\u2014';

function savingsAreaSeries(chart: SavingsChart, lineOffset: number): CustomSeriesOption | undefined {
  const area = chart.savingsArea;
  if (!area || chart.type !== 'line') return undefined;
  const actual = chart.series[area.actualSeries], adjusted = chart.series[area.adjustedSeries];
  if (!actual || !adjusted) return undefined;
  const data: number[][] = [];
  for (let index = 0; index < chart.labels.length - 1; index++) {
    const a0 = actual.values[index], a1 = actual.values[index + 1];
    const b0 = adjusted.values[index], b1 = adjusted.values[index + 1];
    if (![a0, a1, b0, b1].every(value => typeof value === 'number' && Number.isFinite(value))) continue;
    const d0 = b0 - a0, d1 = b1 - a1;
    if (![d0, d1].every(Number.isFinite) || d0 <= 0 && d1 <= 0) continue;
    const crossing = d0 / (d0 - d1);
    const start = d0 < 0 ? crossing : 0, end = d1 < 0 ? crossing : 1;
    const actualStart = start === 0 ? a0 : a0 + (a1 - a0) * start;
    const actualEnd = end === 1 ? a1 : a0 + (a1 - a0) * end;
    data.push([index, index + 1, start, end, actualStart, start > 0 ? actualStart : b0,
      actualEnd, end < 1 ? actualEnd : b1]);
  }
  return { type: 'custom', coordinateSystem: 'cartesian2d', id: 'positive-savings-area', z: 1, silent: true, clip: true,
    dimensions: ['left', 'right', 'start', 'end', 'actualStart', 'adjustedStart', 'actualEnd', 'adjustedEnd'],
    // The original lines own the value-axis extent, including when a legend item is hidden.
    encode: { x: [0, 1], y: -1, tooltip: [] }, data,
    tooltip: { show: false, trigger: 'none' }, itemStyle: { color: 'var(--v1-success)' },
    renderItem: (_params, api) => {
      const visible = api.currentSeriesIndices();
      if (!visible.includes(lineOffset + area.actualSeries) || !visible.includes(lineOffset + area.adjustedSeries)) return;
      const left = api.coord([api.value(0), api.value(4)]), right = api.coord([api.value(1), api.value(6)]);
      const width = right[0] - left[0];
      const startX = left[0] + width * Number(api.value(2)), endX = left[0] + width * Number(api.value(3));
      return { type: 'polygon', shape: { points: [
        [startX, left[1]], [endX, right[1]],
        [endX, api.coord([api.value(1), api.value(7)])[1]], [startX, api.coord([api.value(0), api.value(5)])[1]]
      ] }, style: { fill: api.visual('color') as string, opacity: .18 } };
    } };
}

export function savingsChartOption(chart: SavingsChart): V1EChartsOption {
  const series: NonNullable<V1EChartsOption['series']> = [];
  const hasBands = !!chart.bands?.length;
  const overlayTotal = chart.type === 'bar' && chart.grouping === 'total-overlay';
  const groupCount = chart.series.filter(series => !series.total).length;
  if (chart.bands?.length) {
    // Stack the distance between the original target boundaries over an invisible offset.
    series.push({ type: 'line', name: 'Target offset', stack: 'targets', stackStrategy: 'all',
      data: [...chart.bands[0].lower], symbol: 'none', lineStyle: { opacity: 0 }, tooltip: { show: false }, silent: true });
    chart.bands.forEach((band, index) => series.push({
      type: 'line', stack: 'targets', stackStrategy: 'all', symbol: 'none', z: 1,
      data: band.upper.map((value, month) => value == null || band.lower[month] == null ? null : value - band.lower[month]),
      lineStyle: { width: 0 }, itemStyle: { color: band.color },
      areaStyle: { color: band.color, opacity: targetBandOpacityPercent(index) / 100 },
      tooltip: { show: false }, silent: true
    }));
    const lastMonth = chart.labels.length - 1;
    const targetLabels = chart.bands.flatMap(band => {
      const lower = band.lower[lastMonth], upper = band.upper[lastMonth];
      return lower == null || upper == null ? [] : [{ name: band.name, value: [lastMonth, (lower + upper) / 2] }];
    });
    series.push({
      type: 'scatter', data: targetLabels, symbolSize: 1, clip: false, silent: true, z: 4,
      itemStyle: { color: 'transparent', opacity: 1 }, tooltip: { show: false },
      label: { show: true, formatter: '{b}', position: 'right', distance: 8, color: 'var(--v1-text)', fontSize: 11 },
      labelLayout: { moveOverlap: 'shiftY' }
    });
  }
  const lineOffset = series.length;
  for (const row of chart.series) {
    const common = { name: row.name, data: [...row.values], itemStyle: { color: row.color }, z: 3 };
    if (overlayTotal) {
      series.push(row.total ? { ...common, type: 'bar', xAxisIndex: 1, z: 1, barWidth: '60%',
        itemStyle: { color: row.color, opacity: .18, borderColor: row.color, borderWidth: 1 },
        label: { show: true, position: 'outside', formatter: chart.unit === '$' ? params => '$' + costLabel(params.value) : chart.unit + '{c}', color: 'var(--v1-text)', opacity: 1 } }
        : { ...common, type: 'bar', xAxisIndex: 0, barWidth: (52 / (Math.max(1, groupCount) * 1.08)) + '%', barGap: '8%' });
      continue;
    }
    series.push(chart.type === 'bar' ? { ...common, type: 'bar', stack: chart.grouping === 'grouped' ? undefined : 'savings' }
      : { ...common, type: 'line', symbol: 'circle', symbolSize: 5, showSymbol: true, showAllSymbol: true,
        connectNulls: false, lineStyle: { color: row.color, width: 2 } });
  }
  const savingsArea = savingsAreaSeries(chart, lineOffset);
  if (savingsArea) series.push(savingsArea);
  // The band series contain widths. Use the original targets for the axis tooltip.
  chart.bands?.forEach((band, index) => {
    series.push({
      type: 'line', name: band.name, data: [...band.values], symbol: 'none', silent: true,
      lineStyle: { color: 'transparent', opacity: 0 },
      itemStyle: { color: `color-mix(in srgb, ${band.color} ${targetBandOpacityPercent(index)}%, transparent)` },
      emphasis: { disabled: true }
    });
  });
  return {
    animation: false,
    legend: hasBands ? { show: false } : { type: 'scroll', bottom: 1, data: chart.series.map(item => item.name),
      selected: Object.fromEntries(chart.series.map(item => [item.name, item.selected !== false])) },
    grid: { left: 14, right: hasBands ? 84 : 18, top: 42, bottom: hasBands ? 18 : 45, containLabel: true },
    tooltip: {
      trigger: 'axis',
      renderMode: hasBands ? 'html' : 'auto',
      valueFormatter: value => chart.unit === '$' ? costLabel(value) : typeof value === 'number' && Number.isFinite(value)
        ? value.toFixed(4) + (chart.unit === '%' ? '%' : '') : '—'
    },
    xAxis: overlayTotal ? [
      { type: 'category', data: [...chart.labels], boundaryGap: true, axisLabel: { hideOverlap: true } },
      { type: 'category', data: [...chart.labels], boundaryGap: true, show: false }
    ] : { type: 'category', data: [...chart.labels], boundaryGap: !hasBands, axisLabel: { hideOverlap: true } },
    yAxis: { type: 'value', name: chart.unit, nameLocation: 'end', scale: chart.scaleYAxis ?? false,
      axisLabel: { hideOverlap: true, ...(chart.unit === '$' ? { formatter: costLabel } : {}) } },
    series
  };
}

export function nativeSavingsChart(chart: SavingsChart, title: string): ChartSlide | undefined {
  if (chart.savingsArea || chart.scaleYAxis || chart.grouping === 'total-overlay' || chart.bands?.length || !chart.series.every(series => series.values.every(value => typeof value === 'number' && Number.isFinite(value)))) {
    return undefined;
  }
  const colors: Record<string, string> = {
    'var(--v1-muted)': '5F6F68', 'var(--v1-chart-series-4)': 'B87816',
    'var(--v1-chart-series-3)': '4156A6', 'var(--v1-success)': '1D8F5C', 'var(--v1-danger)': 'B73D38',
    'var(--v1-text)': '17202A'
  };
  const series = chart.series.filter(item => item.selected !== false).map(item => ({ name: item.name, data: [...item.values] as number[],
    color: colors[item.color] ?? (/^#[\da-f]{6}$/i.test(item.color) ? item.color.slice(1) : undefined) }));
  if (!series.length) return undefined;
  const axis = getPptAxisSpec(series.flatMap(item => item.data), { isPercent: chart.unit === '%' });
  return { type: 'chart', title, chartType: chart.type, labels: [...chart.labels], yAxisUnit: chart.unit, showLegend: true,
    barGrouping: chart.type === 'bar' ? chart.grouping === 'grouped' ? 'clustered' : 'stacked' : undefined,
    categoryLabelInterval: Math.ceil(chart.labels.length / 12),
    valAxisMinVal: axis.min, valAxisMaxVal: axis.max, valAxisMajorUnit: axis.majorUnit,
    valAxisLabelFormatCode: axis.labelFormat, series };
}
