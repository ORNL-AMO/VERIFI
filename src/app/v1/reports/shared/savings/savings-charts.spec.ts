import type { AnnualAnalysisSummary, MonthlyAnalysisSummaryData } from '@data/models/analysis';
import { annualSavingsCharts, monthlySavingsCharts, nativeSavingsChart, SavingsChart, savingsChartOption } from './savings-charts';
import type { CustomSeriesOption } from 'echarts';

describe('Positive cost savings shading', () => {
  function chart(actual: (number | null)[], adjusted: (number | null)[]): SavingsChart {
    return { kind: 'chart', id: 'cost-comparison', title: 'Actual vs Adjusted Costs', type: 'line', unit: '$', scaleYAxis: true,
      savingsArea: { actualSeries: 0, adjustedSeries: 1 }, labels: actual.map((_, index) => String(2022 + index)),
      series: [{ name: 'Actual Cost', color: 'orange', values: actual }, { name: 'Adjusted Cost', color: 'green', values: adjusted }] };
  }

  it.each([
    { actual: [80, 90], adjusted: [100, 100], expected: [[0, 1, 0, 1, 80, 100, 90, 100]] },
    { actual: [-120, -130], adjusted: [-100, -110], expected: [[0, 1, 0, 1, -120, -100, -130, -110]] },
    { actual: [80, 120], adjusted: [100, 100], expected: [[0, 1, 0, .5, 80, 100, 100, 100]] },
    { actual: [120, 80], adjusted: [100, 100], expected: [[0, 1, .5, 1, 100, 100, 80, 100]] },
    { actual: [100, 80], adjusted: [100, 100], expected: [[0, 1, 0, 1, 100, 100, 80, 100]] },
    { actual: [100, 100], adjusted: [100, 100], expected: [] },
    { actual: [120, 110], adjusted: [100, 100], expected: [] },
    { actual: [80, null, 70], adjusted: [100, 100, 100], expected: [] },
    { actual: [80, 70], adjusted: [100, NaN], expected: [] },
    { actual: [80], adjusted: [100], expected: [] }
  ])('shades only the positive gap for $actual and $adjusted', ({ actual, adjusted, expected }) => {
    const model = chart(actual, adjusted), original = structuredClone(model), option = savingsChartOption(model);
    const series = option.series as CustomSeriesOption[], area = series.find(item => item.id === 'positive-savings-area')!;
    expect(area.data).toEqual(expected);
    expect(area).toMatchObject({ type: 'custom', silent: true, clip: true, encode: { y: -1, tooltip: [] },
      tooltip: { show: false, trigger: 'none' }, itemStyle: { color: 'var(--v1-success)' } });
    expect(series.slice(0, 2).map(item => item.data)).toEqual([actual, adjusted]);
    expect(option.legend).toMatchObject({ data: ['Actual Cost', 'Adjusted Cost'] });
    expect(option.yAxis).toMatchObject({ scale: true });
    expect(model).toEqual(original);
    expect(nativeSavingsChart({ ...model, scaleYAxis: false }, model.title)).toBeUndefined();
  });

  it('clips at the actual intersection and stops rendering when either boundary line is hidden', () => {
    const option = savingsChartOption(chart([80, 110], [100, 100]));
    const area = (option.series as CustomSeriesOption[]).find(item => item.id === 'positive-savings-area')!;
    const data = (area.data as number[][])[0];
    expect(data[3]).toBeCloseTo(2 / 3, 12);
    expect(data.slice(6)).toEqual([100, 100]);
    if (typeof area.renderItem !== 'function') throw Error('Expected the savings area renderer.');
    const visible = [0, 1, 2];
    const api = { value: (index: number) => data[index], coord: ([x, y]: number[]) => [x * 100, 200 - y],
      visual: () => '#008000', currentSeriesIndices: () => visible };
    const polygon = area.renderItem({} as never, api as never);
    expect(polygon).toMatchObject({ type: 'polygon', style: { fill: '#008000', opacity: .18 } });
    const points = (polygon as { shape: { points: number[][] } }).shape.points;
    expect(points[0]).toEqual([0, 120]); expect(points[1][0]).toBeCloseTo(200 / 3, 12);
    expect(points[1]).toEqual(points[2]); expect(points[3]).toEqual([0, 100]);
    visible.splice(1, 1); expect(area.renderItem({} as never, api as never)).toBeUndefined();
    visible.splice(0, 1, 1); expect(area.renderItem({} as never, api as never)).toBeUndefined();
  });
});

describe('Savings comparison value-axis range', () => {
  it.each([[1923, 2406], [2406, 2406], [-2406, -1923], [-100, 100], [0, 100], [null, 2406]])('fits the axis without altering values %j', (...values) => {
    const chart: SavingsChart = { kind: 'chart', id: 'comparison', title: 'Actual vs Adjusted Costs', type: 'line',
      unit: '$', labels: ['2022', '2023'], scaleYAxis: true, series: [{ name: 'Actual Cost', color: 'blue', values }] };
    const option = savingsChartOption(chart);
    expect(option.yAxis).toMatchObject({ scale: true });
    expect(option.series).toEqual([expect.objectContaining({ type: 'line', data: values })]);
    expect(nativeSavingsChart(chart, chart.title)).toBeUndefined();
    expect(savingsChartOption({ ...chart, scaleYAxis: undefined }).yAxis).toMatchObject({ scale: false });
  });
});

describe('Savings monthly charts', () => {
  it('plots and exports adjusted baseline use during banking transitions and keeps genuine gaps', () => {
    const transition = { date: new Date(2023, 0, 1), energyUse: 75, adjusted: 80.125,
      isBanked: true, isIntermediateBanked: true } as MonthlyAnalysisSummaryData;
    const [chart] = monthlySavingsCharts([transition], 'energy', 'MMBtu', true);
    expect(chart.series.map(series => series.values)).toEqual([[75], [80.125]]);
    expect(chart.series[1].name).toBe('Adjusted baseline use');
    expect(nativeSavingsChart(chart, chart.title)?.series[1]).toMatchObject({ name: 'Adjusted baseline use', data: [80.125] });

    const [withGap] = monthlySavingsCharts([{ ...transition, adjusted: NaN }], 'energy', 'MMBtu', true);
    expect(withGap.series[1].values).toEqual([null]);
    expect(nativeSavingsChart(withGap, withGap.title)).toBeUndefined();
  });
});

describe('Savings chart labels', () => {
  it('formats monetary tooltips, axes and total labels to two decimals without rounding series data', () => {
    const chart: SavingsChart = { kind: 'chart', id: 'costs', title: 'Costs', type: 'bar', unit: '$', grouping: 'total-overlay',
      labels: ['2023'], series: [{ name: 'Total', total: true, color: 'blue', values: [50.804] }] };
    const option = savingsChartOption(chart);
    const tooltip = option.tooltip as { valueFormatter: (value: number | null) => string };
    expect(tooltip.valueFormatter(1234.5678)).toBe('1,234.57');
    expect(tooltip.valueFormatter(-.004)).toBe('-0.00');
    expect(tooltip.valueFormatter(0)).toBe('0.00');
    expect(tooltip.valueFormatter(null)).toBe('\u2014');
    expect((option.yAxis as { axisLabel: { formatter: (value: number) => string } }).axisLabel.formatter(50.8)).toBe('50.80');
    const [series] = option.series as { data: number[]; label: { formatter: (params: { value: number }) => string } }[];
    expect(series.data).toEqual([50.804]);
    expect(series.label.formatter({ value: 50.804 })).toBe('$50.80');
  });

  it('labels trailing target bands at the final month and exposes the original values in the tooltip', () => {
    const chart: SavingsChart = {
      kind: 'chart', id: 'rollingSavings', title: 'Trailing savings', unit: 'MMBtu',
      type: 'line', labels: ['Jan 2023', 'Feb 2023'],
      series: [{ name: 'Savings', color: 'orange', values: [12, 18] }],
      bands: [
        { name: '5% Target', color: 'blue', values: [10, 10], lower: [10, 10], upper: [20, 20] },
        { name: '10% Target', color: 'blue', values: [20, null], lower: [20, null], upper: [30, null] }
      ]
    };

    const option = savingsChartOption(chart);

    expect(option.legend).toMatchObject({ show: false });
    expect(Array.isArray(option.series) && option.series.find(series => series.name === 'Savings')).toMatchObject({
      showSymbol: true, showAllSymbol: true, symbol: 'circle'
    });
    expect(Array.isArray(option.series) && option.series.find(series => series.type === 'scatter')).toMatchObject({
      data: [{ name: '5% Target', value: [1, 15] }],
      label: { position: 'right' }
    });
    expect(Array.isArray(option.series) && option.series.filter(series => typeof series.name === 'string' && series.name.endsWith('% Target'))).toMatchObject([
      { name: '5% Target', data: [10, 10], itemStyle: { color: 'color-mix(in srgb, blue 13%, transparent)' }, lineStyle: { opacity: 0 } },
      { name: '10% Target', data: [20, null], itemStyle: { color: 'color-mix(in srgb, blue 23%, transparent)' }, lineStyle: { opacity: 0 } }
    ]);
  });
});

describe('Annual savings improvement chart', () => {
  it('uses lines on screen and in PowerPoint, and adds percent units to hover values', () => {
    const [use, improvement] = annualSavingsCharts([
      { year: 2023, energyUse: 100, adjusted: 120, annualSavingsPercentImprovement: 5.25, totalSavingsPercentImprovement: 10.5 }
    ] as AnnualAnalysisSummary[], 'MMBtu');
    expect(use.type).toBe('bar'); expect(improvement.type).toBe('line');
    expect(nativeSavingsChart(improvement, improvement.title)?.chartType).toBe('line');
    const option = savingsChartOption(improvement);
    expect(option.series).toMatchObject([{ type: 'line', symbol: 'circle' }, { type: 'line', symbol: 'circle' }]);
    const tooltip = option.tooltip as { valueFormatter: (value: number | null) => string };
    expect(tooltip.valueFormatter(5.25)).toBe('5.2500%');
    expect(tooltip.valueFormatter(-1)).toBe('-1.0000%');
    expect(tooltip.valueFormatter(null)).toBe('\u2014');
    expect((savingsChartOption(use).tooltip as typeof tooltip).valueFormatter(100)).toBe('100.0000');
  });
});
