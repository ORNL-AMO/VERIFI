import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import type { InventoryColumnSortValue, InventoryTableSort } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { PredictorInventorySort } from './predictor-inventory.models';

const latestReadingColumn = {
  key: 'latest', label: 'Latest reading', value: (tile: InventoryTile) => tile.predictorSnapshot?.recentReadings[0]?.dateKey
} as const;

export const PREDICTOR_TABLE_COLUMNS = [
  { key: 'name', label: 'Predictor', value: (tile: InventoryTile) => tile.name },
  { key: 'facility', label: 'Facility', value: (tile: InventoryTile) => tile.owner?.label },
  { key: 'type', label: 'Type', value: (tile: InventoryTile) => tile.predictorSnapshot?.typeLabel },
  { key: 'unit', label: 'Unit', value: (tile: InventoryTile) => tile.predictorSnapshot?.unit },
  { key: 'station', label: 'Station', value: (tile: InventoryTile) => tile.stationLink?.label },
  { key: 'first', label: 'First reading', value: (tile: InventoryTile) => tile.predictorSnapshot?.firstReading?.dateKey },
  latestReadingColumn,
  { key: 'status', label: 'Status', value: (tile: InventoryTile) => tile.status.label }
] as const;

export type PredictorTableColumnKey = (typeof PREDICTOR_TABLE_COLUMNS)[number]['key'];
export type PredictorBrowseSort = PredictorInventorySort | InventoryColumnSortValue<PredictorTableColumnKey>;
export const PREDICTOR_LATEST_READING_SORT: InventoryTableSort<PredictorTableColumnKey> = {
  column: latestReadingColumn, direction: 'descending'
};
