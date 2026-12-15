import type { InventoryColumnSortValue } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import type { InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import type { AnalysisInventorySort } from './analysis-inventory.models';

const statusRank = { danger: 0, warning: 1, neutral: 2, success: 3 } as const;

export const ANALYSIS_TABLE_COLUMNS = [
  { key: 'analysis', label: 'Analysis', value: (tile: InventoryTile) => tile.name },
  { key: 'facility', label: 'Owner', value: (tile: InventoryTile) => tile.owner?.label ?? 'Account' },
  { key: 'category', label: 'Category', value: (tile: InventoryTile) => tile.chip },
  { key: 'baselineYear', label: 'Baseline year', value: (tile: InventoryTile) => tile.analysisSnapshot?.baselineYear },
  { key: 'status', label: 'Status', value: (tile: InventoryTile) => statusRank[tile.status.tone] * 2 + Number(!tile.analysisSnapshot?.active) },
  { key: 'updated', label: 'Last modified', value: (tile: InventoryTile) => tile.analysisSnapshot?.modifiedTimestamp }
] as const;

export type AnalysisTableColumnKey = (typeof ANALYSIS_TABLE_COLUMNS)[number]['key'];
export type AnalysisBrowseSort = AnalysisInventorySort | InventoryColumnSortValue<AnalysisTableColumnKey>;

export function isAnalysisSortPreset(sort: AnalysisBrowseSort): sort is AnalysisInventorySort {
  return sort === 'account-first' || sort === 'attention' || sort === 'modified' || sort === 'name' || sort === 'baseline';
}
