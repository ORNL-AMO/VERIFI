import type { IdbAccount } from '@data/models/idbModels/account';
import type { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import type { EnergyUseGroupEntry } from '@app/v1/data/energy-uses/inventory/energy-use-group.models';
import { reportTypeAvailable } from '@app/v1/reports/catalog/report-availability';
import type { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import type { InventoryFacilityResourceLink } from '@app/v1/shared/inventory/inventory.models';

export interface FacilityPortfolioDestination {
  readonly facilityGuid: string;
  readonly resource: InventoryFacilityResourceLink['kind'];
}

export const FACILITY_PORTFOLIO_RESOURCES = [
  { key: 'energy-uses', label: 'Energy Uses', icon: 'energyUseGroup' },
  { key: 'analysis', label: 'Analysis', icon: 'analysis' },
  { key: 'reports', label: 'Reports', icon: 'reports' }
] as const;

export function buildFacilityPortfolioResources(
  account: Pick<IdbAccount, 'guid' | 'displayEmissions'>,
  facilities: readonly { readonly guid: string }[],
  energyUseGroups: readonly EnergyUseGroupEntry[],
  analyses: readonly { readonly accountId: string; readonly facilityId: string }[],
  reports: readonly IdbFacilityReport[],
  navigation: Pick<WorkspaceNavigationService, 'facilityInventoryLink'>
): ReadonlyMap<string, readonly InventoryFacilityResourceLink[]> {
  const countByFacility = (facilityGuids: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const guid of facilityGuids) counts.set(guid, (counts.get(guid) ?? 0) + 1);
    return counts;
  };
  const counts = {
    'energy-uses': countByFacility(energyUseGroups.map(group => group.facility.guid)),
    analysis: countByFacility(analyses.filter(analysis => analysis.accountId === account.guid).map(analysis => analysis.facilityId)),
    reports: countByFacility(reports.filter(report => report.accountId === account.guid
      && reportTypeAvailable('facility', report.facilityReportType, account.displayEmissions)).map(report => report.facilityId))
  };
  return new Map(facilities.map(({ guid }) => [
    guid, FACILITY_PORTFOLIO_RESOURCES.map(({ key, label, icon }) => ({
      kind: key, label, icon, facilityGuid: guid, ...navigation.facilityInventoryLink(guid, key),
      total: counts[key].get(guid) ?? 0
    }))
  ]));
}
