import { BetterClimateReportSetup } from '@data/models/overview-report';

export type EmissionsSetupChanges = Partial<Omit<BetterClimateReportSetup, 'initiativeNotes' | 'includedFacilityGroups'>> & {
  readonly includedFacilityGroups?: readonly {
    readonly facilityId: string;
    readonly include?: boolean;
    readonly groups?: readonly { readonly groupId: string; readonly include: boolean }[];
  }[];
};

export const EMISSIONS_BOOLEAN_SETTINGS = [
  'includePortfolioInformation', 'includeAbsoluteEmissions', 'includeGHGEmissionsReductions',
  'includePortfolioEnergyUse', 'includeStationaryEnergyUse', 'includeVehicleEnergyUse',
  'includeFacilitySummaries', 'includeCalculationsForGraphs', 'includeEmissionsInTables',
  'includePercentReductionsInTables', 'includePercentContributionsInTables', 'skipIntermediateYears', 'selectMeterData'
] as const;

/** Explicit edits only; unrelated durable selections survive queued saves. */
export function emissionsSettingsChanges(before: BetterClimateReportSetup, after: BetterClimateReportSetup): EmissionsSetupChanges {
  const changes: EmissionsSetupChanges = {};
  for (const key of EMISSIONS_BOOLEAN_SETTINGS) {
    if (before[key] !== after[key]) changes[key] = after[key];
  }
  if (before.emissionsDisplay !== after.emissionsDisplay) changes.emissionsDisplay = after.emissionsDisplay;
  if (before.numberOfTopPerformers !== after.numberOfTopPerformers) changes.numberOfTopPerformers = after.numberOfTopPerformers;
  const selections = after.includedFacilityGroups.flatMap(facility => {
    const old = before.includedFacilityGroups.find(item => item.facilityId === facility.facilityId);
    const groups = facility.groups.filter(group => old?.groups.find(item => item.groupId === group.groupId)?.include !== group.include);
    const include = old?.include !== facility.include ? facility.include : undefined;
    return groups.length || include !== undefined ? [{ facilityId: facility.facilityId, include, groups }] : [];
  });
  return selections.length ? { ...changes, includedFacilityGroups: selections } : changes;
}

/** Rebase each selection flag, retaining edits made while a save was in flight. */
export function rebaseEmissionsSelections(before: BetterClimateReportSetup, current: BetterClimateReportSetup,
  committed: BetterClimateReportSetup): BetterClimateReportSetup['includedFacilityGroups'] {
  const selections = structuredClone(committed.includedFacilityGroups);
  for (const edit of emissionsSettingsChanges(before, current).includedFacilityGroups ?? []) {
    let facility = selections.find(item => item.facilityId === edit.facilityId);
    if (!facility) { facility = { facilityId: edit.facilityId, include: false, groups: [] }; selections.push(facility); }
    if (edit.include !== undefined) facility.include = edit.include;
    for (const group of edit.groups ?? []) {
      const existing = facility.groups.find(item => item.groupId === group.groupId);
      if (existing) existing.include = group.include;
      else facility.groups.push({ ...group });
    }
  }
  return selections;
}
