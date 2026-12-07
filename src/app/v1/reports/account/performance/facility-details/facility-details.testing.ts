import { PerformanceColumn, PerformanceMetric, PerformanceTableRow } from '../performance-report.view';

export function facilityDetailsFixture(groupByYear = false, unit = 'MMBtu', count = 3) {
  const labels = { actual: `Actual (${unit})`, adjusted: `Adjusted (${unit})`, savings: 'Savings', contribution: 'Contribution' };
  const columns: PerformanceColumn[] = [2021, 2022, 2023].flatMap(year =>
    (Object.keys(labels) as (keyof typeof labels)[]).map(metric => ({ id: `${metric}-${year}`, metric, year,
      label: groupByYear ? labels[metric] : `FY ${year}`, group: groupByYear ? `FY ${year}` : labels[metric] })));
  columns.push(...(['changeInSavings', 'changeInContribution'] as const).map(metric => ({ id: metric, metric, year: 2023, label: metric, group: 'Annual change' })));
  const value = (metric: PerformanceMetric, year: number, index: number) => metric === 'actual' ? 1000 + index + year :
    metric === 'adjusted' ? 2000 + index : metric === 'savings' ? index * 2 - (year - 2021) : index - (year - 2021) / 2;
  const rows: PerformanceTableRow[] = Array.from({ length: count }, (_, index) => ({ id: `plant-${index}`, name: `Plant ${String(index + 1).padStart(2, '0')}`, state: index % 2 ? 'TN' : 'OH',
    cells: columns.map(column => {
      const number = value(column.metric, column.year, index);
      return { value: number, label: `${number}${['actual', 'adjusted'].includes(column.metric) ? '' : ' %'}`,
        tone: number < 0 ? 'negative' as const : 'positive' as const, strength: .3,
        ...(['actual', 'adjusted'].includes(column.metric) ? { fill: 50 } : {}) };
    }) }));
  return { columns, rows, totals: columns.map(column => ['actual', 'adjusted'].includes(column.metric) ? '10000' : column.metric === 'savings' ? '2.5 %' : '') };
}
