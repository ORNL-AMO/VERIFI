import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';
import { resolveEmissionsSelection, validEmissionsPeriod } from './emissions-report-selection';
import { projectEmissionsReportMeters } from './emissions-report-projection';
import { EmissionsReportSummary } from './emissions-report-summary';
import { emissionsCalendarization, emissionsReportFixture, legacyEmissionsReport } from './testing/emissions-report-fixtures';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewAccountCustomFuel } from '@data/models/idbModels/customFuel';
import { getNewAccountCustomGWP } from '@data/models/idbModels/customGWP';

describe('Emissions aggregation compatibility', () => {
  it.each(['market', 'location'] as const)('matches legacy portfolio, facility, and ranking values for %s', basis => {
    const snapshot = emissionsReportFixture(), report = snapshot.accountReports[0];
    report.betterClimateReportSetup.emissionsDisplay = basis;
    const base = emissionsCalendarization(snapshot);
    const projection = projectWorkspaceCalendarization(base, snapshot, { context: { kind: 'account', guid: snapshot.account.guid },
      energyUnit: 'MMBtu', energyIsSource: false, includeEmissions: true });
    const actual = new EmissionsReportSummary(projectEmissionsReportMeters(base.meters, projection.meters), snapshot.facilities,
      report.baselineYear, report.reportYear, basis, snapshot.account.sustainabilityQuestions.greenhouseReductionPercent);
    const expected = legacyEmissionsReport(snapshot);
    expect(actual.portfolioYearDetails).toEqual(expected.portfolioYearDetails);
    expect(actual.annualFacilitiesSummaries).toEqual(expected.annualFacilitiesSummaries);
    expect(actual.facilityMaxMins).toEqual(expected.facilityMaxMins);
    expect(snapshot.account.energyIsSource).toBe(true);
  });
  it.each(['MMBtu', 'kWh', 'GJ'])('keeps canonical emissions with account display unit %s and noncalendar years', unit => {
    const snapshot = emissionsReportFixture(), report = snapshot.accountReports[0];
    Object.assign(snapshot.account, { energyUnit: unit, fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: true });
    const base = emissionsCalendarization(snapshot);
    const projection = projectWorkspaceCalendarization(base, snapshot, { context: { kind: 'account', guid: snapshot.account.guid },
      energyUnit: 'MMBtu', energyIsSource: false, includeEmissions: true });
    const actual = new EmissionsReportSummary(projectEmissionsReportMeters(base.meters, projection.meters), snapshot.facilities,
      report.baselineYear, report.reportYear, 'location', snapshot.account.sustainabilityQuestions.greenhouseReductionPercent);
    const expected = new EmissionsReportSummary([...projection.meters], snapshot.facilities,
      report.baselineYear, report.reportYear, 'location', snapshot.account.sustainabilityQuestions.greenhouseReductionPercent);
    for (const year of actual.portfolioYearDetails) {
      const original = expected.portfolioYearDetails.find(item => item.year === year.year)!;
      expect(year.totalElectricity).toBeCloseTo(original.totalElectricity, 8);
      expect(year.totalEmissions).toBeCloseTo(original.totalEmissions, 8);
    }
    expect(actual.annualFacilitiesSummaries).toEqual(expected.annualFacilitiesSummaries);
  });
  it('resolves owned groups once, ignores missing references, and includes ungrouped meters in all mode', () => {
    const snapshot = emissionsReportFixture(), settings = snapshot.accountReports[0].betterClimateReportSetup;
    const resolve = () => resolveEmissionsSelection(snapshot.account.guid, settings, snapshot.facilities, snapshot.meterGroups, snapshot.meters);
    expect(resolve().meters).toHaveLength(1);
    settings.selectMeterData = true;
    settings.includedFacilityGroups.push(structuredClone(settings.includedFacilityGroups[0]), { facilityId: 'deleted', include: true, groups: [] });
    expect(resolve().meters).toHaveLength(1);
    snapshot.meterGroups = [];
    expect(resolve().meters).toEqual([]);
    settings.selectMeterData = false;
    expect(resolve().meters).toHaveLength(1);
    snapshot.meters[0].accountId = 'another-account';
    expect(resolve().meters).toEqual([]);
  });
  it.each<[string, Partial<IdbUtilityMeter>]>([
    ['natural gas', { source: 'Natural Gas', scope: 1 }],
    ['custom stationary fuel', { source: 'Other Fuels', scope: 1, phase: 'Liquid', fuel: 'Custom fuel' }],
    ['custom mobile fuel', { source: 'Other Fuels', scope: 2, phase: 'Liquid', vehicleCategory: 1,
      vehicleFuel: 'Custom mobile', vehicleCollectionType: 1, vehicleCollectionUnit: 'gal' }],
    ['custom fugitive gas', { source: 'Other', scope: 5, startingUnit: 'kg', globalWarmingPotentialOption: 50001 }],
    ['custom process gas', { source: 'Other', scope: 6, startingUnit: 'kg', globalWarmingPotentialOption: 50001 }],
    ['renewable credits', { source: 'Electricity', agreementType: 6, includeInEnergy: false, recsMultiplier: 1 }]
  ])('preserves %s, custom factors and nondefault volume units', (_label, patch) => {
    const snapshot = emissionsReportFixture(), report = snapshot.accountReports[0];
    Object.assign(snapshot.account, { energyUnit: 'GJ', volumeLiquidUnit: 'L', volumeGasUnit: 'm3', massUnit: 'kg' });
    snapshot.meters = snapshot.meters.map(meter => ({ ...meter, ...patch }));
    snapshot.meterData = snapshot.meterData.map(reading => ({ ...reading, vehicleFuelEfficiency: 12.5 }));
    const fuel = { ...getNewAccountCustomFuel(snapshot.account), value: 'Custom fuel', phase: 'Liquid' as const,
      CO2: 10, CH4: .01, N2O: .001, isMobile: false };
    snapshot.customFuels = [fuel, { ...fuel, value: 'Custom mobile', isMobile: true }];
    snapshot.customGWPs = [{ ...getNewAccountCustomGWP(snapshot.account), value: 50001, gwp_ar4: 50, gwp_ar5: 55, gwp_ar6: 60 }];
    const base = emissionsCalendarization(snapshot);
    const projection = projectWorkspaceCalendarization(base, snapshot, { context: { kind: 'account', guid: snapshot.account.guid },
      energyUnit: 'MMBtu', energyIsSource: false, includeEmissions: true });
    const actual = new EmissionsReportSummary(projectEmissionsReportMeters(base.meters, projection.meters),
      snapshot.facilities, report.baselineYear, report.reportYear, 'location', snapshot.account.sustainabilityQuestions.greenhouseReductionPercent);
    const expected = legacyEmissionsReport({ ...snapshot, account: { ...snapshot.account, energyUnit: 'MMBtu' } });
    for (const [index, year] of actual.portfolioYearDetails.entries()) {
      for (const key of Object.keys(year.emissionsResults) as (keyof typeof year.emissionsResults)[]) {
        expect(year.emissionsResults[key], `${key} in ${year.year}`).toBeCloseTo(expected.portfolioYearDetails[index].emissionsResults[key], 8);
      }
    }
  });
  it.each([[2022, 2022, true], [2022, 2024, true], [2024, 2022, false], [null, 2024, false], [2022, Infinity, false], [2022.5, 2024, false]])(
    'validates period %s–%s', (baseline, report, valid) => expect(validEmissionsPeriod(baseline as number, report as number)).toBe(valid));
});
