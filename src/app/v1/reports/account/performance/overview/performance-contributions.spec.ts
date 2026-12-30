import { performanceSummaryResult, SUMMARY_CONTEXT } from '../testing/performance-summary-fixture';
import { ContributionDirection, ContributionFilters, ContributionSort, filterContributions, filteredWaterfall } from './performance-contributions';
import { performanceOverview } from './performance-overview.view';

const defaults: ContributionFilters = { search: '', direction: 'all', sort: 'magnitude' };

describe('Performance summary projections', () => {
  it.each([{ water: false, fiscal: false, unit: 'MMBtu' }, { water: true, fiscal: true, unit: 'kgal' }])(
    'selects annual numbers and contributions without changing the report year ($unit)', context => {
      const result = performanceSummaryResult([12, 8]), before = structuredClone(result);
      const current = performanceOverview(result, [], { ...SUMMARY_CONTEXT, ...context });
      const baseline = performanceOverview(result, [], { ...SUMMARY_CONTEXT, ...context }, 2022);
      expect(current.metrics.map(row => row.value)).toEqual(['20', '20', '+5']);
      expect(baseline.metrics.map(row => row.value)).toEqual(['15', '15', '—']);
      expect(baseline.metrics[1].unit).toBe(context.unit);
      expect(baseline.period).toContain(context.fiscal ? 'FY 2022' : '2022');
      expect(baseline.steps.filter(row => !row.total).map(row => row.value)).toEqual([7.5, 7.5]);
      expect(result).toEqual(before);
    });

  it.each<[ContributionDirection, number[]]>([['all', [-5, 3, 2, 0]], ['positive', [3, 2]], ['negative', [-5]]])(
    'filters %s contributions without dropping zero values in all mode', (direction, expected) => {
      const view = performanceOverview(performanceSummaryResult([3, -5, 0, 2]), [], SUMMARY_CONTEXT);
      expect(filterContributions(view.steps, { ...defaults, direction }).map(row => row.value)).toEqual(expected);
    });

  it.each<[ContributionSort, number[]]>([['magnitude', [-5, 3, 2, 0]], ['savings', [3, 2, 0, -5]], ['offsets', [-5, 0, 2, 3]]])(
    'sorts %s without mutating source rows', (sort, expected) => {
      const view = performanceOverview(performanceSummaryResult([3, -5, 0, 2]), [], SUMMARY_CONTEXT), before = structuredClone(view);
      expect(filterContributions(view.steps, { ...defaults, sort }).map(row => row.value)).toEqual(expected);
      expect(view).toEqual(before);
    });

  it('combines hidden facilities, rebuilds running totals after sorting, and retains the full corporate endpoint', () => {
    const view = performanceOverview(performanceSummaryResult([8, -3, 2]), [], SUMMARY_CONTEXT);
    const visible = filterContributions(view.steps, { ...defaults, search: '  PLANT 2 ' });
    const filtered = filteredWaterfall(view, visible);
    expect(filtered.steps.map(row => [row.label, row.start, row.end])).toEqual([
      ['Plant 2', 0, -3], ['Other facilities (2)', -3, 7], ['Corporate total', 0, 7]
    ]);
    expect(filtered.metrics).toEqual(view.metrics);
    expect(filtered.steps[1].members).toEqual(['Plant 1', 'Plant 3']);
  });

  it('retains a zero remainder, uses deterministic ties and returns no graph for an empty match', () => {
    const view = performanceOverview(performanceSummaryResult([5, 2, -2]), [], SUMMARY_CONTEXT);
    const visible = filterContributions(view.steps, { ...defaults, search: 'plant 1' });
    expect(filteredWaterfall(view, visible).steps[1]).toMatchObject({ label: 'Other facilities (2)', value: 0 });
    expect(filterContributions(view.steps, defaults).map(row => row.label)).toEqual(['Plant 1', 'Plant 2', 'Plant 3']);
    expect(filteredWaterfall(view, filterContributions(view.steps, { ...defaults, search: 'missing' })).steps).toEqual([]);
  });

  it.each(['missing', 'invalid', 'unreconciled'] as const)('rejects %s year data before filtering can hide it', failure => {
    const result = performanceSummaryResult([5, 2]);
    if (failure === 'missing') result.annualFacilityData[1].annualData = [];
    else result.annualFacilityData[1].annualData[1].contribution = failure === 'invalid' ? NaN : 99;
    const view = performanceOverview(result, [], SUMMARY_CONTEXT);
    expect(view.waterfallMessage).toBeTruthy();
    expect(filteredWaterfall(view, filterContributions(view.steps, { ...defaults, search: 'Plant 1' })).steps).toEqual([]);
  });
});
