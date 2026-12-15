import { BetterClimateReportSetup } from '@data/models/overview-report';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { EmissionsSetupChanges, EMISSIONS_BOOLEAN_SETTINGS } from './emissions-report-setup.models';
import { WorkspaceWriteError } from './workspace-commands.models';
import { getEmissionsReportSetup } from '@data/models/idbModels/accountReport';

export function mergeEmissionsReportSettings(saved: BetterClimateReportSetup, changes: EmissionsSetupChanges,
  facilities: readonly IdbFacility[], groups: readonly IdbUtilityMeterGroup[]): BetterClimateReportSetup {
  const invalid = () => new WorkspaceWriteError('validation-failed', 'An Emissions report setting or selection is no longer available.');
  const result = structuredClone({ ...getEmissionsReportSetup(), ...saved });
  const booleanKeys: readonly string[] = EMISSIONS_BOOLEAN_SETTINGS;
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || key === 'includedFacilityGroups') continue;
    const valid = booleanKeys.includes(key) ? typeof value === 'boolean'
      : key === 'emissionsDisplay' ? value === 'market' || value === 'location'
      : key === 'numberOfTopPerformers' && Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10;
    if (!valid) throw invalid();
    Object.assign(result, { [key]: value });
  }
  for (const edit of changes.includedFacilityGroups ?? []) {
    if (!facilities.some(item => item.guid === edit.facilityId)
      || (edit.include !== undefined && typeof edit.include !== 'boolean')) throw invalid();
    let facility = result.includedFacilityGroups.find(item => item.facilityId === edit.facilityId);
    if (!facility) {
      facility = { facilityId: edit.facilityId, include: false, groups: [] };
      result.includedFacilityGroups.push(facility);
    }
    if (edit.include !== undefined) facility.include = edit.include;
    for (const group of edit.groups ?? []) {
      if (typeof group.include !== 'boolean' || !groups.some(item => item.guid === group.groupId && item.facilityId === edit.facilityId)) throw invalid();
      const existing = facility.groups.find(item => item.groupId === group.groupId);
      if (existing) existing.include = group.include;
      else facility.groups.push({ ...group });
    }
  }
  return result;
}
