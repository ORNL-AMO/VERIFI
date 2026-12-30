import { performanceMetricTables } from './performance-metric-tables';
import { facilityDetailsFixture } from './facility-details/facility-details.testing';

describe('Performance metric tables with percentage points', () => {
  it.each([false, true])('preserves cells, fiscal years and corporate totals with grouped years=%s', grouped => {
    const fixture = facilityDetailsFixture(grouped), before = structuredClone(fixture);
    const tables = performanceMetricTables(fixture.columns, fixture.rows, fixture.totals, true);
    expect(tables.map(table => table.id)).toEqual(['actual', 'adjusted', 'savings', 'contribution']);
    expect(tables.flatMap(table => table.columns).map(column => column.id).sort()).toEqual(fixture.columns.map(column => column.id).sort());
    for (const table of tables) for (const [index, column] of table.columns.entries()) {
      const original = fixture.columns.findIndex(item => item.id === column.id);
      for (const [rowIndex, row] of table.rows.entries()) {
        expect(row.cells[index].value).toBe(fixture.rows[rowIndex].cells[original].value);
        expect(row.cells[index].tone).toBe(fixture.rows[rowIndex].cells[original].tone);
        expect(row.cells[index].strength).toBe(fixture.rows[rowIndex].cells[original].strength);
        expect(row.cells[index].fill).toBe(fixture.rows[rowIndex].cells[original].fill);
      }
      expect(table.totals[index]).toBe(fixture.totals[original]);
    }
    expect(tables[0].columns.map(column => grouped ? column.group : column.label)).toEqual(['FY 2023', 'FY 2022', 'FY 2021']);
    expect(tables[0].rows[0].cells[0]).toBe(fixture.rows[0].cells[8]);
    expect(tables[2].rows[0].cells.map(cell => cell.label)).toEqual(['-2 %', '-1 %', '0 %', '-1 pp']);
    expect(tables[3].rows[0].cells.map(cell => cell.label)).toEqual(['-1 pp', '-0.5 pp', '0 pp', '-1 pp']);
    expect(tables[3].columns[0][grouped ? 'label' : 'group']).toBe('Contribution (pp)');
    expect(fixture).toEqual(before);
  });

  it('retains annual-change-only tables, unavailable values and caller-supplied blank totals', () => {
    const fixture = facilityDetailsFixture(), columns = fixture.columns.slice(-2);
    const rows = fixture.rows.map(row => ({ ...row, cells: row.cells.slice(-2) }));
    const tables = performanceMetricTables(columns, [...rows, { id: 'missing', name: 'Missing', cells: [] }], ['', ''], true);
    expect(tables.map(table => table.id)).toEqual(['savings', 'contribution']);
    expect(tables[0].rows[0].cells[0].label).toBe('-1 pp');
    expect(tables[0].rows.at(-1)!.cells[0].label).toBe('—');
    expect(tables[0].totals).toEqual(['']);
    expect(tables[1].columns[0].label).toBe('Change in Contribution (pp)');
    expect(performanceMetricTables([], rows, [], true)).toEqual([]);
  });
});
