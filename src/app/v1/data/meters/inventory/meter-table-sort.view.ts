import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import type { InventoryColumnSortValue } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { MeterInventorySort } from './meter-inventory.view';

export const METER_TABLE_COLUMNS = [
  { key: 'name', label: 'Meter', value: (tile: InventoryTile) => tile.name },
  { key: 'facility', label: 'Facility', value: (tile: InventoryTile) => tile.owner?.label },
  { key: 'source', label: 'Source', value: (tile: InventoryTile) => tile.chip },
  { key: 'group', label: 'Meter group', value: (tile: InventoryTile) => tile.meterSnapshot?.group.value },
  { key: 'first', label: 'First reading', value: (tile: InventoryTile) => tile.meterSnapshot?.firstReading?.dateKey },
  { key: 'latest', label: 'Latest reading', value: (tile: InventoryTile) => tile.meterSnapshot?.recentReadings[0]?.dateKey },
  { key: 'status', label: 'Status', value: (tile: InventoryTile) => tile.status.label }
] as const;
type MeterTableColumn = (typeof METER_TABLE_COLUMNS)[number];
export type MeterTableColumnKey = MeterTableColumn['key'];
export type MeterBrowseSort = MeterInventorySort | InventoryColumnSortValue<MeterTableColumnKey>;

export function isMeterSortPreset(sort: MeterBrowseSort): sort is MeterInventorySort {
  return sort === 'attention' || sort === 'facilityName' || sort === 'latestReading';
}
