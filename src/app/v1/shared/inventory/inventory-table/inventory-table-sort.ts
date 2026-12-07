import type { InventoryTile } from '../inventory.models';

export type InventorySortDirection = 'ascending' | 'descending';
export type InventoryColumnSortValue<Key extends string> = `${Key}:${InventorySortDirection}`;

export interface InventoryTableHeader<Key extends string> {
  readonly key: Key;
  readonly label: string;
}

export interface InventoryTableColumn<Key extends string> extends InventoryTableHeader<Key> {
  readonly value: (tile: InventoryTile) => string | undefined;
}

export interface InventoryTableSort<Key extends string> {
  readonly column: InventoryTableColumn<Key>;
  readonly direction: InventorySortDirection;
}

export function inventoryColumnSort<Key extends string>(value: string, columns: readonly InventoryTableColumn<Key>[]) {
  const column = columns.find(({ key }) => value === `${key}:ascending` || value === `${key}:descending`);
  if (!column) return undefined;
  const direction: InventorySortDirection = value.endsWith(':ascending') ? 'ascending' : 'descending';
  return { column, direction, value };
}

export function nextInventoryColumnSort<Key extends string>(key: Key, current?: InventoryTableSort<Key>): InventoryColumnSortValue<Key> {
  const direction = current?.column.key === key && current.direction === 'ascending' ? 'descending' : 'ascending';
  return `${key}:${direction}`;
}

export function orderInventoryTable<Key extends string>(tiles: readonly InventoryTile[], { column, direction }: InventoryTableSort<Key>): InventoryTile[] {
  return [...tiles].sort((a, b) => {
    const first = column.value(a);
    const second = column.value(b);
    if (!first || !second) return Number(!first) - Number(!second);
    return first.localeCompare(second) * (direction === 'ascending' ? 1 : -1);
  });
}
