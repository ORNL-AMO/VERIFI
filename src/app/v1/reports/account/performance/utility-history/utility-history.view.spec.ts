import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceColumns, PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { utilityHistoryView } from './utility-history.view';

describe('Utility history transposition', () => {
  it.each([false, true].flatMap(groupByYear => [false, true].map(fiscal => ({ groupByYear, fiscal }))))(
    'keeps values, units, fiscal labels and shading for groupByYear=$groupByYear, fiscal=$fiscal', ({ groupByYear, fiscal }) => {
      const settings = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
        includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true, groupPerformanceByYear: groupByYear };
      const columns = performanceColumns([2022, 2023], settings, 'MMBtu', fiscal);
      const utility: PerformanceTableRow = { id: 'electricity', name: 'Electricity', cells: columns.map(column => ({
        label: `${column.year}:${column.metric}`, value: 10,
        ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 30 } : { tone: 'positive' as const, strength: .5 })
      })) };
      const totals = columns.map(column => `total:${column.year}:${column.metric}`);
      const other = { ...utility, id: 'gas', name: 'Natural Gas', cells: utility.cells.map(cell => ({ ...cell, label: `gas:${cell.label}` })) };
      const before = structuredClone([utility, other]), view = utilityHistoryView(columns, [utility, other], totals, groupByYear);
      expect(view.metrics.map(metric => metric.label)).toEqual(['Actual (MMBtu)', 'Adjusted (MMBtu)', 'Savings', 'Contribution']);
      expect(view.rows.map(row => row.label)).toEqual(fiscal ? ['FY 2022', 'FY 2023'] : ['2022', '2023']);
      for (const row of view.rows) for (const [index, metric] of view.metrics.entries()) {
        const original = columns.findIndex(column => column.year === row.year && column.metric === metric.metric);
        expect(row.utilities[0].cells[index]).toEqual(original < 0 ? { label: '—' } : utility.cells[original]);
        expect(row.utilities[1].cells[index]).toEqual(original < 0 ? { label: '—' } : other.cells[original]);
        expect(row.totals[index].label).toBe(original < 0 ? '—' : totals[original]);
        if (original >= 0) expect(row.utilities[0].cells[index]).toBe(utility.cells[original]);
      }
      expect(view.changeMetrics.map(metric => metric.label)).toEqual(['Change in Savings', 'Change in Contribution']);
      expect(view.annualChanges).toHaveLength(1);
      const change = view.annualChanges[0];
      expect(change.label).toBe(fiscal ? 'FY 2023' : '2023');
      for (const [index, metric] of view.changeMetrics.entries()) {
        const original = columns.findIndex(column => column.year === change.year && column.metric === metric.metric);
        expect(change.utilities[0].cells[index]).toBe(utility.cells[original]);
        expect(change.utilities[1].cells[index]).toBe(other.cells[original]);
        expect(change.totals[index].label).toBe(totals[original]);
      }
      expect([utility, other]).toEqual(before);
    });

  it('keeps enabled metrics only and represents a missing year/metric combination as unavailable', () => {
    const columns: PerformanceColumn[] = [
      { id: 'a', year: 2022, metric: 'actual', label: '2022', group: 'Actual (kgal)' },
      { id: 'b', year: 2023, metric: 'savings', label: '2023', group: 'Savings' },
      { id: 'c', year: 2023, metric: 'changeInSavings', label: 'Change in Savings', group: 'Annual change' }
    ];
    const utility = { id: 'water', name: 'Water', cells: [{ label: '100' }, { label: '5 %' }, { label: '2 %' }] };
    const view = utilityHistoryView(columns, [utility], ['200', '4 %', '1 %'], false);
    expect(view.metrics.map(metric => metric.label)).toEqual(['Actual (kgal)', 'Savings']);
    expect(view.rows.map(row => row.utilities[0].cells.map(cell => cell.label))).toEqual([['100', '—'], ['—', '5 %']]);
    expect(view.rows[1].totals.map(cell => cell.label)).toEqual(['—', '4 %']);
    expect(view.annualChanges[0].utilities[0].cells[0]).toBe(utility.cells[2]);
    expect(view.annualChanges[0].totals[0].label).toBe('1 %');
    expect(utilityHistoryView(columns, [], [], false).rows).toEqual([]);
    const changesOnly = utilityHistoryView(columns.slice(2), [{ ...utility, cells: utility.cells.slice(2) }], ['1 %'], false);
    expect(changesOnly.metrics).toEqual([]);
    expect(changesOnly.rows).toEqual([]);
    expect(changesOnly.changeMetrics.map(metric => metric.label)).toEqual(['Change in Savings']);
    expect(changesOnly.annualChanges[0].utilities[0].cells[0].label).toBe('2 %');
    expect(utilityHistoryView([], [utility], [], false)).toEqual({ metrics: [], rows: [], changeMetrics: [], annualChanges: [] });
  });
});
