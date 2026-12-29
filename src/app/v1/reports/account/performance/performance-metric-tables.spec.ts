import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceColumns, PerformanceColumn, PerformanceTableRow } from './performance-report.view';
import { performanceMetricTables } from './performance-metric-tables';

describe('Performance metric table projection', () => {
  it.each([false, true].flatMap(groupByYear => [false, true].map(fiscal => ({ groupByYear, fiscal }))))(
    'preserves every value, total, unit, fiscal label and shading for groupByYear=$groupByYear, fiscal=$fiscal', ({ groupByYear, fiscal }) => {
      const settings = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
        includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true, groupPerformanceByYear: groupByYear };
      const years = Array.from({ length: 20 }, (_, index) => 2005 + index);
      const columns = performanceColumns(years, settings, fiscal ? 'kgal' : 'MMBtu', fiscal);
      const utility: PerformanceTableRow = { id: 'electricity', name: 'Electricity', cells: columns.map(column => ({
        label: column.year + ':' + column.metric, value: 10,
        ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 30 } : { tone: 'positive' as const, strength: .5 })
      })) };
      const totals = columns.map(column => 'total:' + column.year + ':' + column.metric);
      const before = structuredClone({ columns, utility, totals }), tables = performanceMetricTables(columns, [utility], totals);
      expect(tables.map(table => table.id)).toEqual(['actual', 'adjusted', 'savings', 'contribution']);
      expect(tables.flatMap(table => table.columns).map(column => column.id).sort()).toEqual(columns.map(column => column.id).sort());
      for (const table of tables) {
        expect(table.columns.filter(column => column.group !== 'Annual change').map(column => column.year)).toEqual([...years].reverse());
        for (const [index, column] of table.columns.entries()) {
          const original = columns.indexOf(column);
          expect(table.rows[0].cells[index]).toBe(utility.cells[original]);
          expect(table.totals[index]).toBe(totals[original]);
        }
      }
      expect(tables[0].columns.map(column => groupByYear ? column.group : column.label))
        .toEqual([...years].reverse().map(year => `${fiscal ? 'FY ' : ''}${year}`));
      expect(tables[1].columns[0][groupByYear ? 'label' : 'group']).toBe('Adjusted baseline use (' + (fiscal ? 'kgal' : 'MMBtu') + ')');
      expect(tables[2].columns.map(column => column.metric)).toEqual([...years.map(() => 'savings'), 'changeInSavings']);
      expect(tables[3].columns.map(column => column.metric)).toEqual([...years.map(() => 'contribution'), 'changeInContribution']);
      expect({ columns, utility, totals }).toEqual(before);
    });

  it('keeps only selected metrics, retains annual-change-only tables and handles missing cells without inventing totals', () => {
    const columns: PerformanceColumn[] = [
      { id: 'a', year: 2022, metric: 'actual', label: '2022', group: 'Actual (kgal)' },
      { id: 'b', year: 2023, metric: 'changeInSavings', label: 'Change in Savings', group: 'Annual change' },
      { id: 'c', year: 2023, metric: 'changeInContribution', label: 'Change in Contribution', group: 'Annual change' }
    ];
    const utility: PerformanceTableRow = { id: 'water', name: 'Water', cells: [{ label: '0', value: 0 }, { label: '-2 %', tone: 'negative', strength: .5 }] };
    const tables = performanceMetricTables(columns, [utility], ['0', '']);
    expect(tables.map(table => table.id)).toEqual(['actual', 'savings', 'contribution']);
    expect(tables[0].rows[0].cells[0]).toBe(utility.cells[0]);
    expect(tables[1].rows[0].cells[0]).toBe(utility.cells[1]);
    expect(tables[1].totals).toEqual(['']);
    expect(tables[2].rows[0].cells).toEqual([{ label: '—' }]);
    expect(tables[2].totals).toEqual(['—']);
    expect(performanceMetricTables(columns, [], []).every(table => !table.rows.length)).toBe(true);
    expect(performanceMetricTables([], [utility], [])).toEqual([]);
  });
});
