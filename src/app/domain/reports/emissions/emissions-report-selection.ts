import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { BetterClimateReportSetup } from '@data/models/overview-report';

export function resolveEmissionsSelection(accountGuid: string,
  settings: Pick<BetterClimateReportSetup, 'selectMeterData' | 'includedFacilityGroups'>,
  facilities: readonly IdbFacility[], groups: readonly IdbUtilityMeterGroup[], meters: readonly IdbUtilityMeter[]) {
  const ownedFacilities = facilities.filter(item => item.accountId === accountGuid);
  const selectedFacilities = ownedFacilities.filter(facility => !settings.selectMeterData
    || settings.includedFacilityGroups?.some(item => item.facilityId === facility.guid && item.include));
  const facilityIds = new Set(selectedFacilities.map(item => item.guid));
  const groupIds = new Set(groups.filter(group => group.accountId === accountGuid && facilityIds.has(group.facilityId)
    && settings.includedFacilityGroups?.some(facility => facility.facilityId === group.facilityId && facility.include
      && facility.groups?.some(item => item.groupId === group.guid && item.include)))
    .map(group => group.guid));
  const selectedMeters = meters.filter(meter => meter.accountId === accountGuid && facilityIds.has(meter.facilityId)
    && (!settings.selectMeterData || (groupIds.has(meter.groupId)
      && groups.some(group => group.guid === meter.groupId && group.facilityId === meter.facilityId))));
  return { facilities: selectedFacilities, meters: [...new Map(selectedMeters.map(meter => [meter.guid, meter])).values()] };
}

export function validEmissionsYear(year: number | null | undefined): boolean {
  return Number.isInteger(year) && year >= 1800 && year <= 9999;
}

export function validEmissionsPeriod(baselineYear: number | null | undefined, reportYear: number | null | undefined): boolean {
  return validEmissionsYear(baselineYear) && validEmissionsYear(reportYear) && baselineYear <= reportYear;
}
