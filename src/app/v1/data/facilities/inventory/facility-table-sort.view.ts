import type { InventoryColumnSortValue } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { InventoryFacilityResourceLink, InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import { FACILITY_STATUS_RANK, type FacilitySort } from './facility-inventory.view';
import { FACILITY_PORTFOLIO_RESOURCES } from './facility-portfolio-resources.view';

export const FACILITY_TABLE_RESOURCES = [
  { key: 'meters', label: 'Meters' },
  { key: 'predictors', label: 'Predictors' },
  ...FACILITY_PORTFOLIO_RESOURCES
] as const;

export function facilityTableResource(tile: InventoryTile, kind: InventoryFacilityResourceLink['kind']): InventoryFacilityResourceLink | undefined {
  return tile.facilitySnapshot?.resources.find(resource => resource.kind === kind)
    ?? tile.facilityPortfolioResources?.find(resource => resource.kind === kind);
}

export const FACILITY_TABLE_COLUMNS = [
  { key: 'name', label: 'Facility', value: (tile: InventoryTile) => tile.name },
  { key: 'location', label: 'Location', value: (tile: InventoryTile) => tile.location },
  ...FACILITY_TABLE_RESOURCES.map(column => ({
    ...column, value: (tile: InventoryTile) => facilityTableResource(tile, column.key)?.total
  })),
  { key: 'status', label: 'Status', value: (tile: InventoryTile) => FACILITY_STATUS_RANK[tile.status.tone] }
] as const;

export type FacilityTableColumnKey = (typeof FACILITY_TABLE_COLUMNS)[number]['key'];
export type FacilityBrowseSort = FacilitySort | InventoryColumnSortValue<FacilityTableColumnKey>;

export function isFacilitySortPreset(sort: FacilityBrowseSort): sort is FacilitySort {
  return sort === 'defined' || sort === 'facilityName' || sort === 'attention' || sort === 'modified';
}
