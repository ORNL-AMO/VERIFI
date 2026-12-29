import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { PerformanceReportSetup } from '@data/models/overview-report';

type ContentKey = Exclude<keyof PerformanceReportSetup, 'analysisItemId' | 'numberOfTopPerformers'>;
interface ContentRow { readonly id: string; readonly label: string; readonly heading?: boolean; readonly table?: ContentKey; readonly chart?: ContentKey; readonly linkedChart?: ContentKey; }
interface ContentGroup { readonly id: string; readonly label: string; readonly key: ContentKey; readonly rows: readonly ContentRow[]; }
export type PerformanceContentPreset = 'all' | 'tables' | 'charts';
export const PERFORMANCE_CONTENT_PRESETS: readonly { id: PerformanceContentPreset; label: string }[] = [
  { id: 'all', label: 'All content' }, { id: 'tables', label: 'Tables only' }, { id: 'charts', label: 'Graphs only' }
];
export const PERFORMANCE_CONTENT_GROUPS: readonly ContentGroup[] = [
  { id: 'summary', label: 'Performance Summary', key: 'includeOverview', rows: [] },
  { id: 'facility', label: 'Facility Performance', key: 'includeFacilityPerformanceDetails', rows: [
    { id: 'facility-rankings', label: 'Top / low performers', table: 'includeFacilityRankings' },
    { id: 'facility-savings', label: 'Savings trend', chart: 'includeFacilitySavingsChart' },
    { id: 'facility-contribution', label: 'Contribution trend', chart: 'includeFacilityContributionChart' },
    { id: 'facility-details', label: 'Facility Performance Details', heading: true },
    { id: 'facility-actual', label: 'Actual', table: 'includeFacilityActualTable' },
    { id: 'facility-adjusted', label: ADJUSTED_BASELINE_USE_LABEL, table: 'includeFacilityAdjustedTable' },
    { id: 'facility-savings-heatmap', label: 'Savings heatmap and focused facility trend', chart: 'includeFacilitySavingsHeatmap' },
    { id: 'facility-contribution-heatmap', label: 'Contribution heatmap and focused facility trend', chart: 'includeFacilityContributionHeatmap' }
  ] },
  { id: 'utility', label: 'Utility Performance', key: 'includeUtilityPerformanceDetails', rows: [
    { id: 'utility-details', label: 'Utility Performance Details', heading: true },
    { id: 'utility-actual', label: 'Actual', table: 'includeUtilityActualTable' },
    { id: 'utility-adjusted', label: ADJUSTED_BASELINE_USE_LABEL, table: 'includeUtilityAdjustedTable' },
    { id: 'utility-savings', label: 'Savings', table: 'includeUtilitySavingsTable', chart: 'includeUtilitySavingsChart' },
    { id: 'utility-contribution', label: 'Contribution', table: 'includeUtilityContributionTable', chart: 'includeUtilityContributionChart' }
  ] },
  { id: 'group', label: 'Group Performance', key: 'includeGroupPerformanceDetails', rows: [
    { id: 'group-rankings', label: 'Top / low performers', table: 'includeGroupRankings' },
    { id: 'group-comparisons', label: 'Breakdown by Group and Ranked Group', chart: 'includeGroupBreakdown', linkedChart: 'includeGroupRankedChart' },
    { id: 'group-details', label: 'Group Performance Details', heading: true },
    { id: 'group-actual', label: 'Actual', table: 'includeGroupActualTable' },
    { id: 'group-adjusted', label: ADJUSTED_BASELINE_USE_LABEL, table: 'includeGroupAdjustedTable' },
    { id: 'group-savings', label: 'Savings', table: 'includeGroupSavingsTable', chart: 'includeGroupSavingsChart' },
    { id: 'group-contribution', label: 'Contribution', table: 'includeGroupContributionTable', chart: 'includeGroupContributionChart' }
  ] }
];

export function performanceContentKeys(row: ContentRow): readonly ContentKey[] {
  return [row.table, row.chart, row.linkedChart].filter(key => key !== undefined);
}

export function performanceContentPresetChanges(preset: PerformanceContentPreset): Partial<Record<ContentKey, boolean>> {
  const changes: Partial<Record<ContentKey, boolean>> = {};
  for (const group of PERFORMANCE_CONTENT_GROUPS) {
    changes[group.key] = group.id !== 'summary' || preset !== 'tables';
    for (const row of group.rows) {
      for (const key of performanceContentKeys(row)) changes[key] = row.table === key ? preset !== 'charts' : preset !== 'tables';
    }
  }
  return changes;
}

export function matchingPerformanceContentPreset(setup: Pick<PerformanceReportSetup, ContentKey>): PerformanceContentPreset | 'custom' {
  return PERFORMANCE_CONTENT_PRESETS.find(preset => Object.entries(performanceContentPresetChanges(preset.id))
    .every(([key, value]) => setup[key as ContentKey] === value))?.id ?? 'custom';
}
