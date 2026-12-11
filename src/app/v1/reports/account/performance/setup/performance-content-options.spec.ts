import { PerformanceReportSetup } from '@data/models/overview-report';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceDraft } from '../editing/performance-editor.service';
import { matchingPerformanceContentPreset, performanceContentPresetChanges, PERFORMANCE_CONTENT_GROUPS } from './performance-content-options';

describe('Performance content choices', () => {
  it('lists every selectable view in report reading order', () => {
    expect(PERFORMANCE_CONTENT_GROUPS.map(group => [group.id, group.rows.map(row => row.id)])).toEqual([
      ['summary', []],
      ['utility', ['utility-details', 'utility-savings', 'utility-contribution']],
      ['facility', ['facility-rankings', 'facility-savings', 'facility-contribution', 'facility-overview', 'facility-details']],
      ['group', ['group-rankings', 'group-savings', 'group-contribution', 'group-comparisons', 'group-details']]
    ]);
  });
  it.each([[false, false], [true, false], [false, true], [true, true]])(
    'inherits missing additional graph choices from legacy trends (%s, %s) without mutating the record', (savings, contribution) => {
      const report = analysisReportFixture().accountReports[0], setup = report.performanceReportSetup;
      Object.assign(setup, { includeFacilitySavingsChart: savings, includeGroupSavingsChart: savings,
        includeFacilityContributionChart: contribution, includeGroupContributionChart: contribution });
      for (const key of ['includeFacilityHeatmap', 'includeFacilityFocusedTrend', 'includeGroupBreakdown', 'includeGroupRankedChart'] as const) delete setup[key];
      const before = structuredClone(report), draft = performanceDraft(report);
      expect(draft).toMatchObject({ includeFacilityHeatmap: savings || contribution, includeFacilityFocusedTrend: savings || contribution,
        includeGroupBreakdown: savings || contribution, includeGroupRankedChart: savings || contribution });
      expect(report).toEqual(before);
      Object.assign(setup, { includeFacilityHeatmap: false, includeFacilityFocusedTrend: true, includeGroupBreakdown: false, includeGroupRankedChart: true });
      expect(performanceDraft(report)).toMatchObject({ includeFacilityHeatmap: false, includeFacilityFocusedTrend: true,
        includeGroupBreakdown: false, includeGroupRankedChart: true });
    });
  it('inherits older graph and ranking switches without writing defaults or changing explicit choices', () => {
    const legacy: PerformanceReportSetup = { analysisItemId: 'account-analysis', includeFacilityPerformanceDetails: true,
      includeUtilityPerformanceDetails: true, includeGroupPerformanceDetails: false, groupPerformanceByYear: false,
      numberOfTopPerformers: 0, includeActual: false, includeAdjusted: true, includeSavings: false, includeContribution: false, includeTopPerformersTable: false };
    const report = { ...analysisReportFixture().accountReports[0], performanceReportSetup: legacy };
    const before = structuredClone(report), draft = performanceDraft(report);
    expect(draft).toMatchObject({ includeUtilityTable: true, includeFacilityTable: true, includeOverviewMetrics: true,
      includeUtilitySavingsChart: false, includeFacilityContributionChart: false, includeGroupSavingsChart: false,
      includeFacilityRankings: false, includeGroupRankings: false, numberOfTopPerformers: 0 });
    expect(report).toEqual(before);
    expect(performanceDraft({ ...report, performanceReportSetup: { ...legacy, includeUtilitySavingsChart: true,
      includeFacilityRankings: true, includeOverviewMetrics: false } })).toMatchObject({ includeUtilitySavingsChart: true,
      includeFacilityRankings: true, includeOverviewMetrics: false });
    expect(performanceDraft({ ...report, performanceReportSetup: { ...legacy, includeOverviewWaterfall: false,
      includeOverviewRankedChart: false } }).includeOverviewContributions).toBe(false);
    expect(performanceDraft({ ...report, performanceReportSetup: { ...legacy, includeOverviewWaterfall: false,
      includeOverviewRankedChart: true } }).includeOverviewContributions).toBe(true);
    expect(performanceDraft({ ...report, performanceReportSetup: { ...legacy, includeOverviewContributions: false,
      includeOverviewWaterfall: true, includeOverviewRankedChart: true } }).includeOverviewContributions).toBe(false);
  });

  it.each(['all', 'tables', 'charts'] as const)('applies the %s content preset independently of columns and chart highlighting', preset => {
    const before = performanceDraft(), changes = performanceContentPresetChanges(preset), selected = { ...before, ...changes };
    expect(matchingPerformanceContentPreset(selected)).toBe(preset);
    expect(changes).not.toHaveProperty('includeActual'); expect(changes).not.toHaveProperty('numberOfTopPerformers');
    expect(selected.includeFacilityTable).toBe(preset !== 'charts');
    expect(selected.includeGroupRankings).toBe(preset !== 'charts');
    expect(selected.includeOverview).toBe(preset !== 'tables');
    expect(selected.includeUtilitySavingsChart).toBe(preset !== 'tables');
    for (const key of ['includeFacilityHeatmap', 'includeFacilityFocusedTrend', 'includeGroupBreakdown', 'includeGroupRankedChart'] as const) {
      expect(selected[key]).toBe(preset !== 'tables');
    }
    expect(changes).not.toHaveProperty('includeOverviewMetrics');
    expect(changes).not.toHaveProperty('includeOverviewContributions');
  });
});
