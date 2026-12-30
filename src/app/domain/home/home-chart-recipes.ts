import type { HomeBuiltInChartReference } from './home-dashboard';
import { analysisMeasureLabels } from '../visualizations/analysis/facility-analysis-source';
import { createVisualizationDefinition, type AnalysisResultVisualizationSource, type VisualizationDefinition, type VisualizationSeries } from '../visualizations/visualization-definition';

/** Immutable, versioned configurations shared by Home and future explicit quick-create choices. */
export function buildHomeChart(reference: HomeBuiltInChartReference, accountGuid: string):
  | { readonly state: 'ready'; readonly definition: VisualizationDefinition }
  | { readonly state: 'unsupported'; readonly message: string } {
  const use = reference.recipe === 'reporting-energy-actual-calculated';
  const category = use || reference.recipe === 'reporting-energy-rolling' ? 'energy' : reference.recipe === 'reporting-water-rolling' ? 'water' : undefined;
  if (!category || reference.version !== 1)
    return { state: 'unsupported', message: 'This built-in chart recipe or version is unavailable. Its configuration is preserved.' };
  const owner = reference.owner;
  if (owner.kind === 'account' && owner.guid !== accountGuid)
    return { state: 'unsupported', message: 'This built-in chart belongs to another account.' };
  const base = createVisualizationDefinition(use ? 'Actual use vs. adjusted baseline use' : `${category === 'energy' ? 'Energy' : 'Water'} rolling improvement`, accountGuid,
    owner.kind === 'account' ? { kind: 'all' } : { kind: 'fixed', facilityGuids: [owner.guid] }, 'analysis');
  const measures: readonly AnalysisResultVisualizationSource['measure'][] = use ? ['actual', 'calculated'] : ['rolling-improvement'];
  return { state: 'ready', definition: { ...base,
    sources: measures.map<AnalysisResultVisualizationSource>((measure, index) => ({ id: index ? 'reporting-calculated' : 'reporting', kind: 'analysis', mode: 'result', measure, aggregation: 'none',
      reporting: { kind: 'reporting', owner: structuredClone(owner), category } })),
    series: measures.map<VisualizationSeries>((metric, index) => ({ id: metric, sourceId: index ? 'reporting-calculated' : 'reporting', metric, axis: 'left',
      ...(use ? { label: analysisMeasureLabels[metric] } : {}) })),
    chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'line', stack: 'none' }, period: { kind: 'all-history' } } };
}
