import type { InventoryColumnSortValue } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import type { EnergyUseInventorySort } from './energy-use-inventory.models';

export const ENERGY_USE_TABLE_COLUMNS = [
  { key: 'group', label: 'Group', value: (tile: InventoryTile) => tile.name },
  { key: 'facility', label: 'Facility', value: (tile: InventoryTile) => tile.owner?.label },
  { key: 'items', label: 'Energy uses', value: (tile: InventoryTile) => tile.energyUseGroupSnapshot?.items.length ?? 0 },
  { key: 'categories', label: 'Categories', value: (tile: InventoryTile) => tile.energyUseGroupSnapshot?.categories.join(', ') },
  { key: 'sources', label: 'Sources', value: (tile: InventoryTile) => tile.energyUseGroupSnapshot?.sources.join(', ') },
  { key: 'year', label: 'Latest saved year', value: (tile: InventoryTile) => tile.energyUseGroupSnapshot?.years.at(-1) },
  { key: 'meterGroups', label: 'Meter groups', value: (tile: InventoryTile) => tile.energyUseGroupSnapshot?.meterGroups?.map(group => group.label).join(', ') }
] as const;

export type EnergyUseTableColumnKey = (typeof ENERGY_USE_TABLE_COLUMNS)[number]['key'];
export type EnergyUseBrowseSort = EnergyUseInventorySort | InventoryColumnSortValue<EnergyUseTableColumnKey>;

export function isEnergyUseSortPreset(sort: EnergyUseBrowseSort): sort is EnergyUseInventorySort {
  return sort === 'name' || sort === 'facilityName' || sort === 'modified';
}
