import { civilMonthIndex } from '../visualizations/visualization-periods';
import type { VisualizationObservation, VisualizationSourceResolution } from '../visualizations/visualization-source-provider';
import { homeUtilityResolved } from './home-utilities';

export interface HomeUtilityMonthIndex {
  readonly units: ReadonlySet<string>;
  readonly months: readonly number[];
  hasMeter(guid: string): boolean;
  read(guid: string, month: number): VisualizationObservation | undefined;
}

/** Index provider rows once while preserving authoritative observations and absence. */
export function indexHomeUtilityMonths(result?: VisualizationSourceResolution): HomeUtilityMonthIndex {
  const resolved = homeUtilityResolved(result);
  const series = new Map(resolved?.series.map(item => [item.resourceGuid, item.id]));
  const rows = new Map(resolved?.data.kind === 'time-series'
    ? resolved.data.rows.map(row => [civilMonthIndex(row.start), row.values]) : []);
  return {
    units: new Set(resolved?.series.map(item => item.unit)),
    months: [...rows.keys()],
    hasMeter: (guid: string) => series.has(guid),
    read(guid: string, month: number) {
      const id = series.get(guid);
      return id ? rows.get(month)?.[id] : undefined;
    }
  };
}
