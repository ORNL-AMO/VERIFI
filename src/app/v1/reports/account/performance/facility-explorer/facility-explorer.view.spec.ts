import { facilityExplorerFixture } from './facility-explorer.testing';
import { facilityAnnualChangeValue, facilityExplorerData, facilityFocusedTrendOption, facilityHeatmapData, facilityHeatmapMinimumWidth, facilityHeatmapOption, facilityMetricValue } from './facility-explorer.view';

describe('Facility explorer projections', () => {
  it.each([false, true])('reverses all heatmap years and values together without changing chronological trends (fiscal: %s)', fiscal => {
    const source = facilityExplorerFixture(3, fiscal), data = facilityExplorerData(source), before = structuredClone(data);
    const heatmap = facilityHeatmapData(data);
    expect(heatmap.years).toEqual([2023, 2022]);
    expect(heatmap.period).toBe(data.period);
    for (const metric of ['savings', 'contribution'] as const) {
      expect(heatmap.rows.map(row => row[metric])).toEqual(data.rows.map(row => [...row[metric]].reverse()));
      expect(heatmap.totals[metric]).toEqual([...data.totals[metric]].reverse());
      expect(heatmap.rows[0].annualChange[metric]).toBe(data.rows[0].annualChange[metric]);
      expect(facilityFocusedTrendOption(data, data.rows[0], metric).xAxis).toMatchObject({ data: fiscal ? ['FY 2022', 'FY 2023'] : ['2022', '2023'] });
    }
    expect(heatmap.corporateSavings).toEqual([...data.corporateSavings].reverse());
    expect(data).toEqual(before);
    expect(facilityHeatmapData({ ...data, years: [], rows: [], totals: { ...data.totals, savings: [], contribution: [] }, corporateSavings: [] }).years).toEqual([]);
  });
  it.each(['savings', 'contribution'] as const)('uses authoritative corporate %s totals, including gaps and report-year change, independently of filtered facilities', metric => {
    const original = facilityExplorerFixture(3), view = { ...original, annualTotals: [
      { year: 2021, savings: 0, contribution: 0 },
      { year: 2022, savings: NaN, contribution: NaN },
      { year: 2023, savings: 12.3456, contribution: 12.3456, changeInSavings: 2.29, changeInContribution: -.5 }
    ] };
    const before = structuredClone(view), data = facilityExplorerData(view);
    expect(data.totals[metric]).toEqual([0, null, 12.3456]);
    expect(data.totals.annualChange).toEqual({ savings: 2.29, contribution: -.5 });
    const option = facilityHeatmapOption(data, data.rows.slice(0, 1), metric, undefined, '1 facility');
    expect(option.yAxis).toMatchObject({ data: ['Plant 01', 'Totals'] });
    const series = option.series as { name: string; data: { value: number[] }[]; label: { formatter: (params: { value: number[] }) => string } }[];
    const totals = series.at(-1)!;
    expect(totals.name).toBe('Totals');
    expect(totals.data.map(point => point.value)).toEqual([[0, 1, 0], [1, 1, 0], [2, 1, 12.3456], [3, 1, metric === 'savings' ? 2.29 : -.5]]);
    expect(totals.label.formatter({ value: [0, 1, 0] })).toBe(metric === 'savings' ? '0 %' : '0 pp');
    expect(totals.label.formatter({ value: [1, 1, 0] })).toBe('—');
    expect(totals.label.formatter({ value: [2, 1, 0] })).toBe(metric === 'savings' ? '12.35 %' : '12.35 pp');
    expect(totals.label.formatter({ value: [3, 1, 0] })).toBe(metric === 'savings' ? '+2.29 pp' : '-0.5 pp');
    const missing = facilityExplorerData({ ...view, reportYear: 2024 });
    expect(missing.totals.annualChange).toEqual({ savings: null, contribution: null });
    const largeTotals = { ...data, totals: { ...data.totals, [metric]: [1234567890123.45] } };
    expect(facilityHeatmapMinimumWidth(largeTotals, metric)).toBeGreaterThan(facilityHeatmapMinimumWidth(data, metric));
    expect(view).toEqual(before);
  });
  it.each(['savings', 'contribution'] as const)('appends only the existing report-year %s change without changing historical data or its scale', metric => {
    const original = facilityExplorerFixture(3, true);
    const source = { ...original, reportYear: 2024, annualTotals: [2022, 2023, 2024].map(year => ({ year, savings: 10 })),
      rows: original.rows.map((row, index) => ({ ...row, annualData: [2022, 2023, 2024].flatMap(year => index === 2 && year === 2024 ? [] : [{
        ...row.annualData[0], year, savings: 10, contribution: 2,
        changeInSavings: year === 2024 ? index === 1 ? NaN : 2.29 : 999,
        changeInContribution: year === 2024 ? index === 1 ? 0 : -.5 : 999
      }]) })) };
    const before = structuredClone(source), data = facilityExplorerData(source), option = facilityHeatmapOption(data, data.rows, metric, undefined, '3 facilities');
    expect(data.rows[0].annualChange).toEqual({ savings: 2.29, contribution: -.5 });
    expect(data.rows[1].annualChange).toEqual({ savings: null, contribution: 0 });
    expect(data.rows[2].annualChange).toEqual({ savings: null, contribution: null });
    expect(data.rows[0][metric]).toEqual(metric === 'savings' ? [10, 10, 10] : [2, 2, 2]);
    expect(option.xAxis).toMatchObject({ data: ['FY 2022', 'FY 2023', 'FY 2024', 'FY 2024 annual change (pp)'] });
    const series = option.series as { data: { value: number[] }[]; label: { formatter: (params: { value: number[] }) => string } }[];
    expect(series[2].data).toHaveLength(3);
    expect(series[2].data[0].value).toEqual([3, 0, metric === 'savings' ? 2.29 : -.5]);
    expect(series[2].label.formatter({ value: [3, 0, 0] })).toBe(metric === 'savings' ? '+2.29 pp' : '-0.5 pp');
    expect(series[2].label.formatter({ value: [3, 2, 0] })).toBe('—');
    expect(option.visualMap).toMatchObject([{ min: metric === 'savings' ? -10 : -2, max: metric === 'savings' ? 10 : 2 }, {},
      { seriesIndex: 2, show: false, inRange: { color: ['var(--v1-neutral)', 'var(--v1-neutral)'], colorAlpha: [.12, .12] } }, { seriesIndex: 3, show: false }]);
    expect(facilityAnnualChangeValue(0)).toBe('0 pp');
    expect(source).toEqual(before);
  });
  it.each([false, true])('preserves existing values, zeroes, gaps, units and fiscal periods (fiscal: %s)', fiscal => {
    const original = facilityExplorerFixture(3, fiscal);
    const view = { ...original, rows: original.rows.map((row, index) => ({ ...row,
      annualData: index === 1 ? [] : row.annualData.map(annual => ({ ...annual, contribution: index === 2 ? NaN : annual.contribution })) })) };
    const before = structuredClone(view), data = facilityExplorerData(view);
    expect(data.years).toEqual([2022, 2023]);
    expect(data.period).toBe(fiscal ? 'FY 2022–FY 2023' : '2022–2023');
    expect(data.rows[0].savings).toEqual([20, 0]);
    expect(data.rows[0].contribution).toEqual([20 / 3, 0]);
    expect(data.rows[1].savings).toEqual([null, null]);
    expect(data.rows[2].contribution).toEqual([null, null]);
    expect(data.corporateSavings).toEqual(view.annualTotals.map(total => total.savings));
    expect(facilityMetricValue(0, 'contribution')).toBe('0 pp');
    expect(facilityMetricValue(-1.23456, 'savings')).toBe('-1.23 %');
    expect(facilityMetricValue(null, 'savings')).toBe('—');
    expect(view).toEqual(before);
  });

  it('keeps alphabetical order and distinguishes duplicate facility identities', () => {
    const source = facilityExplorerFixture(4);
    const view = { ...source, rows: source.rows.map((row, index) => ({ ...row, name: index < 2 ? 'Same name' : row.name,
      annualData: index === 3 ? [] : row.annualData })) };
    const before = structuredClone(view), data = facilityExplorerData(view);
    expect(data.rows.filter(row => row.name === 'Same name').map(row => row.label)).toEqual(['Same name (1)', 'Same name (2)']);
    expect(data.rows.map(row => row.id)).toEqual(['facility-2', 'facility-3', 'facility-0', 'facility-1']);
    expect(view).toEqual(before);
  });

  it('keeps each metric scale fixed across filtering and separates missing cells from zero', () => {
    const source = facilityExplorerFixture(), data = facilityExplorerData(source);
    const first = facilityHeatmapOption(data, data.rows.slice(0, 10), 'savings', undefined, '10 facilities');
    const second = facilityHeatmapOption(data, data.rows.slice(10), 'savings', 'facility-17', '8 facilities');
    expect(second.visualMap).toMatchObject([{ min: -20, max: 20 }, { show: false }, { show: false }, { show: false }]);
    expect(first.visualMap).toMatchObject([{ min: -20, max: 20, seriesIndex: 0 }, { seriesIndex: 1 }, { seriesIndex: 2 }, { seriesIndex: 3 }]);
    const contribution = facilityHeatmapOption(data, data.rows, 'contribution', undefined, '18 facilities');
    expect(contribution.visualMap).toMatchObject([{ min: -20 / 18, max: 20 / 18 }, {}, {}, {}]);
    const gaps = { ...data, rows: [{ ...data.rows[0], savings: [0, null] }] };
    const option = facilityHeatmapOption(gaps, gaps.rows, 'savings', undefined, '1 facility');
    expect(option.series).toMatchObject([{ data: [{ value: [0, 0, 0] }] }, { data: [{ value: [1, 0, 0] }], label: { formatter: '—' } }, {}, {}]);
    const small = { ...data, rows: [{ ...data.rows[0], contribution: [.01, -.02] }] };
    expect(facilityHeatmapOption(small, small.rows, 'contribution', undefined, '1 facility').visualMap).toMatchObject([{ min: -.02, max: .02 }, {}, {}, {}]);
  });

  it('uses plain cell labels and one thin selection frame spanning the focused facility row', () => {
    const data = facilityExplorerData(facilityExplorerFixture(2));
    const option = facilityHeatmapOption(data, data.rows, 'savings', 'facility-1', '2 facilities');
    expect(option.series).toMatchObject([{ itemStyle: { borderWidth: 1 }, markArea: {
      silent: true, itemStyle: { borderWidth: 1, borderColor: 'var(--v1-facility)', color: 'transparent' },
      data: [[{ y: 128 }, { y: 176 }]]
    } }, {}, {}, {}]);
    for (const series of option.series as { label: { backgroundColor?: string } }[]) expect(series.label.backgroundColor).toBeUndefined();
    expect(facilityHeatmapOption(data, data.rows.slice(0, 1), 'savings', 'facility-1', '1 facility').series)
      .toMatchObject([{ markArea: { data: [] } }, {}, {}, {}]);
    expect(option.visualMap).toMatchObject([{ calculable: false, hoverLink: false }, {}, {}, {}]);
  });

  it('sizes the year and annual-change columns from their labels rather than reserving eighty pixels per column', () => {
    const original = facilityExplorerData(facilityExplorerFixture(2));
    const data = { ...original, years: [2018, 2019, 2020, 2021, 2022, 2023], rows: original.rows.map(row => ({ ...row,
      savings: [1, -2, 3, 4, 5, 6], contribution: [.01, -.02, .03, .04, .05, .06] })) };
    expect(facilityHeatmapMinimumWidth(data, 'savings', label => label.length * 6)).toBeLessThan(600);
    expect(facilityHeatmapMinimumWidth(data, 'contribution', label => label.length * 6)).toBeLessThan(600);
    expect(facilityHeatmapMinimumWidth({ ...data, fiscal: true }, 'savings', label => label.length * 6))
      .toBeGreaterThan(facilityHeatmapMinimumWidth(data, 'savings', label => label.length * 6));
    const wideValues = { ...data, rows: [{ ...data.rows[0], savings: [1234567.89] }] };
    expect(facilityHeatmapMinimumWidth(wideValues, 'savings', label => label.length * 6))
      .toBeGreaterThan(facilityHeatmapMinimumWidth(data, 'savings', label => label.length * 6));
  });

  it('uses the corporate benchmark only for savings, keeps gaps and uses percentage points for contribution', () => {
    const data = facilityExplorerData(facilityExplorerFixture(3, true));
    const row = { ...data.rows[0], savings: [null, -3], contribution: [0, -1] };
    const savings = facilityFocusedTrendOption(data, row, 'savings');
    expect(savings.series).toMatchObject([
      { id: row.id, data: [null, -3], connectNulls: false },
      { id: 'corporate', data: data.corporateSavings, lineStyle: { type: 'dashed', color: 'var(--v1-text)' } }
    ]);
    expect(savings.xAxis).toMatchObject({ data: ['FY 2022', 'FY 2023'] });
    const contribution = facilityFocusedTrendOption(data, row, 'contribution');
    expect(contribution.series).toMatchObject([{ data: [0, -1] }]);
    for (const option of [savings, contribution]) {
      expect(option.xAxis).toMatchObject({ axisLine: { show: true, onZero: true, onZeroAxisIndex: 0,
        lineStyle: { width: 2, color: 'var(--v1-chart-annotation)', type: 'solid' } } });
    }
    expect(contribution.series).toHaveLength(1);
    expect(contribution.yAxis).toMatchObject({ axisLabel: { formatter: '{value} pp' } });
  });
});
