import { facilityDetailsView } from './facility-details.view';
import { facilityDetailsFixture } from './facility-details.testing';

describe('Facility details projection', () => {
  it.each([false, true])('transposes existing cells and preserves corporate totals with grouped years=%s', grouped => {
    const fixture = facilityDetailsFixture(grouped), before = structuredClone(fixture);
    const view = facilityDetailsView(fixture.columns, fixture.rows, fixture.totals, 2023, true);
    expect(view.years).toEqual([2021, 2022, 2023]); expect(view.yearLabel(2022)).toBe('FY 2022');
    expect(view.yearlyMetrics.map(item => item.label)).toEqual(['Actual (MMBtu)', 'Adjusted (MMBtu)', 'Savings (%)', 'Contribution (pp)']);
    expect(view.yearlyCells(fixture.rows[0], 2023).map(cell => cell.label)).toEqual(['3023', '2000', '-2 %', '-1 pp']);
    expect(view.yearlyCells(fixture.rows[0], 2021)[2].value).toBe(0);
    expect(view.yearlyCells(fixture.rows[0], 2023)[0]).toBe(fixture.rows[0].cells[8]);
    expect(view.yearlyCells(fixture.rows[0], 2023)[3]).toMatchObject({ tone: 'negative', strength: .3, value: -1 });
    expect(view.annualCells(fixture.rows[0]).map(cell => cell.label)).toEqual(['-1 pp', '-1 pp']);
    expect(view.totals(2022).map(cell => cell.label)).toEqual(['10000', '10000', '2.5 %', '']);
    expect(fixture).toEqual(before);
  });

  it('sorts numeric values with gaps last in either direction and searches without changing totals', () => {
    const fixture = facilityDetailsFixture(), missing = { ...fixture.rows[0], id: 'missing', name: 'Missing', cells: [] };
    const view = facilityDetailsView(fixture.columns, [...fixture.rows, missing], fixture.totals, 2023, false);
    expect(view.yearLabel(2022)).toBe('2022');
    for (const descending of [false, true]) {
      const rows = view.sortRows('', { field: 'savings', descending }, 2022);
      expect(rows.at(-1)?.id).toBe('missing');
      expect(rows[0].id).toBe(descending ? 'plant-2' : 'plant-0');
    }
    expect(view.sortRows('  PLANT 02 ', { field: 'name', descending: false }, 2023).map(row => row.id)).toEqual(['plant-1']);
    expect(view.yearlyCells(missing, 2022).every(cell => cell.label === '—')).toBe(true);
    expect(view.totals(2022)[2].label).toBe('2.5 %');
  });

  it('retains report-year annual change when yearly metrics are excluded', () => {
    const fixture = facilityDetailsFixture(), columns = fixture.columns.slice(-2);
    const rows = fixture.rows.map(row => ({ ...row, cells: row.cells.slice(-2) }));
    const view = facilityDetailsView(columns, rows, ['', ''], 2023, true);
    expect(view.years).toEqual([]); expect(view.yearlyMetrics).toEqual([]);
    expect(view.annualMetrics.map(item => item.label)).toEqual(['Change in Savings (pp)', 'Change in Contribution (pp)']);
    expect(view.annualCells(rows[0])[0].label).toBe('-1 pp');
  });
});
