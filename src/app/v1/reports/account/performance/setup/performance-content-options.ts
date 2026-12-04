import { PerformanceReportSetup } from '@data/models/overview-report';

type ContentKey = Exclude<keyof PerformanceReportSetup, 'analysisItemId' | 'numberOfTopPerformers'>;
interface ContentRow { readonly id: string; readonly label: string; readonly table?: ContentKey; readonly chart?: ContentKey; }
interface ContentGroup { readonly id: string; readonly label: string; readonly key: ContentKey; readonly rows: readonly ContentRow[]; }
export type PerformanceContentPreset = 'all' | 'tables' | 'charts';
export const PERFORMANCE_CONTENT_PRESETS: readonly { id: PerformanceContentPreset; label: string }[] = [
  { id: 'all', label: 'All content' }, { id: 'tables', label: 'Tables only' }, { id: 'charts', label: 'Graphs only' }
];
export const PERFORMANCE_CONTENT_GROUPS: readonly ContentGroup[] = [
  { id: 'summary', label: 'Performance Summary', key: 'includeOverview', rows: [] },
  { id: 'utility', label: 'Utility Performance', key: 'includeUtilityPerformanceDetails', rows: [
    { id: 'utility-details', label: 'Performance details', table: 'includeUtilityTable' },
    { id: 'utility-savings', label: 'Savings trend', chart: 'includeUtilitySavingsChart' },
    { id: 'utility-contribution', label: 'Contribution trend', chart: 'includeUtilityContributionChart' }
  ] },
  { id: 'facility', label: 'Facility Performance', key: 'includeFacilityPerformanceDetails', rows: [
    { id: 'facility-details', label: 'Performance details', table: 'includeFacilityTable' },
    { id: 'facility-savings', label: 'Savings trend', chart: 'includeFacilitySavingsChart' },
    { id: 'facility-contribution', label: 'Contribution trend', chart: 'includeFacilityContributionChart' },
    { id: 'facility-rankings', label: 'Top / low performers', table: 'includeFacilityRankings' }
  ] },
  { id: 'group', label: 'Group Performance', key: 'includeGroupPerformanceDetails', rows: [
    { id: 'group-details', label: 'Performance details', table: 'includeGroupTable' },
    { id: 'group-savings', label: 'Savings trend', chart: 'includeGroupSavingsChart' },
    { id: 'group-contribution', label: 'Contribution trend', chart: 'includeGroupContributionChart' },
    { id: 'group-rankings', label: 'Top / low performers', table: 'includeGroupRankings' }
  ] }
];

export function performanceContentPresetChanges(preset: PerformanceContentPreset): Partial<Record<ContentKey, boolean>> {
  const changes: Partial<Record<ContentKey, boolean>> = {};
  for (const group of PERFORMANCE_CONTENT_GROUPS) {
    changes[group.key] = group.id !== 'summary' || preset !== 'tables';
    for (const row of group.rows) {
      if (row.table) changes[row.table] = preset !== 'charts';
      if (row.chart) changes[row.chart] = preset !== 'tables';
    }
  }
  return changes;
}

export function matchingPerformanceContentPreset(setup: Pick<PerformanceReportSetup, ContentKey>): PerformanceContentPreset | 'custom' {
  return PERFORMANCE_CONTENT_PRESETS.find(preset => Object.entries(performanceContentPresetChanges(preset.id))
    .every(([key, value]) => setup[key as ContentKey] === value))?.id ?? 'custom';
}
