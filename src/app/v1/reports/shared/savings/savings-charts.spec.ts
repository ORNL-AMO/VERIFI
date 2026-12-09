import type { MonthlyAnalysisSummaryData } from '@data/models/analysis';
import { monthlySavingsCharts, nativeSavingsChart, SavingsChart, savingsChartOption } from './savings-charts';

describe('Savings monthly charts', () => {
  it('plots and exports calculated use during banking transitions and keeps genuine gaps', () => {
    const transition = { date: new Date(2023, 0, 1), energyUse: 75, adjusted: 80.125,
      isBanked: true, isIntermediateBanked: true } as MonthlyAnalysisSummaryData;
    const [chart] = monthlySavingsCharts([transition], 'energy', 'MMBtu', true);
    expect(chart.series.map(series => series.values)).toEqual([[75], [80.125]]);
    expect(nativeSavingsChart(chart, chart.title)?.series[1].data).toEqual([80.125]);

    const [withGap] = monthlySavingsCharts([{ ...transition, adjusted: NaN }], 'energy', 'MMBtu', true);
    expect(withGap.series[1].values).toEqual([null]);
    expect(nativeSavingsChart(withGap, withGap.title)).toBeUndefined();
  });
});

describe('Savings chart labels', () => {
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
