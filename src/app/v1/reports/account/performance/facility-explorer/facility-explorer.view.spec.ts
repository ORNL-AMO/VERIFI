import { facilityExplorerFixture } from './facility-explorer.testing';
import { facilityExplorerData, facilityFocusedTrendOption, facilityHeatmapMinimumWidth, facilityHeatmapOption, facilityMetricValue, filterFacilityExplorer } from './facility-explorer.view';

describe('Facility explorer projections', () => {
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

  it('searches names without changing alphabetical order or duplicate facility identities', () => {
    const source = facilityExplorerFixture(4);
    const view = { ...source, rows: source.rows.map((row, index) => ({ ...row, name: index < 2 ? 'Same name' : row.name,
      annualData: index === 3 ? [] : row.annualData })) };
    const data = facilityExplorerData(view), before = structuredClone(data);
    expect(data.rows.filter(row => row.name === 'Same name').map(row => row.label)).toEqual(['Same name (1)', 'Same name (2)']);
    expect(filterFacilityExplorer(data, ' SAME ').map(row => row.id)).toEqual(['facility-0', 'facility-1']);
    expect(filterFacilityExplorer(data, '').map(row => row.id)).toEqual(['facility-2', 'facility-3', 'facility-0', 'facility-1']);
    expect(filterFacilityExplorer(data, 'not present')).toEqual([]);
    expect(data).toEqual(before);
  });

  it('keeps each metric scale fixed across pages and filtering and separates missing cells from zero', () => {
    const source = facilityExplorerFixture(), data = facilityExplorerData(source);
    const first = facilityHeatmapOption(data, data.rows.slice(0, 10), 'savings', undefined, 'Page 1 of 2');
    const second = facilityHeatmapOption(data, data.rows.slice(10), 'savings', 'facility-17', 'Page 2 of 2');
    expect(second.visualMap).toMatchObject([{ min: -20, max: 20 }, { show: false }]);
    expect(first.visualMap).toMatchObject([{ min: -20, max: 20, seriesIndex: 0 }, { seriesIndex: 1 }]);
    const contribution = facilityHeatmapOption(data, data.rows, 'contribution', undefined, 'Page 1 of 1');
    expect(contribution.visualMap).toMatchObject([{ min: -20 / 18, max: 20 / 18 }, {}]);
    const gaps = { ...data, rows: [{ ...data.rows[0], savings: [0, null] }] };
    const option = facilityHeatmapOption(gaps, gaps.rows, 'savings', undefined, 'Page 1 of 1');
    expect(option.series).toMatchObject([{ data: [{ value: [0, 0, 0] }] }, { data: [{ value: [1, 0, 0] }], label: { formatter: '—' } }]);
    const small = { ...data, rows: [{ ...data.rows[0], contribution: [.01, -.02] }] };
    expect(facilityHeatmapOption(small, small.rows, 'contribution', undefined, 'Page 1 of 1').visualMap).toMatchObject([{ min: -.02, max: .02 }, {}]);
  });

  it('uses plain cell labels and one thin selection frame spanning the focused facility row', () => {
    const data = facilityExplorerData(facilityExplorerFixture(2));
    const option = facilityHeatmapOption(data, data.rows, 'savings', 'facility-1', 'Page 1 of 1');
    expect(option.series).toMatchObject([{ itemStyle: { borderWidth: 1 }, markArea: {
      silent: true, itemStyle: { borderWidth: 1, borderColor: 'var(--v1-facility)', color: 'transparent' },
      data: [[{ y: 112 }, { y: 160 }]]
    } }, {}]);
    for (const series of option.series as { label: { backgroundColor?: string } }[]) expect(series.label.backgroundColor).toBeUndefined();
    expect(facilityHeatmapOption(data, data.rows.slice(0, 1), 'savings', 'facility-1', 'Page 1 of 2').series)
      .toMatchObject([{ markArea: { data: [] } }, {}]);
    expect(option.visualMap).toMatchObject([{ calculable: false, hoverLink: false }, {}]);
  });

  it('sizes columns from the actual year and value labels rather than reserving eighty pixels per year', () => {
    const original = facilityExplorerData(facilityExplorerFixture(2));
    const data = { ...original, years: [2018, 2019, 2020, 2021, 2022, 2023], rows: original.rows.map(row => ({ ...row,
      savings: [1, -2, 3, 4, 5, 6], contribution: [.01, -.02, .03, .04, .05, .06] })) };
    expect(facilityHeatmapMinimumWidth(data, 'savings', label => label.length * 6)).toBeLessThan(528);
    expect(facilityHeatmapMinimumWidth(data, 'contribution', label => label.length * 6)).toBeLessThan(528);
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
    expect(contribution.series).toMatchObject([{ data: [0, -1], markLine: { data: [{ yAxis: 0 }] } }]);
    expect(contribution.series).toHaveLength(1);
    expect(contribution.yAxis).toMatchObject({ axisLabel: { formatter: '{value} pp' } });
  });
});
