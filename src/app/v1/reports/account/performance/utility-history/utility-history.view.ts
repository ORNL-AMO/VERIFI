import { PerformanceCell, PerformanceColumn, PerformanceMetric, PerformanceTableRow } from '../performance-report.view';

/** Transpose existing cells and corporate totals without recalculating percentages. */
export function utilityHistoryView(columns: readonly PerformanceColumn[], utilities: readonly PerformanceTableRow[],
  totals: readonly string[], groupByYear: boolean) {
  const metrics = new Map<PerformanceMetric, { metric: PerformanceMetric; label: string; annualChange: boolean }>();
  const years = new Map<number, { label: string; indices: Map<PerformanceMetric, number> }>();
  columns.forEach((column, index) => {
    const annualChange = column.group === 'Annual change';
    if (!metrics.has(column.metric)) metrics.set(column.metric, {
      metric: column.metric, label: annualChange || groupByYear ? column.label : column.group, annualChange
    });
    const year = years.get(column.year) ?? { label: String(column.year), indices: new Map<PerformanceMetric, number>() };
    if (!annualChange) year.label = groupByYear ? column.group : column.label;
    year.indices.set(column.metric, index);
    years.set(column.year, year);
  });
  const headings = [...metrics.values()].filter(metric => !metric.annualChange);
  const changeHeadings = [...metrics.values()].filter(metric => metric.annualChange);
  const cellsFor = (indices: ReadonlyMap<PerformanceMetric, number>, cells: readonly PerformanceCell[],
    headings: readonly { metric: PerformanceMetric }[]) =>
    headings.map(({ metric }): PerformanceCell => {
      const index = indices.get(metric);
      return index === undefined ? { label: '—' } : cells[index] ?? { label: '—' };
    });
  const totalCells = totals.map(label => ({ label }));
  const projectYears = (headings: readonly { metric: PerformanceMetric }[]) => utilities.length ? [...years]
    .filter(([, entry]) => headings.some(heading => entry.indices.has(heading.metric)))
    .sort(([first], [second]) => first - second).map(([year, entry]) => ({
      year, label: entry.label,
      utilities: utilities.map(utility => ({ id: utility.id, name: utility.name, cells: cellsFor(entry.indices, utility.cells, headings) })),
      totals: cellsFor(entry.indices, totalCells, headings)
    })) : [];
  return { metrics: headings, rows: projectYears(headings), changeMetrics: changeHeadings, annualChanges: projectYears(changeHeadings) };
}
