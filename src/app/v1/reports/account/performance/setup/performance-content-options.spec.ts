import { PerformanceReportSetup } from '@data/models/overview-report';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceDraft } from '../editing/performance-editor.service';
import { matchingPerformanceContentPreset, performanceContentPresetChanges } from './performance-content-options';

describe('Performance content choices', () => {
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
    expect(changes).not.toHaveProperty('includeOverviewMetrics');
    expect(changes).not.toHaveProperty('includeOverviewContributions');
  });
});
