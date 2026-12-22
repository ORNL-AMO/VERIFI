import { CostSavingsReportSettings, getCostSavingsReportSettings, YearGroupData } from '@data/models/idbModels/facilityReport';
import { validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { WorkspaceWriteError } from './workspace-commands.models';
import { validCostSavingsRate } from '@domain/reports/cost-savings-report';

export type CostSavingsFlag = { [K in keyof CostSavingsReportSettings]: CostSavingsReportSettings[K] extends boolean ? K : never }[keyof CostSavingsReportSettings];
export type CostSavingsSetupChanges = Partial<Omit<CostSavingsReportSettings, 'endMonth' | 'endYear' | 'isDataComplete'>> & {
  readonly endMonth?: number | null;
  readonly endYear?: number | null;
};

/** Rate maps are cell patches; omitted years/groups and unknown saved settings survive. */
export function mergeCostSavingsSettings(saved: CostSavingsReportSettings, changes: CostSavingsSetupChanges): CostSavingsReportSettings {
  const defaults = getCostSavingsReportSettings();
  const settings = structuredClone({ ...defaults, ...saved });
  settings.groupActualVsAdjustedGraph = saved?.groupActualVsAdjustedGraph ?? saved?.groupActualVsAdjustedTable ?? defaults.groupActualVsAdjustedGraph;
  settings.unitCostTable ??= {};
  settings.groupUnits ??= {};
  settings.calendarizedMetersActualCost ??= {};
  const invalid = () => { throw new WorkspaceWriteError('validation-failed', 'A Cost Savings report setting is invalid.'); };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (key === 'endMonth' || key === 'endYear') {
      if (value !== null && !(key === 'endMonth' ? validSavingsEndMonth(value) : validSavingsEndYear(value))) invalid();
      settings[key] = value === null ? undefined : value as number;
    } else if (key === 'groupUnits') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
      for (const [group, unit] of Object.entries(value)) {
        if (!group || ['__proto__', 'prototype', 'constructor'].includes(group) || typeof unit !== 'string' || !unit.trim()) invalid();
        settings.groupUnits[group] = unit;
      }
    } else if (key === 'unitCostTable' || key === 'calendarizedMetersActualCost') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
      const table: YearGroupData = settings[key] ??= {};
      for (const [year, cells] of Object.entries(value)) {
        if (!validSavingsEndYear(Number(year)) || !cells || typeof cells !== 'object' || Array.isArray(cells)) invalid();
        table[year] ??= {};
        for (const [group, cost] of Object.entries(cells)) {
          if (!group || ['__proto__', 'prototype', 'constructor'].includes(group) || cost !== null && !Number.isFinite(cost)) invalid();
          if (key === 'unitCostTable' && cost !== null && !validCostSavingsRate(cost)) {
            throw new WorkspaceWriteError('validation-failed', 'Enter unit costs with no more than two decimal places.');
          }
          table[year][group] = cost;
        }
      }
    } else {
      if (!Object.hasOwn(defaults, key) || typeof defaults[key] !== 'boolean' || key === 'isDataComplete' || typeof value !== 'boolean') invalid();
      Object.assign(settings, { [key]: value });
    }
  }
  return settings;
}
