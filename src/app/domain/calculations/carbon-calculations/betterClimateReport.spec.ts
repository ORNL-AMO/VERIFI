import { emissionsReportSummary, emissionsWithSteamFixture, legacyEmissionsReport } from '@domain/reports/emissions/testing/emissions-report-fixtures';

describe('Legacy BetterClimateReport', () => {
  it.each((['market', 'location'] as const).flatMap(basis => [false, true].map(fiscal => ({ basis, fiscal }))))(
    'keeps canonical emissions across account display units ($basis, fiscal=$fiscal)', ({ basis, fiscal }) => {
      const snapshot = emissionsWithSteamFixture();
      snapshot.accountReports[0].betterClimateReportSetup.emissionsDisplay = basis;
      if (fiscal) {
        Object.assign(snapshot.account, { fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: true });
      }
      const expected = emissionsReportSummary(snapshot);
      for (const unit of ['MMBtu', 'GJ', 'kWh']) {
        snapshot.account.energyUnit = unit;
        const actual = legacyEmissionsReport(snapshot);
        const actualYears = [...actual.portfolioYearDetails, ...actual.annualFacilitiesSummaries.flatMap(item => item.betterClimateYearDetails)];
        const expectedYears = [...expected.portfolioYearDetails, ...expected.annualFacilitiesSummaries.flatMap(item => item.betterClimateYearDetails)];
        expect(actualYears).toHaveLength(expectedYears.length);
        for (const [index, year] of actualYears.entries()) {
          const original = expectedYears[index];
          expect(year.totalEmissions, `${unit}, ${year.year}`).toBeCloseTo(original.totalEmissions, 8);
          expect(year.totalElectricity).toBeCloseTo(original.totalElectricity, 8);
          expect(year.totalEnergyUse).toBeCloseTo(original.totalEnergyUse, 8);
          for (const key of Object.keys(year.emissionsResults) as (keyof typeof year.emissionsResults)[]) {
            expect(year.emissionsResults[key], `${unit}, ${year.year}, ${key}`).toBeCloseTo(original.emissionsResults[key], 8);
          }
        }
      }
    });
});
