import type { AnalysisCategory } from '@data/models/analysis';
export type AnalysisNavItem = {
  readonly guid: string;
  readonly label: string;
  readonly icon: 'energy' | 'droplet' | 'accountAnalysis';
  readonly route: readonly string[];
  readonly expanded: boolean;
};

export type AnalysisNavGroup = {
  readonly id: 'active' | 'exploratory';
  readonly label: string;
  readonly items: readonly AnalysisNavItem[];
};


export function buildAnalysisNavGroups(
  source: readonly { guid: string; name: string; analysisCategory: AnalysisCategory }[],
  selection: { selectedEnergyAnalysisId?: string; selectedWaterAnalysisId?: string },
  activeAnalysisGuid: string | undefined,
  route: (guid: string) => readonly string[],
  scope: 'account' | 'facility' = 'facility'
): readonly AnalysisNavGroup[] {
  const analyses = source.map(analysis => ({
    guid: analysis.guid, label: analysis.name || 'Untitled analysis', category: analysis.analysisCategory,
    icon: scope === 'account' ? 'accountAnalysis' as const : analysis.analysisCategory === 'water' ? 'droplet' as const : 'energy' as const,
    route: route(analysis.guid), expanded: analysis.guid === activeAnalysisGuid
  }));
  const active = [
    analyses.find(item => item.category === 'energy' && item.guid === selection.selectedEnergyAnalysisId),
    analyses.find(item => item.category === 'water' && item.guid === selection.selectedWaterAnalysisId)
  ].filter((item): item is NonNullable<typeof item> => !!item);
  const activeGuids = new Set(active.map(item => item.guid));
  const exploratory = analyses
    .filter(item => (item.category === 'energy' || item.category === 'water') && !activeGuids.has(item.guid))
    .sort((first, second) => first.category.localeCompare(second.category)
      || first.label.localeCompare(second.label) || first.guid.localeCompare(second.guid));
  const groups: AnalysisNavGroup[] = [
    { id: 'active', label: 'Active for Reporting', items: active },
    { id: 'exploratory', label: 'Exploratory Analyses', items: exploratory }
  ];
  return groups.filter(group => group.items.length > 0);
}
