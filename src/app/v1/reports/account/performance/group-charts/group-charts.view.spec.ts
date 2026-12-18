import { groupChartData, groupWaterfall, groupWaterfallOption } from './group-charts.view';
import { groupChartsFixture } from './group-charts.testing';

describe('Group graph projections', () => {
  it.each(['savings', 'contribution'] as const)('reconciles %s without adding independent group savings rates', metric => {
    const input = groupChartsFixture(), before = structuredClone(input), data = groupChartData(input, metric);
    expect(data.message).toBeUndefined();
    expect(data.rankUnit).toBe(metric === 'savings' ? '%' : 'pp');
    expect(data.rows.map(row => row.value)).toEqual(input.rows.map(row => row.annualData[0][metric]));
    const steps = groupWaterfall(data.rows, data.rows, data.total);
    expect(steps.at(-2)!.end).toBeCloseTo(steps.at(-1)!.end);
    expect(steps[1].end).toBeLessThan(steps[1].start);
    if (metric === 'savings') { expect(data.total).toBe(40); expect(data.rows[0].impact).toBe(30); expect(data.rows[2].value).toBe(10); }
    expect(input).toEqual(before);
  });
  it('retains excluded groups including a zero-net remainder, fiscal labels and water units', () => {
    const input = groupChartsFixture(), data = groupChartData({ ...input, unit: 'kgal', fiscal: true }, 'savings');
    const steps = groupWaterfall(data.rows, data.rows.slice(0, 1), data.total);
    expect(steps[1]).toMatchObject({ label: 'Other groups (2)', value: 10 });
    expect(steps.at(-2)!.end).toBe(40); expect(data.period).toBe('FY 2023'); expect(data.waterfallUnit).toBe('kgal');
    const zero = groupWaterfall([{ ...data.rows[0], impact: 0 }, { ...data.rows[1], impact: 3 }, { ...data.rows[2], impact: -3 }], data.rows.slice(0, 1).map(row => ({ ...row, impact: 0 })), 0);
    expect(zero[1].value).toBe(0); expect(zero[1].members).toHaveLength(2);
  });
  it('rejects missing, nonfinite and unreconciled waterfalls before filtering', () => {
    const input = groupChartsFixture();
    expect(groupChartData({ ...input, rows: [] }, 'savings').message).toContain('No included');
    expect(groupChartData({ ...input, totals: [] }, 'contribution').message).toContain('missing or invalid');
    for (const invalid of [NaN, Infinity]) {
      const rows = input.rows.map((row, index) => index ? row : { ...row, annualData: [{ ...row.annualData[0], contribution: invalid }] });
      expect(groupChartData({ ...input, rows }, 'contribution').message).toContain('missing or invalid');
    }
    expect(groupChartData({ ...input, totals: [{ ...input.totals[0], savings: 100 }] }, 'contribution').message).toContain('reconciled');
    expect(groupChartData({ ...input, rows: input.rows.map(row => ({ ...row, annualData: [] })) }, 'savings').incomplete).toBe(true);
  });
  it('labels contributions with pp impacts and percent cumulative totals', () => {
    const data = groupChartData(groupChartsFixture(), 'contribution'), steps = groupWaterfall(data.rows, data.rows, data.total);
    const option = groupWaterfallOption(steps, data.period, data.waterfallUnit, 390) as any;
    expect(option.xAxis.name).toBe('Cumulative savings (%)');
    expect(option.tooltip.formatter({ dataIndex: 0 })).toContain('pp');
    expect(option.tooltip.formatter({ dataIndex: steps.length - 1 })).toContain('%');
  });
  it('keeps zero savings distinct from unavailable data for both metrics', () => {
    const original = groupChartsFixture(1);
    const input = { ...original, rows: original.rows.map(row => ({ ...row, annualData: [{ ...row.annualData[0], actual: 100, adjusted: 100, savings: 0, contribution: 0 }] })),
      totals: [{ year: 2023, actual: 100, adjusted: 100, savings: 0 }] };
    for (const metric of ['savings', 'contribution'] as const) {
      const data = groupChartData(input, metric);
      expect(data.message).toBeUndefined(); expect(data.total).toBe(0); expect(data.rows[0].value).toBe(0);
      expect(groupWaterfall(data.rows, data.rows, data.total).at(-1)!.end).toBe(0);
    }
  });
});
