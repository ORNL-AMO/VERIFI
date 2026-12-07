import { PerformanceCell, PerformanceColumn, PerformanceMetric, PerformanceTableRow, performanceMetricLabel } from '../performance-report.view';

export interface FacilityDetailsSort {
  readonly field: 'name' | 'state' | PerformanceMetric;
  readonly descending: boolean;
}

const ANNUAL_METRICS: readonly PerformanceMetric[] = ['changeInSavings', 'changeInContribution'];
const unavailable: PerformanceCell = { label: '—' };

/** Reuse the report's projected cells; percentages and corporate totals are never aggregated here. */
export function facilityDetailsView(columns: readonly PerformanceColumn[], rows: readonly PerformanceTableRow[],
  totals: readonly string[], reportYear: number, fiscal: boolean) {
  const metrics = [...new Set(columns.map(column => column.metric))];
  const heading = (metric: PerformanceMetric) => {
    const column = columns.find(item => item.metric === metric)!;
    const label = performanceMetricLabel(metric);
    const unit = metric === 'savings' ? ' (%)' : metric === 'contribution' || ANNUAL_METRICS.includes(metric) ? ' (pp)' : '';
    return { metric, label: metric === 'actual' || metric === 'adjusted'
      ? (column.label.startsWith(label) ? column.label : column.group) : label + unit };
  };
  const yearlyMetrics = metrics.filter(metric => !ANNUAL_METRICS.includes(metric)).map(heading);
  const annualMetrics = metrics.filter(metric => ANNUAL_METRICS.includes(metric)).map(heading);
  const indices = new Map(columns.map((column, index) => [`${column.year}:${column.metric}`, index]));
  const cell = (cells: readonly PerformanceCell[], year: number, metric: PerformanceMetric): PerformanceCell => {
    const index = indices.get(`${year}:${metric}`);
    const value = index === undefined ? unavailable : cells[index] ?? unavailable;
    return metric === 'contribution' || ANNUAL_METRICS.includes(metric)
      ? { ...value, label: value.label.replace(/\s*%$/, ' pp') } : value;
  };
  const cellsFor = (cells: readonly PerformanceCell[], year: number, headings: readonly { metric: PerformanceMetric }[]) =>
    headings.map(({ metric }) => cell(cells, year, metric));
  const yearLabel = (year: number) => `${fiscal ? 'FY ' : ''}${year}`;
  return {
    yearlyMetrics, annualMetrics, yearLabel,
    years: [...new Set(columns.filter(column => !ANNUAL_METRICS.includes(column.metric)).map(column => column.year))].sort((a, b) => a - b),
    yearlyCells: (row: PerformanceTableRow, year: number) => cellsFor(row.cells, year, yearlyMetrics),
    annualCells: (row: PerformanceTableRow) => cellsFor(row.cells, reportYear, annualMetrics),
    totals: (year: number) => cellsFor(totals.map(label => ({ label })), year, yearlyMetrics),
    sortRows: (search: string, sort: FacilityDetailsSort, year: number) => rows
      .filter(row => row.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
      .sort((first, second) => {
        const field = sort.field;
        const value = (row: PerformanceTableRow) => field === 'name' || field === 'state' ? row[field] :
          cell(row.cells, ANNUAL_METRICS.includes(field) ? reportYear : year, field).value;
        const a = value(first), b = value(second);
        const valid = (entry: string | number | undefined) => typeof entry === 'string' ? !!entry.trim() : Number.isFinite(entry);
        if (!valid(a) || !valid(b)) return Number(valid(b)) - Number(valid(a)) || first.name.localeCompare(second.name) || first.id.localeCompare(second.id);
        const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
        return (sort.descending ? -order : order) || first.name.localeCompare(second.name) || first.id.localeCompare(second.id);
      })
  };
}
