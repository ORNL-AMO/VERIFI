/** Keep leading identifying columns on every band without changing data-column order. */
export function tableColumnBands(columnCount: number, maximumColumns: number, repeatLeadingColumns = 1): readonly (readonly number[])[] {
  if (columnCount <= maximumColumns) return [Array.from({ length: columnCount }, (_, index) => index)];
  const repeated = Math.min(maximumColumns - 1, Math.max(1, Math.floor(repeatLeadingColumns) || 1));
  const identifiers = Array.from({ length: repeated }, (_, index) => index);
  const bands: number[][] = [];
  for (let start = repeated; start < columnCount; start += maximumColumns - repeated) {
    bands.push([...identifiers, ...Array.from({ length: Math.min(maximumColumns - repeated, columnCount - start) }, (_, index) => start + index)]);
  }
  return bands;
}

/** Retain grouped headers when a column band intersects only part of a group. */
export function projectTableHeaders<T extends { content: string }>(headers: readonly (string | T)[], columns: readonly number[],
  span: (cell: T) => number, resize: (cell: T, count: number) => T): (string | T)[] {
  const selected = new Set(columns);
  let offset = 0;
  return headers.flatMap(cell => {
    const width = typeof cell === 'string' ? 1 : Math.max(1, span(cell));
    const count = Array.from({ length: width }, (_, index) => offset + index).filter(index => selected.has(index)).length;
    offset += width;
    return count ? [typeof cell === 'string' ? cell : resize(cell, count)] : [];
  });
}
