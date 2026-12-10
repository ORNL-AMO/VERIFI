import type { IdbFacility } from '@data/models/idbModels/facility';
import type { IdbFacilityEnergyUseGroup } from '@data/models/idbModels/facilityEnergyUseGroups';
import { buildEnergyUseGroups } from '@app/v1/data/energy-uses/inventory/energy-use-group.models';
import { buildEnergyUseInventory } from '@app/v1/data/energy-uses/inventory/energy-use-inventory.models';
import { facilityEnergyUseGroupRoute } from '@app/v1/routing/workspace-route';
import type { IdbFacilityEnergyUseEquipment } from '@data/models/idbModels/facilityEnergyUseEquipment';
import type { Params } from '@angular/router';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { IdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import type { IdbPredictor } from '@data/models/idbModels/predictor';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { meterSourceIcon } from '@app/v1/data/meters/models';
import { buildWeatherStationIdentities, predictorIcon } from '@app/v1/data/predictors/models';
import type { AccountPortfolioTab } from '@app/v1/routing/workspace-route';
import type { WorkspaceNavigationService } from '../../workspace-navigation.service';
export type ResourceNavGroupId = 'meters' | 'meter-grouping' | 'predictors' | 'energy-uses';

export interface NavigationLink {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly route: readonly string[];
  readonly queryParams?: Params;
  readonly active: boolean;
  readonly outputs?: readonly { readonly guid: string; readonly label: string; readonly icon: IconName }[];
}

export interface ResourceNavGroup extends NavigationLink {
  readonly id: ResourceNavGroupId;
  readonly facilityGuid: string;
  readonly routeActive: boolean;
  readonly childrenId: string;
  readonly childrenLabel: string;
  readonly children: readonly NavigationLink[];
}

const DATA_INVENTORY_ITEMS = {
  facilities: { id: 'facilities', label: 'Facilities', icon: 'facility' },
  meters: { id: 'meters', label: 'Meters', icon: 'meter' },
  predictors: { id: 'predictors', label: 'Predictors', icon: 'predictor' },
  'energy-uses': { id: 'energy-uses', label: 'Energy Uses', icon: 'tools' }
} as const satisfies Record<AccountPortfolioTab, { id: AccountPortfolioTab; label: string; icon: IconName }>;

type DataInventoryNavigation = Pick<WorkspaceNavigationService, 'account' | 'contextFacility' | 'activeSection' | 'activeDetail'
  | 'activePortfolioTab' | 'accountPortfolioRoute' | 'facilityInventoryLink' | 'inventoryScopeQuery'>;

export function dataInventoryLinks(navigation: DataInventoryNavigation) {
  const account = navigation.account();
  if (!account) return [];
  const facility = navigation.contextFacility();
  const detail = navigation.activeSection() === 'data' ? navigation.activeDetail() : '';
  const selected = detail === 'portfolio' ? navigation.activePortfolioTab() || 'facilities' : detail === 'meter-grouping' ? 'meters' : detail;
  return Object.values(DATA_INVENTORY_ITEMS).filter(item => !facility || item.id !== 'facilities').map(item => {
    const destination = facility && item.id !== 'facilities' ? navigation.facilityInventoryLink(facility.guid, item.id) : {
      route: navigation.accountPortfolioRoute(account.guid, item.id), queryParams: item.id === 'facilities' ? {} : navigation.inventoryScopeQuery()
    };
    return { ...item, ...destination, active: detail === 'portfolio' && selected === item.id, selected: selected === item.id };
  });
}

export const ACCOUNT_CUSTOM_DATA_ITEMS: readonly { id: string; label: string; icon: IconName }[] = [
  { id: 'custom-grid-factors', label: 'Grid Factors', icon: 'table' },
  { id: 'custom-fuels', label: 'Fuels', icon: 'fuel' },
  { id: 'custom-gwps', label: 'Global Warming Potentials', icon: 'earth' }
];

export interface ResourceNavRoutes {
  facilityInventoryLink: (facilityGuid: string, resource: 'meters' | 'predictors' | 'energy-uses') => { route: readonly string[]; queryParams?: Params };
  facilityDataToolRoute: (facilityGuid: string, detail: string) => readonly string[];
  facilityMeterRoute: (facilityGuid: string, meterGuid: string, tab: 'settings') => readonly string[];
  facilityMeterGroupRoute: (facilityGuid: string, groupGuid: string, tab: 'monthly-table') => readonly string[];
  facilityPredictorRoute: (facilityGuid: string, predictorGuid: string, tab: 'settings') => readonly string[];
  facilityWeatherPredictorRoute: (facilityGuid: string, key: string) => readonly string[];
}

export interface ResourceNavInput {
  readonly accountGuid: string;
  readonly facility: Readonly<IdbFacility>;
  readonly energyUseGroups: readonly Readonly<IdbFacilityEnergyUseGroup>[];
  readonly activeEnergyUseGroupGuid?: string;
  readonly facilityGuid: string;
  readonly detail: string;
  readonly activeMeterGuid?: string;
  readonly activeGroupGuid?: string;
  readonly energyUses: readonly Readonly<IdbFacilityEnergyUseEquipment>[];
  readonly activeEnergyUseGuid?: string;
  readonly activePredictorGuid?: string;
  readonly activeWeatherKey?: string;
  readonly meters: readonly IdbUtilityMeter[];
  readonly groups: readonly IdbUtilityMeterGroup[];
  readonly predictors: readonly IdbPredictor[];
}

export function buildResourceNavGroups(input: ResourceNavInput, routes: ResourceNavRoutes): readonly ResourceNavGroup[] {
  const { facilityGuid } = input;
  const sorted = (items: readonly NavigationLink[]) => [...items].sort((first, second) => first.label.localeCompare(second.label) || first.id.localeCompare(second.id));
  const meterChildren: NavigationLink[] = input.meters.map(meter => ({
    id: meter.guid, label: meter.name || 'Untitled meter', icon: meterSourceIcon(meter.source),
    route: routes.facilityMeterRoute(facilityGuid, meter.guid, 'settings'), active: input.activeMeterGuid === meter.guid
  }));
  const groupChildren: NavigationLink[] = input.groups.map(group => ({
    id: group.guid, label: group.name || 'Untitled group', icon: 'meterGroupItem',
    route: routes.facilityMeterGroupRoute(facilityGuid, group.guid, 'monthly-table'), active: input.activeGroupGuid === group.guid
  }));
  const standardChildren: NavigationLink[] = input.predictors.filter(predictor => predictor.predictorType !== 'Weather').map(predictor => ({
    id: predictor.guid, label: predictor.name || 'Untitled predictor', icon: predictorIcon(predictor),
    route: routes.facilityPredictorRoute(facilityGuid, predictor.guid, 'settings'), active: input.activePredictorGuid === predictor.guid
  }));
  const weatherChildren: NavigationLink[] = buildWeatherStationIdentities(input.predictors).map(group => ({
    id: group.routeKey, label: group.stationName, icon: 'cloudRain',
    route: routes.facilityWeatherPredictorRoute(facilityGuid, group.routeKey), active: input.activeWeatherKey === group.routeKey,
    outputs: group.predictors.map(predictor => ({ guid: predictor.guid, label: predictor.name || 'Untitled predictor', icon: predictorIcon(predictor) }))
  }));
  const energyUseEntries = buildEnergyUseInventory(input.accountGuid, [input.facility], input.energyUses, input.energyUseGroups);
  const energyUseGroups: NavigationLink[] = buildEnergyUseGroups(input.accountGuid, [input.facility], input.energyUseGroups, energyUseEntries).map(group => {
    return { id: group.guid, label: group.name, icon: 'energyUseGroup', route: facilityEnergyUseGroupRoute(facilityGuid, group.guid),
      active: input.activeEnergyUseGroupGuid === group.guid };
  });
  return [
    {
      ...DATA_INVENTORY_ITEMS.meters, ...routes.facilityInventoryLink(facilityGuid, 'meters'),
      active: input.detail === 'meters' && !input.activeMeterGuid, routeActive: input.detail === 'meters', facilityGuid,
      childrenId: `v1-meter-nav-items-${facilityGuid}`, childrenLabel: 'Meter links', children: sorted(meterChildren)
    },
    {
      id: 'meter-grouping', label: 'Meter Grouping', icon: 'meterGroup', route: routes.facilityDataToolRoute(facilityGuid, 'meter-grouping'),
      active: input.detail === 'meter-grouping' && !input.activeGroupGuid, routeActive: input.detail === 'meter-grouping', facilityGuid,
      childrenId: `v1-meter-group-nav-items-${facilityGuid}`, childrenLabel: 'Meter group links', children: sorted(groupChildren)
    },
    {
      ...DATA_INVENTORY_ITEMS.predictors, ...routes.facilityInventoryLink(facilityGuid, 'predictors'),
      active: input.detail === 'predictors' && !input.activePredictorGuid && !input.activeWeatherKey, routeActive: input.detail === 'predictors', facilityGuid,
      childrenId: `v1-predictor-nav-items-${facilityGuid}`, childrenLabel: 'Predictor links', children: sorted([...standardChildren, ...weatherChildren])
    },
    {
      ...DATA_INVENTORY_ITEMS['energy-uses'], ...routes.facilityInventoryLink(facilityGuid, 'energy-uses'),
      active: input.detail === 'energy-uses' && !input.activeEnergyUseGuid && !input.activeEnergyUseGroupGuid, routeActive: input.detail === 'energy-uses', facilityGuid,
      childrenId: `v1-energy-use-nav-items-${facilityGuid}`, childrenLabel: 'Energy use groups',
      children: sorted(energyUseGroups)
    }
  ];
}
