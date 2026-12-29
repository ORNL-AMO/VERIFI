import type { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import type { GuidPair } from './status-warning-dismissal-remap';

export function remapCostSavingsBackupGroups(report: IdbFacilityReport, groups: readonly GuidPair[]): void {
  const settings = report.costSavingsReportSettings;
  if (!settings) return;
  const mapped = new Map(groups.map(pair => [pair.oldId, pair.newId]));
  const remap = <T>(values: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(values).map(([group, value]) => [mapped.get(group) ?? group, value]));
  if (settings.groupUnits) settings.groupUnits = remap(settings.groupUnits);
  for (const key of ['unitCostTable', 'calendarizedMetersActualCost'] as const) {
    if (settings[key]) settings[key] = Object.fromEntries(Object.entries(settings[key]).map(([year, cells]) => [year, remap(cells)]));
  }
}
