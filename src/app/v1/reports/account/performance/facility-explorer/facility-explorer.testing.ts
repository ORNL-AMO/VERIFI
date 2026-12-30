import { performanceSummaryResult } from '../testing/performance-summary-fixture';
import { FacilityExplorerInput } from './facility-explorer.view';

export function facilityExplorerFixture(count = 18, fiscal = false): FacilityExplorerInput {
  const source = performanceSummaryResult().annualFacilityData[0].annualData[0];
  const rows = Array.from({ length: count }, (_, index) => ({ id: `facility-${index}`, name: `Plant ${String(index + 1).padStart(2, '0')}`,
    annualData: [2022, 2023].map(year => {
      const savings = year === 2022 ? 20 - index : index > 0 && index % 3 === 0 ? -index : index;
      return { ...source, year, actual: 100 - savings, adjusted: 100, savings, contribution: savings / count };
    }) }));
  const corporate = (year: number) => rows.reduce((sum, row) => sum + row.annualData.find(annual => annual.year === year)!.contribution, 0);
  return { rows, annualTotals: [2022, 2023].map(year => ({ year,
    savings: corporate(year), contribution: corporate(year),
    changeInSavings: year === 2022 ? 0 : corporate(year) - corporate(2022),
    changeInContribution: year === 2022 ? 0 : corporate(year) - corporate(2022) })),
    reportYear: 2023, fiscal, metrics: ['savings', 'contribution'] };
}
