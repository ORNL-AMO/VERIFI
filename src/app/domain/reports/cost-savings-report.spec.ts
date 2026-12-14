import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { AnnualFacilityAnalysisSummaryClass } from '@domain/calculations/analysis-calculations/annualFacilityAnalysisSummaryClass';
import { FacilityCostSavingsReportResults } from '@domain/calculations/cost-savings-report-calculations/facilityCostSavingsReportResults';
import { getNeededUnits } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { buildFacilityAnalysisReportInputs } from './analysis-report-inputs';
import { blendedCostSavingsRate, calculateBlendedCostSavingsRate, calculateCostSavingsReport, costSavingsRatesComplete, prepareCostSavingsRates } from './cost-savings-report';
import { costSavingsReportFixture } from './testing/cost-savings-report-fixture';

describe('Cost Savings calculation compatibility', () => {
  it.each(['energy', 'water'] as const)('preserves %s annual/monthly savings and independent cutoff rules', category => {
    const { request } = costSavingsReportFixture(category);
    request.settings.endMonth = 0;
    const original = structuredClone(request), result = calculateCostSavingsReport(request);
    expect(result.tables.costSavingsTable[2023].group).toBeCloseTo(483, 8);
    expect(result.tables.monthKeys).toHaveLength(13);
    expect(result.tables.monthKeys.at(-1)).toBe('2023-0');
    expect(result.tables.monthlyCostSavingsTable['2023-0'].group).toBeCloseTo(40.25, 8);
    expect(result.tables.cumulativeCostSavingsTable[2023].group).toBeCloseTo(483, 8);
    expect(request).toEqual(original);
  });

  it.each([false, true])('preserves fiscal summary results with end-year naming %s', fiscalYearCalendarEnd => {
    const { snapshot, analysis, facility, report } = costSavingsReportFixture();
    Object.assign(facility, { fiscalYear: 'nonCalendarYear', fiscalYearMonth: 9, fiscalYearCalendarEnd });
    const inputs = buildFacilityAnalysisReportInputs(snapshot, facility.guid, analysis.guid);
    const calendarized = getCalanderizedMeterData([...inputs.meters], [...inputs.meterData], facility, false,
      { energyIsSource: false, neededUnits: getNeededUnits(analysis) }, [], [], [facility], inputs.account.assessmentReportVersion, []);
    const summaries = new AnnualFacilityAnalysisSummaryClass(analysis, facility, calendarized, [], false, [], [analysis], true).groupSummaries;
    const legacy = new FacilityCostSavingsReportResults(summaries, report.costSavingsReportSettings.unitCostTable, report.costSavingsReportSettings);
    const current = calculateCostSavingsReport({ inputs, settings: report.costSavingsReportSettings });
    expect(current.tables.costSavingsTable).toEqual(legacy.costSavingsTable);
    expect(current.tables.monthlyCostSavingsTable).toEqual(legacy.monthlyCostSavingsTable);
    expect(current.tables.cumulativeMonthlyCostSavingsTable).toEqual(legacy.cumulativeMonthlyCostSavingsTable);
  });

  it('changes annual actual costs with bill comparison without changing avoided savings or monthly costs', () => {
    const { request } = costSavingsReportFixture();
    for (const row of request.inputs.meterData) row.totalCost = 100;
    const calculated = calculateCostSavingsReport(request);
    request.settings.useCalculatedCostsInsteadOfBillData = false;
    const bills = calculateCostSavingsReport(request);
    expect(bills.tables.estimatedEnergyCostTable[2023].group).toBeCloseTo(1200);
    expect(bills.tables.estimatedEnergyCostTable).not.toEqual(calculated.tables.estimatedEnergyCostTable);
    expect(bills.tables.costSavingsTable).toEqual(calculated.tables.costSavingsTable);
    expect(bills.tables.estimatedMonthlyEnergyCostTable).toEqual(calculated.tables.estimatedMonthlyEnergyCostTable);
  });

  it('requires finite applicable rates, accepts zero and negative rates, and excludes skipped groups', () => {
    const { request } = costSavingsReportFixture();
    for (const value of [null, undefined, NaN, Infinity]) {
      request.settings.unitCostTable[2023].group = value;
      expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(false);
      expect(() => calculateCostSavingsReport(request)).toThrow('Enter a rate');
    }
    for (const value of [0, -2]) {
      request.settings.unitCostTable[2023].group = value;
      expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(true);
      expect(calculateCostSavingsReport(request).tables.costSavingsTable[2023].group).toBeCloseTo(value * 241.5);
    }
    request.inputs.analysis.groups.push({ ...request.inputs.analysis.groups[0], idbGroupId: 'skipped', analysisType: 'skipAnalysis' });
    expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(true);
    expect(calculateCostSavingsReport(request).groups.map(group => group.idbGroupId)).toEqual(['group']);
  });

  it('prepares rounded bill rates, zero-cost evidence, and weighted mixed-unit blends', () => {
    const { request } = costSavingsReportFixture();
    const prepared = prepareCostSavingsRates(request);
    expect(prepared.rates[2023].group).toBe(0);
    expect(prepared.missingCosts[0].dates).toHaveLength(24);
    const meter = request.inputs.meters[0];
    const mixedInputs = { ...request.inputs, meters: [...request.inputs.meters, { ...meter, guid: 'second', startingUnit: 'kWh' }] };
    const meters = [{ guid: meter.guid, name: 'Fuel', unit: 'MMBtu', weight: .25 }, { guid: 'second', name: 'Electricity', unit: 'kWh', weight: .75 }];
    expect(blendedCostSavingsRate(mixedInputs, meters, { [meter.guid]: 10, second: .1 })).toBeCloseTo(24.48, 2);
    for (const row of request.inputs.meterData) row.totalCost = row.totalEnergyUse * 1.234;
    expect(prepareCostSavingsRates(request).rates[2023].group).toBe(1.23);
  });

  it('normalizes mixed water rates into the group unit before weighting', () => {
    const { request } = costSavingsReportFixture('water'), first = request.inputs.meters[0];
    const inputs = { ...request.inputs, meters: [first, { ...first, guid: 'gallons', startingUnit: 'gal' }] };
    const result = calculateBlendedCostSavingsRate(inputs, [
      { guid: first.guid, name: 'Thousands of gallons', unit: 'kgal', weight: .25 },
      { guid: 'gallons', name: 'Gallons', unit: 'gal', weight: .75 }
    ], { [first.guid]: 2, gallons: .004 });
    expect(result.unit).toBe('kgal'); expect(result.convertedUnit).toBe('kgal');
    expect(result.meters[1].convertedRate).toBeCloseTo(4, 8);
    expect(result.blendedRate).toBe(3.5); expect(result.convertedBlendedRate).toBe(3.5);
  });
});
