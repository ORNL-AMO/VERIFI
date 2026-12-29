import { PerformanceReportSetup } from '@data/models/overview-report';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceDraft } from '../editing/performance-editor.service';
import { matchingPerformanceContentPreset, performanceContentPresetChanges, PERFORMANCE_CONTENT_GROUPS } from './performance-content-options';

describe('Performance content choices', () => {
  it('lists every selectable view in report reading order', () => {
    expect(PERFORMANCE_CONTENT_GROUPS.map(group => [group.id, group.rows.map(row => row.id)])).toEqual([
      ['summary', []],
      ['facility', ['facility-rankings', 'facility-savings', 'facility-contribution', 'facility-details',
        'facility-actual', 'facility-adjusted', 'facility-savings-heatmap', 'facility-contribution-heatmap']],
      ['utility', ['utility-details', 'utility-actual', 'utility-adjusted', 'utility-savings', 'utility-contribution']],
      ['group', ['group-rankings', 'group-comparisons', 'group-details',
        'group-actual', 'group-adjusted', 'group-savings', 'group-contribution']]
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
    expect(selected.includeFacilityActualTable).toBe(preset !== 'charts');
    expect(selected.includeFacilityAdjustedTable).toBe(preset !== 'charts');
    expect(selected.includeUtilitySavingsTable).toBe(preset !== 'charts');
    expect(selected.includeGroupContributionTable).toBe(preset !== 'charts');
    expect(selected.includeGroupRankings).toBe(preset !== 'charts');
    expect(selected.includeOverview).toBe(preset !== 'tables');
    expect(selected.includeUtilitySavingsChart).toBe(preset !== 'tables');
    for (const key of ['includeFacilitySavingsHeatmap', 'includeFacilityContributionHeatmap', 'includeGroupBreakdown', 'includeGroupRankedChart'] as const) {
      expect(selected[key]).toBe(preset !== 'tables');
    }
    expect(changes).not.toHaveProperty('includeOverviewMetrics');
    expect(changes).not.toHaveProperty('includeOverviewContributions');
    expect(changes).not.toHaveProperty('includeFacilityFocusedTrend');
  });
  it('inherits legacy table and heatmap choices while preserving explicit per-view selections', () => {
    const report = analysisReportFixture().accountReports[0];
    Object.assign(report.performanceReportSetup, { includeFacilityTable: false, includeFacilityHeatmap: false,
      includeActual: false, includeAdjusted: true, includeSavings: true, includeContribution: false });
    const before = structuredClone(report);
    expect(performanceDraft(report)).toMatchObject({ includeFacilityActualTable: false, includeFacilityAdjustedTable: false,
      includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: false,
      includeUtilityActualTable: false, includeUtilityAdjustedTable: true, includeUtilitySavingsTable: true,
      includeUtilityContributionTable: false, includeGroupActualTable: false, includeGroupAdjustedTable: true });
    expect(report).toEqual(before);
    Object.assign(report.performanceReportSetup, { includeFacilityActualTable: true, includeFacilityAdjustedTable: false,
      includeFacilityContributionHeatmap: true, includeUtilityActualTable: true, includeGroupSavingsTable: false });
    expect(performanceDraft(report)).toMatchObject({ includeFacilityActualTable: true, includeFacilityAdjustedTable: false,
      includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: true,
      includeUtilityActualTable: true, includeGroupSavingsTable: false });
  });
});
