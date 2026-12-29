import { GroupChartsInput } from './group-charts.view';

export function groupChartsFixture(count = 3): GroupChartsInput {
  const rows = Array.from({ length: count }, (_, index) => {
    const adjusted = (index + 1) * 100, saved = index === 1 ? -20 : 30;
    return { id: `facility-${index}:group`, name: `Facility ${index + 1} (Electricity)`, annualData: [{
      year: 2023, adjusted, actual: adjusted - saved, savings: saved / adjusted * 100,
      contribution: saved / (count * (count + 1) * 50) * 100, changeInSavings: 0, changeInContribution: 0, changeInAdjustedBaseline: 0
    }] };
  });
  const adjusted = rows.reduce((sum, row) => sum + row.annualData[0].adjusted, 0), actual = rows.reduce((sum, row) => sum + row.annualData[0].actual, 0);
  return { rows, totals: [{ year: 2023, adjusted, actual, savings: (adjusted - actual) / adjusted * 100 }],
    reportYear: 2023, fiscal: false, unit: 'MMBtu', metrics: ['savings', 'contribution'] };
}
