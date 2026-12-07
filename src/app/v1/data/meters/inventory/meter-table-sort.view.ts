import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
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
type MeterSortDirection = 'ascending' | 'descending';
export type MeterBrowseSort = MeterInventorySort | `${MeterTableColumnKey}:${MeterSortDirection}`;

export function isMeterSortPreset(sort: MeterBrowseSort): sort is MeterInventorySort {
  return sort === 'attention' || sort === 'facilityName' || sort === 'latestReading';
}

export function meterColumnSort(sort: MeterBrowseSort) {
  if (isMeterSortPreset(sort)) return undefined;
  const column = METER_TABLE_COLUMNS.find(({ key }) => sort === `${key}:ascending` || sort === `${key}:descending`);
  const direction: MeterSortDirection = sort.endsWith(':ascending') ? 'ascending' : 'descending';
  return column ? { column, direction, value: sort } : undefined;
}

export function orderMeterTable(tiles: readonly InventoryTile[], column: MeterTableColumn, direction: MeterSortDirection): InventoryTile[] {
  return [...tiles].sort((a, b) => {
    const first = column.value(a);
    const second = column.value(b);
    if (!first || !second) return Number(!first) - Number(!second);
    return first.localeCompare(second) * (direction === 'ascending' ? 1 : -1);
  });
}
