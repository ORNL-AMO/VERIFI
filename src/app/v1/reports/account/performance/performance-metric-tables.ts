import { PerformanceColumn, PerformanceMetric, PerformanceTableRow, performanceMetricLabel } from './performance-report.view';

const TABLES: readonly { id: string; title: string; metrics: readonly PerformanceMetric[] }[] = [
  { id: 'actual', title: 'Actual', metrics: ['actual'] },
  { id: 'adjusted', title: 'Adjusted', metrics: ['adjusted'] },
  { id: 'savings', title: 'Savings', metrics: ['savings', 'changeInSavings'] },
  { id: 'contribution', title: 'Contribution', metrics: ['contribution', 'changeInContribution'] }
];

const usesPoints = (metric: PerformanceMetric | undefined) =>
  metric === 'contribution' || metric === 'changeInSavings' || metric === 'changeInContribution';
const pointsLabel = (label: string) => label.replace(/\s*%$/, ' pp');

/** Split projected values, optionally labeling contributions and rate differences in percentage points. */
export function performanceMetricTables(columns: readonly PerformanceColumn[], rows: readonly PerformanceTableRow[],
  totals: readonly string[], percentagePoints = false) {
  if (percentagePoints) {
    rows = rows.map(row => ({ ...row, cells: row.cells.map((cell, index) =>
      usesPoints(columns[index]?.metric) ? { ...cell, label: pointsLabel(cell.label) } : cell) }));
    totals = totals.map((label, index) => usesPoints(columns[index]?.metric) ? pointsLabel(label) : label);
    columns = columns.map(column => {
      if (!usesPoints(column.metric)) return column;
      const metric = performanceMetricLabel(column.metric), label = metric + ' (pp)';
      return column.group === 'Annual change' || column.label.startsWith(metric)
        ? { ...column, label } : { ...column, group: label };
    });
  }
  return TABLES.flatMap(table => {
    const indices = columns.flatMap((column, index) => table.metrics.includes(column.metric) ? [index] : []);
    if (!indices.length) return [];
    return [{ id: table.id, title: table.title,
      columns: indices.map(index => columns[index]),
      rows: rows.map(row => ({ ...row, cells: indices.map(index => row.cells[index] ?? { label: '—' }) })),
      totals: indices.map(index => totals[index] ?? '—')
    }];
  });
}

export type PerformanceMetricTable = ReturnType<typeof performanceMetricTables>[number];
