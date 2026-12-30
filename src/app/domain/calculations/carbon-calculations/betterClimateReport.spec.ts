import { emissionsReportSummary, emissionsWithSteamFixture, legacyEmissionsReport } from '@domain/reports/emissions/testing/emissions-report-fixtures';

describe('Legacy BetterClimateReport', () => {
  it('uses numeric square feet in the report and omits unreadable historical area', () => {
    const snapshot = emissionsWithSteamFixture();
    const facility = snapshot.facilities[0];
    const numeric = { ...facility, size: 1234.5 };
    const legacy = { ...facility, size: '1234.5' as unknown as number };
    const invalid = { ...facility, size: 'not recorded' as unknown as number };

    const expected = emissionsReportSummary({ ...snapshot, facilities: [numeric, ...snapshot.facilities.slice(1)] });
    const restored = emissionsReportSummary({ ...snapshot, facilities: [legacy, ...snapshot.facilities.slice(1)] });
    const unreadable = emissionsReportSummary({ ...snapshot, facilities: [invalid, ...snapshot.facilities.slice(1)] });

    expect(restored.portfolioYearDetails.map(year => year.totalSquareFeet)).toEqual(expected.portfolioYearDetails.map(year => year.totalSquareFeet));
    expect(restored.annualFacilitiesSummaries.find(item => item.facility.guid === facility.guid)?.facility.size).toBe(1234.5);
    expect(unreadable.annualFacilitiesSummaries.find(item => item.facility.guid === facility.guid)?.facility.size).toBeUndefined();
  });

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
