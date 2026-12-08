import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import type { InventoryColumnSortValue } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { ReportInventoryFilters } from './report-inventory.models';

export const REPORT_TABLE_COLUMNS = [
  { key: 'report', label: 'Report', value: (tile: InventoryTile) => tile.name },
  { key: 'facility', label: 'Owner', value: (tile: InventoryTile) => tile.owner?.label ?? 'Account' },
  { key: 'type', label: 'Type', value: (tile: InventoryTile) => tile.reportSnapshot?.typeLabel },
  { key: 'status', label: 'Setup status', value: (tile: InventoryTile) => tile.reportSnapshot?.setupStatusRank },
  { key: 'modifiedDate', label: 'Last modified', value: (tile: InventoryTile) => tile.reportSnapshot?.modifiedTimestamp }
] as const;

export type ReportTableColumnKey = (typeof REPORT_TABLE_COLUMNS)[number]['key'];
export type ReportBrowseSort = ReportInventoryFilters['sort'] | InventoryColumnSortValue<ReportTableColumnKey>;

export function isReportSortPreset(sort: ReportBrowseSort): sort is ReportInventoryFilters['sort'] {
  return sort === 'account-first' || sort === 'attention' || sort === 'modified' || sort === 'name';
}
