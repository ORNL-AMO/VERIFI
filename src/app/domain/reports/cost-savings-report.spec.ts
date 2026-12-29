import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { AnnualFacilityAnalysisSummaryClass } from '@domain/calculations/analysis-calculations/annualFacilityAnalysisSummaryClass';
import { FacilityCostSavingsReportResults } from '@domain/calculations/cost-savings-report-calculations/facilityCostSavingsReportResults';
import { getNeededUnits } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { buildFacilityAnalysisReportInputs } from './analysis-report-inputs';
import { blendedCostSavingsRate, calculateBlendedCostSavingsRate, calculateCostSavingsReport, costSavingsRatesComplete, prepareCostSavingsRates } from './cost-savings-report';
import { costSavingsReportFixture } from './testing/cost-savings-report-fixture';

describe('Cost Savings calculation compatibility', () => {
  it.each([12, 12.3, 12.34, .29, -12.34, 0, 1e-2])('accepts entered rate %s without changing its value', rate => {
    const { request } = costSavingsReportFixture();
    request.settings.unitCostTable[2023].group = rate;
    expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(true);
    expect(calculateCostSavingsReport(request).convertedRates[2023].group).toBe(rate);
  });

  it.each([12.345, -.001, 1e-3])('rejects entered rate %s rather than silently rounding it', rate => {
    const { request } = costSavingsReportFixture();
    request.settings.unitCostTable[2023].group = rate;
    expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(false);
    expect(() => calculateCostSavingsReport(request)).toThrow('no more than two decimal places');
    const meter = request.inputs.meters[0];
    const blend = calculateBlendedCostSavingsRate(request.inputs, [{ guid: meter.guid, name: meter.name, unit: 'MMBtu', weight: 1 }], { [meter.guid]: rate });
    expect(Number.isFinite(blend.blendedRate)).toBe(false);
    expect(request.settings.unitCostTable[2023].group).toBe(rate);
  });

  it.each(['__proto__', 'constructor', 'prototype', '', null, 42])('rejects unsafe group identity %s before preparing or calculating costs', groupId => {
    const { request } = costSavingsReportFixture();
    request.inputs.analysis.groups[0].idbGroupId = groupId as unknown as string;
    request.inputs.meters[0].groupId = groupId as unknown as string;
    request.settings.unitCostTable = Object.fromEntries([2022, 2023].map(year => [year, Object.fromEntries([[groupId, 2]])]));
    request.settings.groupUnits = Object.fromEntries([[groupId, 'MMBtu']]);
    const original = structuredClone(request), prototype = Object.getOwnPropertyDescriptors(Object.prototype);
    expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(false);
    expect(() => prepareCostSavingsRates(request)).toThrow('invalid rate group');
    expect(() => calculateCostSavingsReport(request)).toThrow('invalid rate group');
    expect(request).toEqual(original);
    expect(Object.getOwnPropertyDescriptors(Object.prototype)).toEqual(prototype);
  });

  it.each(['__proto__', 'constructor', 'prototype'])('rejects prototype-shaped reporting years (%s)', year => {
    for (const field of ['baselineYear', 'endYear'] as const) {
      const { request } = costSavingsReportFixture();
      Object.assign(field === 'baselineYear' ? request.inputs.analysis : request.settings, { [field]: year });
      const original = structuredClone(request), prototype = Object.getOwnPropertyDescriptors(Object.prototype);
      expect(costSavingsRatesComplete(request.inputs.analysis, request.settings)).toBe(false);
      expect(() => prepareCostSavingsRates(request)).toThrow('reporting period');
      expect(() => calculateCostSavingsReport(request)).toThrow('reporting period');
      expect(request).toEqual(original);
      expect(Object.getOwnPropertyDescriptors(Object.prototype)).toEqual(prototype);
    }
  });

  it.each(['energy', 'water'] as const)('uses prototype-free %s rate dictionaries whose data survives serialization', category => {
    const { request } = costSavingsReportFixture(category);
    const prepared = prepareCostSavingsRates(request);
    for (const table of [prepared.rates, prepared.actualCosts, prepared.meters]) {
      expect(Object.getPrototypeOf(table)).toBeNull();
      for (const row of Object.values(table)) expect(Object.getPrototypeOf(row)).toBeNull();
    }
    expect(Object.getPrototypeOf(prepared.groupUnits)).toBeNull();
    for (const serialized of [JSON.parse(JSON.stringify(prepared)), structuredClone(prepared)]) {
      for (const field of ['rates', 'actualCosts', 'meters', 'groupUnits'] as const) {
        expect(serialized[field]).toEqual(prepared[field]);
      }
    }
  });

  it.each([
    ['energy', 'kWh', .00682425644, false], ['energy', 'kWh', .00682425644, true],
    ['water', 'gal', .002, false], ['water', 'gal', .002, true]
  ] as const)('preserves saved %s rates when analysis units become %s (rate %s; reversed meters %s)', (category, unit, convertedRate, reverse) => {
    const { request } = costSavingsReportFixture(category);
    const first = request.inputs.meters[0];
    const meters = [{ ...first, startingUnit: unit }, { ...first, guid: 'second' }];
    const input = { ...request, inputs: { ...request.inputs, meters: reverse ? meters.reverse() : meters,
      meterData: [...request.inputs.meterData, ...request.inputs.meterData.map(row => ({ ...row, guid: 'second-' + row.guid, meterId: 'second' }))] } };
    const saved = structuredClone(input.settings);
    const before = calculateCostSavingsReport(input);
    if (category === 'energy') input.inputs.analysis.energyUnit = unit;
    else input.inputs.analysis.waterUnit = unit;
    const after = calculateCostSavingsReport(input);
    expect(after.unit).toBe(unit);
    expect(after.convertedRates[2023].group).toBeCloseTo(convertedRate, 10);
    for (const key of ['costSavingsTable', 'cumulativeCostSavingsTable', 'estimatedEnergyCostTable', 'expectedEnergyCostTable',
      'monthlyCostSavingsTable', 'cumulativeMonthlyCostSavingsTable', 'estimatedMonthlyEnergyCostTable', 'expectedMonthlyEnergyCostTable'] as const) {
      for (const period of Object.keys(before.tables[key])) {
        expect(after.tables[key][period].group).toBeCloseTo(before.tables[key][period].group, 6);
      }
    }
    expect(input.settings).toEqual(saved);
  });

  it('retains heat-capacity conversion for saved physical fuel-unit rates', () => {
    const { request } = costSavingsReportFixture();
    Object.assign(request.inputs.meters[0], { source: 'Natural Gas', startingUnit: 'ft3', energyUnit: 'MMBtu', heatCapacity: .001 });
    request.settings.groupUnits.group = 'ft3';
    expect(calculateCostSavingsReport(request).convertedRates[2023].group).toBeCloseTo(2000, 8);
  });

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
    ], { [first.guid]: 2, gallons: .01 });
    expect(result.unit).toBe('kgal'); expect(result.convertedUnit).toBe('kgal');
    expect(result.meters[1].convertedRate).toBeCloseTo(10, 8);
    expect(result.blendedRate).toBe(8); expect(result.convertedBlendedRate).toBe(8);
  });
});
