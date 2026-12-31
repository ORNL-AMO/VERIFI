import { resolveVisualizationFacilities } from '../visualization-facilities';
import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { CalanderizedMeter } from '@data/models/calanderization';
import type { SubregionEmissions } from '@data/models/eGridEmissions';
import { getNewAccountEmissionsItem } from '@data/models/idbModels/customEmissions';
import type { UtilityVisualizationSource } from '../visualization-definition';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '../visualization-source-provider';
import { utilityVisualizationFixture } from '../testing/visualization-fixtures';
import { meter, reading, calendarizedMeter, monthlyData } from '@app/v1/data/meters/facility-meters.testing';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { homeEnergyMeters } from '@domain/home/home-energy-consumption';
import { buildDataQualityAnnualTotals } from '@domain/reports/data-quality-report-annual-totals';
import { resolveCalendarizedUtility } from './utility-calendarized';
import { discoverUtilitySeries } from './utility-catalog';
import { utilityMeasureKey, utilitySeriesId } from './utility-selection';
import { buildWorkspaceCalendarizationRequest } from '@app/v1/shared/calendarization/workspace-calendarization-request';
import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';
import { checkVisualizationCompatibility } from '../visualization-capabilities';
import { utilityCapabilities, utilityChartSupport } from './utility-capabilities';
import { prepareCalendarizedObservations } from './utility-quality';

describe('calendarized utility projections', () => {
  it.each(['fullMonth', undefined] as const)('combines distinct bill dates in the month as entered (%s)', meterReadingDataApplication => {
    const meterData = [
      reading({ guid: 'jan-first', day: 5, totalEnergyUse: 40, totalCost: 20 }),
      reading({ guid: 'jan-second', day: 24, totalEnergyUse: 60, totalCost: 30, isEstimated: true }),
      reading({ guid: 'feb-first', month: 2, day: 15, totalEnergyUse: 30 }),
      reading({ guid: 'feb-duplicate', month: 2, day: 15, totalEnergyUse: 30 }),
      reading({ guid: 'mar-first', month: 3, day: 5, totalEnergyUse: 0 }),
      reading({ guid: 'mar-second', month: 3, day: 25, totalEnergyUse: 0 })
    ];
    const { snapshot, request, source } = setup({}, { meters: [meter({ meterReadingDataApplication })], meterData });
    const projection = canonicalProjection(snapshot, false);
    expect(projection.meters[0].monthlyData.map(month => month.hasMeterData)).toEqual([true, false, true]);
    const rows = ready(resolveCalendarizedUtility(snapshot, request, projection.meters)).rows;
    expect(rows.map(row => Object.values(row.values)[0])).toEqual([
      { state: 'observed', value: expect.closeTo(100), provenance: 'estimated', partial: false },
      { state: 'missing', value: null, reason: expect.stringContaining('Duplicate bill dates') },
      { state: 'observed', value: 0, provenance: 'measured', partial: false }
    ]);
    const cost = resolveCalendarizedUtility(snapshot, { ...request, source: { ...source, measure: 'cost' } }, projection.meters);
    expect(firstValue(cost)).toEqual({ state: 'observed', value: 50, provenance: 'estimated', partial: false });
  });

  it.each([4, 6])('retains measured zero Source energy for electricity agreement %s with distinct bills', agreementType => {
    const { snapshot, request, source } = setup({ settings: { energyTreatment: { kind: 'pinned', value: 'source' } } }, {
      meters: [meter({ agreementType, siteToSource: 0, meterReadingDataApplication: 'fullMonth' })],
      meterData: [
        reading({ guid: 'first', day: 5, totalEnergyUse: 40 }),
        reading({ guid: 'second', day: 24, totalEnergyUse: 60 })
      ]
    });
    const projection = canonicalProjection(snapshot, false, undefined, true);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters)))
      .toEqual({ state: 'observed', value: 0, provenance: 'measured', partial: false });
    const siteRequest: VisualizationSourceRequest = { ...request, source: { ...source, settings: { energyTreatment: { kind: 'pinned', value: 'site' } } } };
    expect(firstValue(resolveCalendarizedUtility(snapshot, siteRequest, canonicalProjection(snapshot, false).meters)))
      .toMatchObject({ state: 'observed', value: expect.closeTo(100) });
  });

  it.each([-1, Infinity, NaN, undefined])('isolates an invalid Source energy factor %s without losing other contributions', siteToSource => {
    const invalidMeter = meter({ guid: 'gas', source: 'Natural Gas', siteToSource, meterReadingDataApplication: 'fullMonth',
      noLongerInUse: true, noLongerInUseYear: 2026, noLongerInUseMonth: 0 });
    const electricity = meter({ meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request, source } = setup({
      settings: { energyTreatment: { kind: 'pinned', value: 'source' } },
      selection: { kind: 'fixed', resource: 'meter', guids: [invalidMeter.guid, electricity.guid] }
    }, {
      meters: [invalidMeter, electricity],
      meterData: [
        reading({ guid: 'gas-january', meterId: invalidMeter.guid, totalEnergyUse: 300 }),
        reading({ guid: 'gas-february', meterId: invalidMeter.guid, month: 2, totalEnergyUse: 400 }),
        reading({ guid: 'electricity-january', totalEnergyUse: 100 }),
        reading({ guid: 'electricity-february', month: 2, totalEnergyUse: 200 })
      ]
    });
    const projection = canonicalProjection(snapshot, false, undefined, true);
    const actual = ready(resolveCalendarizedUtility(snapshot, request, projection.meters));
    const gas = utilitySeriesId(source.id, invalidMeter.guid), power = utilitySeriesId(source.id, electricity.guid);
    expect(actual.rows[0].values[gas]).toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('invalid site-to-source multiplier') });
    expect(actual.rows[1].values[gas]).toMatchObject({ state: 'excluded', value: null, reason: expect.stringContaining('Retired') });
    expect(actual.rows[0].values[power]).toMatchObject({ state: 'observed', value: expect.closeTo(300), partial: false });
    expect(actual.quality.warnings).toContainEqual(expect.stringContaining('invalid site-to-source multiplier'));
    const totalRequest: VisualizationSourceRequest = { ...request, source: { ...source, groupBy: 'total', aggregation: 'sum' } };
    expect(firstValue(resolveCalendarizedUtility(snapshot, totalRequest, projection.meters)))
      .toMatchObject({ state: 'observed', value: expect.closeTo(300), partial: true });
  });

  it('qualifies split-bill energy coverage using the saved and converted units', () => {
    const meterData = [
      reading({ guid: 'first', day: 5, totalEnergyUse: 40 }),
      reading({ guid: 'second', day: 24, totalEnergyUse: 60 })
    ];
    const { snapshot, request } = setup({}, { meters: [meter({ meterReadingDataApplication: 'fullMonth', energyUnit: 'gal' })], meterData });
    const incompatible = canonicalProjection(snapshot, false);
    expect(incompatible.meters[0].monthlyData[0].hasMeterData).toBe(false);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, incompatible.meters)))
      .toMatchObject({ state: 'missing', reason: expect.stringContaining('unit') });

    const compatible = { ...snapshot, meters: [{ ...snapshot.meters[0], energyUnit: 'MWh' }] };
    const converted = canonicalProjection(compatible, false);
    expect(converted.meters[0].monthlyData[0]).toMatchObject({ hasMeterData: true, energyUse: expect.closeTo(100000) });
  });

  it.each(['fullMonth', undefined] as const)('converts recorded Other energy in month-as-entered mode (%s)', meterReadingDataApplication => {
    const { snapshot, request } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication })],
      meterData: [reading({ guid: 'first', day: 4, totalEnergyUse: 400 }), reading({ guid: 'second', day: 25, totalEnergyUse: 600 })]
    });
    const display = { ...snapshot, account: { ...snapshot.account, energyUnit: 'MWh' } };
    const projection = canonicalProjection(display, false);
    expect(projection.meters[0].monthlyData[0]).toMatchObject({ hasMeterData: true, energyUse: expect.closeTo(1) });
    const actual = ready(resolveCalendarizedUtility(display, request, projection.meters));
    expect(actual.series[0].unit).toBe('MWh');
    expect(Object.values(actual.rows[0].values)[0]).toMatchObject({ state: 'observed', value: expect.closeTo(1) });
  });

  const allocationModes = ['fullMonth', undefined, 'backward', 'fullYear'] as const;
  // March's bill spans the unbilled February in backward mode. The other bills bound that allocation.
  const legacyOtherBills = () => [[1, 31, 0, 0], [3, 31, 1200, 59], [4, 30, 0, 0], [5, 31, 0, 0]]
    .map(([month, day, totalEnergyUse, totalCost]) =>
      reading({ guid: 'other-bill-' + month, month, day, totalEnergyUse, totalCost }));

  it.each(allocationModes)('omits incompatible legacy Other energy from canonical and annual totals (%s)', meterReadingDataApplication => {
    const { snapshot, request, source } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'gal', meterReadingDataApplication })],
      meterData: legacyOtherBills()
    });
    const display = { ...snapshot, account: { ...snapshot.account, energyUnit: 'MWh' } };
    const before = structuredClone(display);
    const projection = canonicalProjection(display, false);
    const [invalid] = projection.meters;
    expect(invalid.monthlyData.length).toBeGreaterThan(0);
    for (const month of invalid.monthlyData) {
      expect(month).toMatchObject({ hasMeterData: false, energyUse: 0, energyConsumption: 0 });
    }
    expect(firstValue(resolveCalendarizedUtility(display, request, projection.meters)))
      .toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('unit') });
    expect(buildDataQualityAnnualTotals(invalid, false).rows).toMatchObject([{ year: 2026, energyUse: 0, energyCost: expect.closeTo(59) }]);
    const cost: VisualizationSourceRequest = { ...request, source: { ...source, measure: 'cost' } };
    const costs = ready(resolveCalendarizedUtility(display, cost, projection.meters));
    const recordedCost = costs.rows.reduce((total, row) => total + (Object.values(row.values)[0].value ?? 0), 0);
    expect(recordedCost).toBeCloseTo(59);
    expect(display).toEqual(before);

    const corrected = { ...display, meters: [{ ...display.meters[0], energyUnit: 'kWh' }] };
    const [restored] = canonicalProjection(corrected, false).meters;
    expect(restored.monthlyData.some(month => month.hasMeterData)).toBe(true);
    expect(buildDataQualityAnnualTotals(restored, false).rows)
      .toMatchObject([{ year: 2026, energyUse: expect.closeTo(1.2), energyCost: expect.closeTo(59) }]);
  });

  it('shows overflowed Other energy as unavailable and retains observed zeros and independent costs', () => {
    const { snapshot, request, source } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication: 'fullMonth' })],
      meterData: [
        reading({ guid: 'overflow', month: 1, totalEnergyUse: 1e303, totalCost: 17 }),
        reading({ guid: 'measured-zero', month: 2, totalEnergyUse: 0, totalCost: 0 }),
        reading({ guid: 'estimated-zero', month: 3, totalEnergyUse: 0, totalCost: 7, isEstimated: true })
      ]
    });
    const projection = canonicalProjection(snapshot, false);
    expect(projection.meters[0].monthlyData.map(month => month.hasMeterData)).toEqual([false, true, true]);
    expect(projection.meters[0].monthlyData.map(month => month.energyUse)).toEqual([0, 0, 0]);

    for (const measure of ['energy', 'consumption'] as const) {
      const selected: VisualizationSourceRequest = { ...request, source: { ...source, measure } };
      const result = ready(resolveCalendarizedUtility(snapshot, selected, projection.meters));
      expect(result.rows.map(row => Object.values(row.values)[0])).toEqual([
        { state: 'missing', value: null, reason: expect.stringContaining('could not verify the recorded energy') },
        { state: 'observed', value: 0, provenance: 'measured', partial: false },
        { state: 'observed', value: 0, provenance: 'estimated', partial: false }
      ]);
    }

    const cost: VisualizationSourceRequest = { ...request, source: { ...source, measure: 'cost' } };
    const costs = ready(resolveCalendarizedUtility(snapshot, cost, projection.meters));
    expect(costs.rows.map(row => Object.values(row.values)[0].value)).toEqual([17, 0, 7]);
  });

  it.each(allocationModes)('annual totals keep valid Other usage but omit rejected bills (%s)', meterReadingDataApplication => {
    const { snapshot } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication })],
      meterData: [
        [1, 31, 0, 0], [2, 10, -900, 13], [2, 20, 500, 0], [2, 20, 600, 0],
        [2, 24, 40, 7], [2, 28, 80, 11], [2, 29, 700, 0],
        [3, 1, 30, 5], [3, 15, 120, 19], [3, 31, 0, 0], [4, 30, 0, 0]
      ].map(([month, day, totalEnergyUse, totalCost], index) =>
        reading({ guid: 'other-mixed-' + index, month, day, totalEnergyUse, totalCost }))
    });
    const before = structuredClone(snapshot);
    const [calculated] = canonicalProjection(snapshot, false).meters;
    expect(calculated.monthlyData.find(month => month.monthNumValue === 1)?.hasMeterData).toBe(false);
    expect(buildDataQualityAnnualTotals(calculated, false).rows)
      .toMatchObject([{ year: 2026, energyUse: expect.closeTo(270), energyConsumption: expect.closeTo(270), energyCost: expect.closeTo(55) }]);
    expect(snapshot).toEqual(before);
  });

  it('keeps valid backward Other costs when the fourth saved bill has an invalid date', () => {
    const bills = [[1, 31, 0, 0], [2, 28, 400, 40], [3, 31, 600, 60], [4, 31, 700, 70]];
    const { snapshot, request } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication: 'backward' })],
      meterData: bills.map(([month, day, totalEnergyUse, totalCost]) =>
        reading({ guid: 'other-backward-threshold-' + month, month, day, totalEnergyUse, totalCost }))
    });
    const [calculated] = canonicalProjection(snapshot, false).meters;
    expect(calculated.monthlyData.map(month => month.monthNumValue)).toEqual([1, 2]);
    expect(calculated.monthlyData[0]).toMatchObject({ energyUse: expect.closeTo(400), energyCost: 40, hasMeterData: true });
    expect(calculated.monthlyData[1]).toMatchObject({ energyUse: expect.closeTo(600), energyCost: 60, hasMeterData: true });
    expect(buildDataQualityAnnualTotals(calculated, false).rows)
      .toMatchObject([{ year: 2026, energyUse: expect.closeTo(1000), energyCost: 100 }]);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [calculated])))
      .toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('Invalid saved bill date') });
    const [threeBills] = canonicalProjection({ ...snapshot, meterData: snapshot.meterData.slice(0, 3) }, false).meters;
    expect(threeBills.monthlyData).toEqual([]);
  });

  it.each(allocationModes)('retains recorded energy for Other meters excluded from Home reporting (%s)', meterReadingDataApplication => {
    const { snapshot, request } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', includeInEnergy: false, meterReadingDataApplication })],
      meterData: legacyOtherBills()
    });
    const display = { ...snapshot, account: { ...snapshot.account, energyUnit: 'MWh' } };
    const projection = canonicalProjection(display, false);
    const result = ready(resolveCalendarizedUtility(display, request, projection.meters));
    const amounts = result.rows.map(row => Object.values(row.values)[0]);
    expect(amounts.some(amount => amount.state === 'observed' && amount.value > 0)).toBe(true);
    expect(amounts.reduce((total, amount) => total + (amount.value ?? 0), 0)).toBeCloseTo(1.2);

    expect(homeEnergyMeters(display, { kind: 'account', guid: display.account.guid })).toEqual([]);
    expect(homeEnergyMeters(display, { kind: 'facility', guid: display.meters[0].facilityId })).toEqual([]);
  });

  it('retains the existing backward suppression of excluded Electricity energy', () => {
    const { snapshot } = setup({}, {
      meters: [meter({ source: 'Electricity', includeInEnergy: false, meterReadingDataApplication: 'backward' })],
      meterData: legacyOtherBills()
    });
    const [electricity] = canonicalProjection(snapshot, false).meters;
    expect(electricity.monthlyData.length).toBeGreaterThan(0);
    expect(electricity.monthlyData.every(row => row.energyUse === 0)).toBe(true);
  });

  it('labels explicit energy and energy-equivalent consumption with the conversion target for legacy Other', () => {
    const { snapshot } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication: 'fullMonth' })],
      meterData: [reading({ totalEnergyUse: 1200, totalCost: 59 })]
    });
    expect(snapshot.account.energyUnit).toBe('kWh');
    const [calculated] = getCalanderizedMeterData([...snapshot.meters], [...snapshot.meterData], snapshot.account, false,
      { energyIsSource: false, neededUnits: 'MWh' }, [], [], [...snapshot.facilities], snapshot.account.assessmentReportVersion, []);
    expect(calculated).toMatchObject({ energyUnit: 'MWh', consumptionUnit: 'MWh' });
    const totals = buildDataQualityAnnualTotals(calculated, false);
    expect(totals.columns).toContainEqual(expect.objectContaining({ key: 'energyUse', unit: 'MWh' }));
    expect(totals.rows).toMatchObject([{ year: 2026, energyUse: expect.closeTo(1.2), energyConsumption: expect.closeTo(1.2), energyCost: 59 }]);
  });

  it.each(([5, 6] as const).flatMap(scope => allocationModes.map(method => [scope, method] as const)))(
    'keeps energy out of scope-%s GWP totals while retaining supported mass emissions (%s)', (scope, meterReadingDataApplication) => {
      const field = scope === 5 ? 'fugitiveEmissions' : 'processEmissions';
      const bills = legacyOtherBills().map(bill => ({ ...bill, totalVolume: bill.month === 3 ? 10 : 0 }));
      const { snapshot, request } = setup({ measure: 'location-emissions' }, {
        meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', scope, globalWarmingPotentialOption: 101, meterReadingDataApplication })],
        meterData: bills
      });
      const energyEntered = canonicalProjection(snapshot, true);
      const [energy] = energyEntered.meters;
      expect(energy.monthlyData.length).toBeGreaterThan(0);
      expect(energy.monthlyData.every(month => month[field] === 0)).toBe(true);
      expect(buildDataQualityAnnualTotals(energy, true).rows)
        .toMatchObject([{ energyUse: expect.closeTo(1200), energyCost: expect.closeTo(59), [field]: 0 }]);
      expect(firstValue(resolveCalendarizedUtility(snapshot, request, energyEntered.meters, { includeEmissions: true })))
        .toMatchObject({ state: 'missing', value: null });

      const massSnapshot = { ...snapshot, meters: [{ ...snapshot.meters[0], startingUnit: 'kg' }] };
      const [mass] = canonicalProjection(massSnapshot, true).meters;
      expect(buildDataQualityAnnualTotals(mass, true).rows)
        .toMatchObject([{ [field]: expect.closeTo(0.01), energyCost: expect.closeTo(59) }]);
    }
  );

  it('converts and allocates a legacy Other bill across backward-calendarized months', () => {
    const { snapshot, request } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication: 'backward' })],
      meterData: [[1, 31, 0], [3, 31, 590], [4, 30, 300], [5, 31, 310]].map(([month, day, totalEnergyUse]) =>
        reading({ guid: 'other-backward-' + month, month, day, totalEnergyUse }))
    });
    const display = { ...snapshot, account: { ...snapshot.account, energyUnit: 'MWh' } };
    const projection = canonicalProjection(display, false);
    const actual = ready(resolveCalendarizedUtility(display, request, projection.meters));
    expect(actual.rows.map(row => row.periodKey)).toEqual(['2026-02', '2026-03', '2026-04', '2026-05']);
    expect(actual.rows.map(row => Object.values(row.values)[0])).toEqual(
      [0.28, 0.31, 0.3, 0.31].map(value => expect.objectContaining({ state: 'observed', value: expect.closeTo(value), partial: false })));
  });

  it('converts recorded Other energy before allocating an annual bill', () => {
    const { snapshot, request } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kWh', energyUnit: 'kWh', meterReadingDataApplication: 'fullYear' })],
      meterData: [reading({ totalEnergyUse: 1200 })]
    });
    const display = { ...snapshot, account: { ...snapshot.account, energyUnit: 'MWh' } };
    const projection = canonicalProjection(display, false);
    const actual = ready(resolveCalendarizedUtility(display, request, projection.meters));
    expect(actual.rows).toHaveLength(12);
    for (const row of actual.rows) {
      expect(Object.values(row.values)[0]).toMatchObject({ state: 'observed', value: expect.closeTo(0.1), partial: false });
    }
  });

  it('keeps non-energy Other meters available for consumption and cost only', () => {
    const { snapshot, request, source } = setup({}, {
      meters: [meter({ source: 'Other', startingUnit: 'kg', scope: 100, meterReadingDataApplication: 'fullMonth' })],
      meterData: [reading({ totalEnergyUse: 999, totalVolume: 12, totalCost: 20 })]
    });
    const projection = canonicalProjection(snapshot, false);
    expect(resolveCalendarizedUtility(snapshot, request, projection.meters)).toMatchObject({ state: 'empty' });
    const consumption: VisualizationSourceRequest = { ...request, source: { ...source, measure: 'consumption' } };
    const cost: VisualizationSourceRequest = { ...request, source: { ...source, measure: 'cost' } };
    expect(firstValue(resolveCalendarizedUtility(snapshot, consumption, projection.meters))).toMatchObject({ state: 'observed', value: 12 });
    expect(firstValue(resolveCalendarizedUtility(snapshot, cost, projection.meters))).toMatchObject({ state: 'observed', value: 20 });
  });

  it('conserves usage and cost over consecutive multi-month bills without duplicate or omitted months', () => {
    const bills = [[2025, 12, 15, 0], [2025, 12, 31, 160], [2026, 1, 31, 310], [2026, 4, 30, 890], [2026, 7, 31, 1840], [2026, 8, 31, 620]];
    const meterData = bills.map(([year, month, day, energy], index) => reading({ guid: `bill-${index}`, year, month, day,
      totalEnergyUse: energy, totalCost: energy * 2 }));
    const { snapshot, request } = setup({}, { meters: [meter({ meterReadingDataApplication: 'backward' })], meterData });
    const projection = canonicalProjection(snapshot, false);
    const months = projection.meters[0].monthlyData;
    const expectedEnergy = [310, 280, 310, 300, 620, 600, 620, 620];

    expect(months.map(month => month.monthNumValue)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const [index, amount] of expectedEnergy.entries()) {
      expect(months[index].energyUse).toBeCloseTo(amount);
      expect(months[index].energyCost).toBeCloseTo(amount * 2);
      expect(months[index].hasMeterData).toBe(true);
    }
    expect(months.slice(1, 4).reduce((sum, month) => sum + month.energyUse, 0)).toBeCloseTo(890);
    expect(months.slice(4, 7).reduce((sum, month) => sum + month.energyUse, 0)).toBeCloseTo(1840);
    const monthly = ready(resolveCalendarizedUtility(snapshot, request, projection.meters));
    expect(monthly.rows).toHaveLength(8);
    expect(monthly.rows.map(row => Object.values(row.values)[0])).toEqual(
      expectedEnergy.map(value => expect.objectContaining({ state: 'observed', value: expect.closeTo(value), partial: false })));
  });

  it('projects a closing month with multiple backward bills when its last bill reaches month end', () => {
    const bills = [[3, 31, 31], [4, 30, 30], [5, 31, 31], [6, 14, 14], [6, 30, 16]];
    const meterData = bills.map(([month, day, totalEnergyUse], index) =>
      reading({ guid: `closing-bill-${index}`, year: 2026, month, day, totalEnergyUse, totalCost: 2 * totalEnergyUse }));
    const { snapshot, source, request } = setup({}, { meters: [meter({ meterReadingDataApplication: 'backward' })], meterData });
    const projection = canonicalProjection(snapshot, false);
    expect(projection.meters[0].monthlyData.at(-1)).toMatchObject({ monthNumValue: 5, hasMeterData: true, energyUse: 30, energyCost: 60 });
    expect(prepareCalendarizedObservations(snapshot.meters[0], meterData, source)(2026, 5, 30).appliedDays).toBe(30);
    const monthly = ready(resolveCalendarizedUtility(snapshot, request, projection.meters));
    expect(monthly.rows.at(-1)?.periodKey).toBe('2026-06');
    expect(Object.values(monthly.rows.at(-1)!.values)[0]).toMatchObject({ state: 'observed', value: 30, partial: false });
    const partial = { ...snapshot, meterData: [...meterData.slice(0, -1), { ...meterData.at(-1)!, day: 29 }] };
    expect(canonicalProjection(partial, false).meters[0].monthlyData.at(-1)?.monthNumValue).toBe(4);
  });

  it.each([
    { name: 'same bill month in a different year', year: 2025, bills: [[2024, 1, 15, 30], [2025, 1, 20, 371], [2025, 2, 15, 26], [2025, 3, 15, 28]] },
    { name: 'skipped bill month before a month-end reading', year: 2026, bills: [[2025, 12, 15, 30], [2026, 1, 15, 31], [2026, 3, 31, 75], [2026, 4, 30, 30]] },
    { name: 'multiple bills in the next month', year: 2026, bills: [[2025, 12, 1, 10], [2025, 12, 20, 19], [2026, 1, 15, 26],
      [2026, 2, 5, 21], [2026, 2, 25, 40], [2026, 3, 15, 18]] }
  ])('allocates January once per covered day with $name', ({ year, bills }) => {
    const meterData = bills.map(([year, month, day, amount], index) => reading({ guid: `bill-${index}`, year, month, day,
      totalEnergyUse: amount, totalCost: amount * 2 }));
    const { snapshot, request, source } = setup({}, { meters: [meter({ meterReadingDataApplication: 'backward' })], meterData });
    const projection = canonicalProjection(snapshot, false);
    const january = projection.meters[0].monthlyData.find(row => row.year === year && row.monthNumValue === 0)!;
    expect(january.hasMeterData).toBe(true);
    expect(january.energyUse).toBeCloseTo(31);
    expect(january.energyCost).toBeCloseTo(62);
    expect(prepareCalendarizedObservations(snapshot.meters[0], meterData, source)(year, 0, january.energyUse).appliedDays).toBe(31);
    const monthly = ready(resolveCalendarizedUtility(snapshot, request, projection.meters));
    const observed = Object.values(monthly.rows.find(row => row.periodKey === `${year}-01`)!.values)[0];
    expect(observed).toMatchObject({ state: 'observed', partial: false });
    expect(observed.value).toBeCloseTo(31);
  });

  it('uses the latest authoritative backward-calendarized month rather than an unprojected bill month', () => {
    const { snapshot, request } = setup({}, {
      meters: [meter({ meterReadingDataApplication: 'backward' })],
      meterData: [1, 2, 3, 4].map((month, index) => reading({ guid: `partial-${index}`, year: 2026, month, day: 15, totalEnergyUse: 30, totalCost: 60 }))
    });
    const projection = canonicalProjection(snapshot, false);
    const result = ready(resolveCalendarizedUtility(snapshot, { ...request, chart: { kind: 'time-series', interval: 'yearly', defaultTraceType: 'line', stack: 'none', yearToDate: true }, dateContext: { calendarDate: '2030-12-31' } }, projection.meters));
    expect(result.yearToDate).toMatchObject({ anchor: '2026-03-31', monthCount: 3 });
    expect(result.rows[0].end).toBe('2026-03-31');
    expect(Object.values(result.rows[0].values)[0]).toMatchObject({ state: 'observed', partial: true });
    expect(Object.values(result.rows[0].values)[0].value).toBeCloseTo(projection.meters[0].monthlyData.reduce((sum, row) => sum + row.energyUse, 0));
  });
  it('converts mixed consumption quantities independently through chart display units', () => {
    const selected = [meter({ meterReadingDataApplication: 'fullMonth' }), meter({ guid: 'water', source: 'Water Intake', startingUnit: 'gal', meterReadingDataApplication: 'fullMonth' })];
    const { snapshot, request } = setup({ measure: 'consumption', settings: { quantityUnits: { energy: 'MWh', volume: 'kgal' } }, selection: { kind: 'fixed', resource: 'meter', guids: ['meter-a', 'water'] } },
      { meters: selected, meterData: [reading({ totalEnergyUse: 10 }), reading({ guid: 'water-bill', meterId: 'water', totalVolume: 1000 })] });
    const projected = [project(snapshot, [10]), calendarizedMeter(selected[1], [monthlyData({ year: 2026, monthNumValue: 0, date: new Date(2026, 0, 1), energyConsumption: 1000 })], { consumptionUnit: 'gal' })];
    const resolved = ready(resolveCalendarizedUtility(snapshot, request, projected));
    expect(resolved.series.map(series => series.unit)).toEqual(['MWh', 'kgal']);
    expect(Object.values(resolved.rows[0].values).map(value => value.value)).toEqual([0.01, 1]);
    const source = request.source as UtilityVisualizationSource;
    const definition = { ...utilityVisualizationFixture(), sources: [source], chart: request.chart, series: selected.map((meter, index) => ({ id: meter.guid, sourceId: source.id, metric: 'consumption', resourceGuid: meter.guid, axis: index ? 'right' as const : 'left' as const })) };
    const complete = { ...request, series: definition.series };
    expect(checkVisualizationCompatibility(definition, [{ request: complete, capabilities: utilityCapabilities(source), chartSupport: utilityChartSupport(source, request.chart), resolution: resolveCalendarizedUtility(snapshot, complete, projected) }]).state).toBe('compatible');
  });
  function setup(options: Partial<UtilityVisualizationSource> = {}, overrides: Partial<AccountWorkspaceSnapshot> = {}) {
    const definition = utilityVisualizationFixture();
    const source: UtilityVisualizationSource = { ...definition.sources[0] as UtilityVisualizationSource,
      settings: { unit: { kind: 'owner' }, energyTreatment: { kind: 'pinned', value: 'site' } }, ...options };
    const original = visualizationSnapshot();
    const snapshot: AccountWorkspaceSnapshot = { ...original, account: { ...original.account, energyUnit: 'kWh', volumeLiquidUnit: 'gal', fiscalYear: 'calendarYear' },
      facilities: [...original.facilities, { ...original.facilities[0], guid: 'facility-b' }].map(facility => ({ ...facility, eGridSubregion: 'US' })),
      customEmissions: [{ ...getNewAccountEmissionsItem('account-a'), subregion: 'US',
        locationEmissionRates: [{ year: 2026, CO2: 0, CH4: 0, N2O: 0, co2Emissions: 0 }], residualEmissionRates: [{ year: 2026, CO2: 0, CH4: 0, N2O: 0, co2Emissions: 0 }] }],
      meters: [meter({ meterReadingDataApplication: 'fullMonth' })], meterData: [reading({})], ...overrides };
    const request: VisualizationSourceRequest = { identity: { accountGuid: snapshot.account.guid, workspaceRevision: 1, definitionGuid: 'visualization-a', definitionRevision: 1,
      requestId: 'monthly-a', scope: resolveVisualizationFacilities(definition, snapshot.facilities).scope, sourceId: source.id }, source,
      chart: { kind: 'time-series', defaultTraceType: 'line', interval: 'monthly', stack: 'none' }, period: { kind: 'all-history' }, comparison: { kind: 'none' },
      series: [{ id: 'shown', sourceId: source.id, metric: utilityMeasureKey(source), axis: 'left' }], dateContext: { calendarDate: '2026-11-12', latestDataDate: '2026-03-31' } };
    return { source, snapshot, request };
  }
  function ready(resolution: VisualizationSourceResolution) {
    expect(resolution.state, 'message' in resolution ? resolution.message : undefined).toBe('ready');
    if (resolution.state !== 'ready' || resolution.resolved.data.kind !== 'time-series') throw new Error('Expected ready time-series.');
    return { ...resolution.resolved, rows: resolution.resolved.data.rows };
  }
  function project(snapshot: AccountWorkspaceSnapshot, values = [10], meterIndex = 0): CalanderizedMeter {
    return calendarizedMeter(snapshot.meters[meterIndex], values.map((value, index) => monthlyData({ monthNumValue: index, year: 2026,
      date: new Date(2026, index, 1), energyUse: value, energyConsumption: value, energyCost: value })), { energyUnit: 'kWh', consumptionUnit: 'kWh' });
  }
  function canonicalProjection(snapshot: AccountWorkspaceSnapshot, includeEmissions: boolean, emissionsRates?: readonly SubregionEmissions[], energyIsSource = false) {
    const built = buildWorkspaceCalendarizationRequest(snapshot), p = built.payload;
    const ratesUsed = emissionsRates ?? p.co2Emissions;
    const calculated = getCalanderizedMeterData(p.meters, p.allMeterData, p.accountOrFacility, p.monthDisplayShort,
      p.calanderizationOptions, [...ratesUsed], p.customFuels, p.facilities, p.assessmentReportVersion, p.customGWPs);
    const projection = projectWorkspaceCalendarization({ state: 'ready', accountGuid: snapshot.account.guid, inputFingerprint: built.inputFingerprint, meters: calculated }, snapshot,
      { context: { kind: 'account', guid: snapshot.account.guid }, meterGuids: snapshot.meters.map(item => item.guid), energyIsSource, includeEmissions });
    expect(projection.state).toBe('ready');
    expect(projection.projection?.includeEmissions).toBe(includeEmissions);
    return { ...projection, emissionsRates: ratesUsed };
  }
  function firstValue(resolution: VisualizationSourceResolution) { return Object.values(ready(resolution).rows[0].values)[0]; }

  it('retains authoritative values and explicit source identities without mutating inputs', () => {
    const { snapshot, request } = setup();
    const meters = [project(snapshot)], before = structuredClone({ snapshot, meters });
    const result = resolveCalendarizedUtility(snapshot, request, meters), actual = ready(result);
    expect(result.identity).toBe(request.identity);
    expect(actual.rows[0]).toMatchObject({ periodKey: '2026-01', start: '2026-01-01', end: '2026-01-31' });
    expect(Object.values(actual.rows[0].values)[0]).toEqual({ state: 'observed', value: 10, provenance: 'measured', partial: false });
    expect(actual.series[0]).toMatchObject({ resourceGuid: 'meter-a', unit: 'kWh', dimension: 'energy' });
    expect(actual.references).toContainEqual(expect.objectContaining({ kind: 'meter', id: 'meter-a' }));
    expect({ snapshot, meters }).toEqual(before);
  });
  it.each(['site', 'source'] as const)('keeps %s treatment in metadata without adding it to series labels', treatment => {
    const { snapshot, request, source } = setup({ settings: { energyTreatment: { kind: 'pinned', value: treatment } } });
    const catalog = discoverUtilitySeries(snapshot, request.identity.scope, source);
    const projected = ready(resolveCalendarizedUtility(snapshot, request, [{ ...project(snapshot), energyIsSource: treatment === 'source' }])).series;
    expect(catalog[0]).toMatchObject({ label: snapshot.meters[0].name, energyTreatment: treatment });
    expect(projected[0]).toMatchObject({ label: catalog[0].label, energyTreatment: treatment });
  });

  it('matches the actual canonical full-month workspace request and owner projection', () => {
    const { snapshot, request } = setup();
    const built = buildWorkspaceCalendarizationRequest(snapshot), p = built.payload;
    const calculated = getCalanderizedMeterData(p.meters, p.allMeterData, p.accountOrFacility, p.monthDisplayShort,
      p.calanderizationOptions, p.co2Emissions, p.customFuels, p.facilities, p.assessmentReportVersion, p.customGWPs);
    const projection = projectWorkspaceCalendarization({ state: 'ready', accountGuid: snapshot.account.guid, inputFingerprint: built.inputFingerprint, meters: calculated }, snapshot,
      { context: { kind: 'account', guid: snapshot.account.guid }, meterGuids: ['meter-a'], energyIsSource: false, includeEmissions: false });
    expect(projection.state).toBe('ready');
    const result = firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters));
    expect(result.state).toBe('observed'); if (result.state === 'observed') expect(result.value).toBeCloseTo(10, 10);
  });
  it.each(['energy', 'cost'] as const)('isolates an invalid saved energy unit while preserving independent %s contributions', measure => {
    const { snapshot, request } = setup({ measure, groupBy: 'total', selection: { kind: 'rule', resource: 'meter', filter: {} } }, {
      meters: [meter({ guid: 'good', name: 'Valid meter', meterReadingDataApplication: 'fullMonth' }),
        meter({ guid: 'bad', name: 'Invalid unit meter', energyUnit: 'invalid-unit', meterReadingDataApplication: 'fullMonth' })],
      meterData: [reading({ guid: 'good-bill', meterId: 'good', totalEnergyUse: 10, totalCost: 20 }), reading({ guid: 'bad-bill', meterId: 'bad', totalEnergyUse: 10, totalCost: 20 })]
    });
    const projection = canonicalProjection(snapshot, false), actual = ready(resolveCalendarizedUtility(snapshot, request, projection.meters));
    const observation = Object.values(actual.rows[0].values)[0];
    expect(observation).toMatchObject({ state: 'observed', partial: measure === 'energy' });
    if (observation.state === 'observed') expect(observation.value).toBeCloseTo(measure === 'energy' ? 10 : 40, 10);
    if (measure === 'energy') expect(actual.quality.warnings).toContainEqual(expect.stringContaining('Invalid unit meter (bad): Invalid or incompatible saved invalid-unit'));
  });
  it.each(['water', 'other', 'mobile-volume', 'mobile-distance'] as const)('rejects failed saved-unit conversions in canonical %s consumption', kind => {
    const selected = kind === 'water' ? meter({ source: 'Water Intake', startingUnit: 'invalid-unit', meterReadingDataApplication: 'fullMonth' })
      : kind === 'other' ? meter({ source: 'Other', startingUnit: 'invalid-unit', meterReadingDataApplication: 'fullMonth' })
        : meter({ source: 'Other Fuels', scope: 2, vehicleCategory: 2, vehicleType: 1, vehicleFuel: 'Diesel', startingUnit: 'gal',
          vehicleCollectionType: kind === 'mobile-volume' ? 1 : 2, vehicleCollectionUnit: kind === 'mobile-volume' ? 'invalid-unit' : 'gal',
          vehicleDistanceUnit: kind === 'mobile-distance' ? 'invalid-unit' : 'mi', meterReadingDataApplication: 'fullMonth' });
    const unit = kind === 'mobile-distance' ? 'mi' : 'gal';
    const { snapshot, request } = setup({ measure: 'consumption', settings: { unit: { kind: 'pinned', value: unit } } },
      { meters: [selected], meterData: [reading({ totalVolume: 100, totalEnergyUse: 10, vehicleFuelEfficiency: 25 })] });
    const projection = canonicalProjection(snapshot, false);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters))).toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('saved invalid-unit') });
  });

  it.each([undefined, NaN, Infinity])('does not publish a normalized cost zero when saved input is %s', invalid => {
    const { snapshot, request } = setup({ measure: 'cost' }, { meterData: [reading({ totalCost: invalid })] });
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [project(snapshot, [0])]))).toMatchObject({ state: 'missing', value: null });
  });

  it('preserves actual zero and negative bill credits', () => {
    for (const value of [0, -10]) {
      const { snapshot, request } = setup({ measure: 'cost' }, { meterData: [reading({ totalCost: value })] });
      expect(firstValue(resolveCalendarizedUtility(snapshot, request, [project(snapshot, [value])]))).toMatchObject({ state: 'observed', value, partial: false });
    }
  });
  it.each([
    { label: 'water ignores unrelated negative energy', measure: 'consumption', utility: 'Water Intake', energy: -1, volume: 100, permitted: false, available: true, expected: 100 },
    { label: 'energy ignores unrelated negative volume', measure: 'energy', utility: 'Electricity', energy: 10, volume: -1, permitted: false, available: true, expected: 10 },
    { label: 'water rejects negative required volume', measure: 'consumption', utility: 'Water Intake', energy: 10, volume: -100, permitted: false, available: false, expected: -100 },
    { label: 'energy rejects negative required energy', measure: 'energy', utility: 'Electricity', energy: -10, volume: 100, permitted: false, available: false, expected: -10 },
    { label: 'water retains permitted signed volume', measure: 'consumption', utility: 'Water Intake', energy: 10, volume: -100, permitted: true, available: true, expected: -100 },
    { label: 'energy retains permitted signed energy', measure: 'energy', utility: 'Electricity', energy: -10, volume: 100, permitted: true, available: true, expected: -10 }
  ] as const)('$label in the real canonical monthly pipeline', item => {
    const selected = meter({ source: item.utility, startingUnit: item.utility === 'Water Intake' ? 'gal' : 'kWh',
      canBeNegative: item.permitted, meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request } = setup({ measure: item.measure }, { meters: [selected], meterData: [reading({ totalEnergyUse: item.energy, totalVolume: item.volume })] });
    const projection = canonicalProjection(snapshot, false);
    const actual = firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters));
    if (!item.available) expect(actual).toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('Negative') });
    else {
      expect(actual.state).toBe('observed');
      if (actual.state === 'observed') expect(actual.value).toBeCloseTo(item.expected, 10);
    }
  });

  it('uses real missing observations for absent months and preserves estimated coverage', () => {
    const { snapshot, request } = setup({}, { meterData: [reading({}), reading({ guid: 'march', month: 3, isEstimated: true })] });
    const meterProjection = project(snapshot, [10, 0, 10]);
    const actual = ready(resolveCalendarizedUtility(snapshot, request, [{ ...meterProjection, monthlyData: meterProjection.monthlyData.map((data, index) => ({ ...data, readingType: index === 2 ? 'estimated' : 'metered' })) }]));
    expect(actual.rows).toHaveLength(3);
    expect(Object.values(actual.rows[1].values)[0]).toMatchObject({ state: 'missing', value: null });
    expect(Object.values(actual.rows[2].values)[0]).toMatchObject({ state: 'observed', provenance: 'estimated' });
    expect(actual.quality.warnings).toContainEqual(expect.stringContaining('2026-02'));
  });

  it('qualifies valid source subtotals and identifies omitted meter periods', () => {
    const { snapshot, request } = setup({ groupBy: 'total', selection: { kind: 'rule', resource: 'meter', filter: {} } },
      { meters: [meter({ guid: 'a', name: 'Good', meterReadingDataApplication: 'fullMonth' }), meter({ guid: 'b', name: 'Missing', meterReadingDataApplication: 'fullMonth' })], meterData: [reading({ meterId: 'a' })] });
    const actual = ready(resolveCalendarizedUtility(snapshot, request, [project(snapshot, [10], 0), project(snapshot, [0], 1)]));
    expect(Object.values(actual.rows[0].values)[0]).toMatchObject({ state: 'observed', value: 10, partial: true });
    expect(actual.quality.warnings).toContainEqual(expect.stringContaining('Missing (b)'));
    expect(actual.series[0].contributionKeys).toHaveLength(2);
  });

  it('does not fabricate total zero when every selected contribution is invalid', () => {
    const { snapshot, request } = setup({ measure: 'cost', groupBy: 'total' }, { meterData: [reading({ totalCost: NaN })] });
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [project(snapshot, [0])]))).toMatchObject({ state: 'missing', value: null });
  });

  it('validates physical consumption conversions and rejects mixed utility totals', () => {
    const water = meter({ source: 'Water Intake', startingUnit: 'gal', meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request } = setup({ measure: 'consumption', settings: { unit: { kind: 'pinned', value: 'kgal' } } },
      { meters: [water], meterData: [reading({ totalVolume: 1000 })] });
    const projected = { ...project(snapshot, [1000]), consumptionUnit: 'gal' };
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [projected]))).toMatchObject({ state: 'observed', value: 1 });
    expect(resolveCalendarizedUtility(snapshot, { ...request, source: { ...request.source, settings: { unit: { kind: 'pinned', value: 'kWh' } } } }, [projected]).state).toBe('unsupported');
    const mixed = { ...snapshot, meters: [water, meter({ guid: 'gas', source: 'Natural Gas', startingUnit: 'SCF' })] };
    expect(resolveCalendarizedUtility(mixed, { ...request, source: { ...request.source, groupBy: 'total', selection: { kind: 'rule', resource: 'meter', filter: {} } } as UtilityVisualizationSource }, [projected]).state).toBe('unsupported');
  });

  it('rolls up complete actual fiscal intervals and marks missing months partial', () => {
    const original = visualizationSnapshot();
    const { snapshot, request } = setup({}, { account: { ...original.account, energyUnit: 'kWh', fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: true } });
    const actual = ready(resolveCalendarizedUtility(snapshot, { ...request, chart: { kind: 'time-series', defaultTraceType: 'bar', interval: 'yearly', stack: 'none' }, period: { kind: 'fiscal-year', year: 2026 } }, [project(snapshot)]));
    expect(actual.rows).toHaveLength(1);
    expect(actual.rows[0]).toMatchObject({ periodKey: 'FY2026', start: '2025-07-01', end: '2026-06-30' });
    expect(actual.periods[0]).toMatchObject({ fiscalYear: 2026, basis: 'fiscal', interval: 'yearly' });
    expect(Object.values(actual.rows[0].values)[0]).toMatchObject({ state: 'observed', value: 10, partial: true });
  });

  it('retains original comparison dates, including a missing comparison year', () => {
    const { snapshot, request } = setup();
    const actual = ready(resolveCalendarizedUtility(snapshot, { ...request, period: { kind: 'fixed', start: '2026-01-01', end: '2026-01-31', basis: 'calendar' }, comparison: { kind: 'previous-year', basis: 'calendar' } }, [project(snapshot)]));
    expect(actual.rows.map(row => [row.role, row.start, row.end])).toEqual([['primary', '2026-01-01', '2026-01-31'], ['comparison', '2025-01-01', '2025-01-31']]);
    expect(Object.values(actual.rows[1].values)[0]).toMatchObject({ state: 'missing', value: null });
  });

  it.each(['energy', 'cost'] as const)('matches canonical full-year %s totals rather than redistributing them again', measure => {
    const selectedMeter = meter({ meterReadingDataApplication: 'fullYear' });
    const { snapshot, request } = setup({ measure }, { meters: [selectedMeter], meterData: [reading({ totalEnergyUse: 120, totalCost: 240 })] });
    const canonical = getCalanderizedMeterData([...snapshot.meters], structuredClone([...snapshot.meterData]), snapshot.account, false, { energyIsSource: false, neededUnits: 'kWh' },
      [...snapshot.customEmissions], [...snapshot.customFuels], [...snapshot.facilities], snapshot.account.assessmentReportVersion, [...snapshot.customGWPs]);
    const actual = ready(resolveCalendarizedUtility(snapshot, { ...request, chart: { kind: 'time-series', defaultTraceType: 'line', interval: 'yearly', stack: 'none' } }, canonical));
    expect(Object.values(actual.rows[0].values)[0]).toMatchObject({ state: 'observed', value: measure === 'energy' ? 120 : 240, partial: false });
  });
  it.each(['energy', 'cost'] as const)('retains full multi-year backward %s history beyond the four help-illustration markers', measure => {
    const selectedMeter = meter({ meterReadingDataApplication: 'backward' });
    const bills = Array.from({ length: 27 }, (_, index) => reading({ guid: `bill-${index}`, year: 2023 + Math.floor(index / 12), month: index % 12 + 1,
      day: 15, totalEnergyUse: 100 + index, totalCost: 1000 + index }));
    const { snapshot, request } = setup({ measure }, { meters: [selectedMeter], meterData: bills });
    const canonical = getCalanderizedMeterData([...snapshot.meters], structuredClone([...snapshot.meterData]), snapshot.account, false,
      { energyIsSource: false, neededUnits: 'kWh' }, [...snapshot.customEmissions], [...snapshot.customFuels], [...snapshot.facilities], snapshot.account.assessmentReportVersion, [...snapshot.customGWPs]);
    const actual = ready(resolveCalendarizedUtility(snapshot, request, canonical));
    expect(actual.rows.length).toBeGreaterThan(24);
    expect(actual.rows.map(row => Object.values(row.values)[0])).toEqual(canonical[0].monthlyData.map(month => ({ state: 'observed',
      value: measure === 'energy' ? month.energyUse : month.energyCost, provenance: 'measured', partial: false })));
    expect(actual.quality.partial).toBe(false);
  });

  it.each(['location-emissions', 'market-emissions'] as const)('projects canonical %s only when calculation inputs and explicit inclusion evidence are present', measure => {
    const { snapshot, request } = setup({ measure });
    const projected = project(snapshot);
    const included = { ...projected, showElectricalEmissions: true, monthlyData: projected.monthlyData.map(data => ({ ...data, totalWithLocationEmissions: 2, totalWithMarketEmissions: 3 })) };
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [included], { includeEmissions: true }))).toMatchObject({ state: 'observed', value: measure === 'location-emissions' ? 2 : 3 });
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [included]))).toMatchObject({ state: 'missing', reason: expect.stringContaining('not included') });
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [included], { includeEmissions: false }))).toMatchObject({ state: 'missing', reason: expect.stringContaining('not included') });
    expect(firstValue(resolveCalendarizedUtility({ ...snapshot, meters: [{ ...snapshot.meters[0],
      ...(measure === 'location-emissions' ? { locationGHGMultiplier: undefined } : { marketGHGMultiplier: undefined }) }] }, request, [included], { includeEmissions: true })))
      .toMatchObject({ state: 'missing', reason: expect.stringContaining('multipliers') });
  });
  it.each(['location-emissions', 'market-emissions'] as const)('requires actual grid coverage for canonical %s, including fallback and true zero', measure => {
    const original = visualizationSnapshot();
    const { snapshot, request } = setup({ measure }, { customEmissions: [], facilities: original.facilities.map(item => ({ ...item, eGridSubregion: 'AKGD' })) });
    const rates: SubregionEmissions[] = [{ subregion: 'AKGD', locationEmissionRates: [{ year: 2025, CO2: 400, CH4: 0, N2O: 0 }],
      residualEmissionRates: [{ year: 2025, CO2: 700, CH4: 0, N2O: 0 }] }];
    const projection = canonicalProjection(snapshot, true, rates);
    const actual = firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters, { includeEmissions: true, emissionsRates: projection.emissionsRates }));
    expect(actual.state).toBe('observed');
    if (actual.state === 'observed') expect(actual.value).toBeCloseTo(measure === 'location-emissions' ? 0.004 : 0.007, 10);
    const fallback = canonicalProjection(snapshot, true, []);
    expect(fallback.meters[0].monthlyData[0].totalWithLocationEmissions).toBe(0);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, fallback.meters, { includeEmissions: true, emissionsRates: fallback.emissionsRates })))
      .toMatchObject({ state: 'missing', value: null, reason: expect.stringContaining('coverage') });
    const zero = { year: 2026, CO2: 0, CH4: 0, N2O: 0, co2Emissions: 0 };
    const zeroProjection = canonicalProjection(snapshot, true, [{ subregion: 'AKGD', locationEmissionRates: [zero], residualEmissionRates: [zero] }]);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, zeroProjection.meters, { includeEmissions: true, emissionsRates: zeroProjection.emissionsRates })))
      .toMatchObject({ state: 'observed', value: 0, partial: false });
  });

  it.each([
    ['location-emissions', 10], ['market-emissions', 10], ['location-emissions', 0], ['market-emissions', 0]
  ] as const)('retains canonical purchased-steam %s at energy %s despite absent display flags', (measure, energy) => {
    const steam = meter({ source: 'Other Energy', fuel: 'Purchased Steam', startingUnit: 'lb', energyUnit: 'MMBtu', meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request } = setup({ measure }, { meters: [steam], meterData: [reading({ totalEnergyUse: energy, totalVolume: energy * 100 })] });
    const before = structuredClone(snapshot), included = canonicalProjection(snapshot, true);
    const selected = included.meters[0];
    expect([selected.showElectricalEmissions, selected.showOtherScope2Emissions, selected.showStationaryEmissions,
      selected.showFugitiveEmissions, selected.showProcessEmissions, selected.showMobileEmissions].some(Boolean)).toBe(false);
    const actual = firstValue(resolveCalendarizedUtility(snapshot, request, included.meters, { includeEmissions: included.projection!.includeEmissions }));
    expect(actual.state).toBe('observed');
    if (actual.state === 'observed') expect(actual.value).toBeCloseTo(energy * 66.3985 / 1000, 10);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, included.meters))).toMatchObject({ state: 'missing', reason: expect.stringContaining('not included') });
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, included.meters, { includeEmissions: false }))).toMatchObject({ state: 'missing', reason: expect.stringContaining('not included') });
    const omitted = canonicalProjection(snapshot, false);
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, omitted.meters, { includeEmissions: omitted.projection!.includeEmissions }))).toMatchObject({ state: 'missing', value: null });
    expect(snapshot).toEqual(before);
  });

  it.each([
    [5, 'location-emissions'], [5, 'market-emissions'], [6, 'location-emissions'], [6, 'market-emissions']
  ] as const)('projects canonical scope-%s %s from required volume without unrelated saved energy', (scope, measure) => {
    const process = meter({ source: 'Other', scope, globalWarmingPotentialOption: 101, startingUnit: 'kg', meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request } = setup({ measure }, { meters: [process], meterData: [reading({ totalEnergyUse: undefined, totalVolume: 100, isEstimated: true })] });
    const projection = canonicalProjection(snapshot, true);
    const actual = firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters, { includeEmissions: projection.projection!.includeEmissions }));
    expect(actual).toMatchObject({ state: 'observed', provenance: 'estimated', partial: false });
    if (actual.state === 'observed') expect(actual.value).toBeCloseTo(0.1, 10);
    const missing = { ...snapshot, meterData: [{ ...snapshot.meterData[0], totalVolume: undefined }] };
    const missingProjection = canonicalProjection(missing, true);
    expect(firstValue(resolveCalendarizedUtility(missing, request, missingProjection.meters, { includeEmissions: true }))).toMatchObject({ state: 'missing', value: null });
    const negative = { ...snapshot, meterData: [{ ...snapshot.meterData[0], totalVolume: -100 }] };
    expect(firstValue(resolveCalendarizedUtility(negative, request, canonicalProjection(negative, true).meters, { includeEmissions: true }))).toMatchObject({ state: 'missing', reason: expect.stringContaining('Negative') });
    const retired = { ...snapshot, meters: [{ ...process, noLongerInUse: true, noLongerInUseYear: 2025, noLongerInUseMonth: 11 }] };
    expect(firstValue(resolveCalendarizedUtility(retired, request, canonicalProjection(retired, true).meters, { includeEmissions: true }))).toMatchObject({ state: 'excluded', reason: expect.stringContaining('Retired') });
  });

  it.each(['location-emissions', 'market-emissions'] as const)('projects canonical mobile %s from fuel volume without an unrelated saved energy field', measure => {
    const mobile = meter({ source: 'Other Fuels', scope: 2, vehicleCategory: 1, vehicleFuel: 'Diesel', vehicleCollectionType: 1,
      vehicleCollectionUnit: 'gal', startingUnit: 'gal', energyUnit: 'MMBtu', meterReadingDataApplication: 'fullMonth' });
    const { snapshot, request } = setup({ measure }, { meters: [mobile], meterData: [reading({ totalEnergyUse: undefined, totalVolume: 100 })] });
    const projection = canonicalProjection(snapshot, true);
    const actual = firstValue(resolveCalendarizedUtility(snapshot, request, projection.meters, { includeEmissions: projection.projection!.includeEmissions }));
    const reference = projection.meters[0].monthlyData[0];
    expect(actual.state).toBe('observed');
    if (actual.state === 'observed') {
      expect(actual.value).toBeGreaterThan(1);
      expect(actual.value).toBeCloseTo(measure === 'location-emissions' ? reference.totalWithLocationEmissions : reference.totalWithMarketEmissions, 10);
    }
  });

  it('keeps retirement and unsafe duplicate monthly results visible', () => {
    const retired = meter({ meterReadingDataApplication: 'fullMonth', noLongerInUse: true, noLongerInUseYear: 2026, noLongerInUseMonth: 0 });
    const { snapshot, request } = setup({}, { meters: [retired], meterData: [reading({})] });
    const projected = project(snapshot, [10, 0]);
    const actual = ready(resolveCalendarizedUtility(snapshot, request, [projected]));
    expect(Object.values(actual.rows[1].values)[0]).toMatchObject({ state: 'excluded', reason: expect.stringContaining('Retired') });
    const duplicate = { ...projected, monthlyData: [...projected.monthlyData, projected.monthlyData[0]] };
    expect(firstValue(resolveCalendarizedUtility(snapshot, request, [duplicate]))).toMatchObject({ state: 'missing', reason: expect.stringContaining('Duplicate') });
  });

  it('converts only the primary and comparison months and keeps sparse and duplicate evidence', () => {
    const { snapshot, request } = setup({}, { meterData: [reading({}), reading({ guid: 'june', month: 6 }),
      reading({ guid: 'july-previous', year: 2025, month: 7, totalEnergyUse: 0 })] });
    const fixed: VisualizationSourceRequest = { ...request, period: { kind: 'fixed', start: '2026-06-10', end: '2026-07-19', basis: 'calendar' },
      comparison: { kind: 'previous-year', basis: 'calendar' } };
    const baseMeter = project(snapshot);
    const month = (year: number, monthNumValue: number, energyUse: number) =>
      monthlyData({ year, monthNumValue, energyUse, date: new Date(year, monthNumValue, 1) });
    const canonical = [{ ...baseMeter, energyUnit: 'MMBtu', monthlyData: [
      month(2025, 6, 0), month(2026, 0, 2), month(2026, 5, 3), month(2026, 5, 3), month(2026, 8, 4)
    ] }];
    const convertedMonths: string[] = [];
    const projectSlice = (meters: readonly CalanderizedMeter[]) => projectWorkspaceCalendarization(
      { state: 'ready', accountGuid: snapshot.account.guid, inputFingerprint: 'test', meters }, snapshot, {
        context: { kind: 'account', guid: snapshot.account.guid }, energyUnit: 'kWh', energyIsSource: false, includeEmissions: false
      });
    const result = resolveCalendarizedUtility(snapshot, fixed, canonical, undefined, meters => {
      convertedMonths.push(...meters.flatMap(meter => meter.monthlyData.map(row => `${row.year}/${row.monthNumValue + 1}`)));
      return projectSlice(meters);
    });
    expect(convertedMonths.sort()).toEqual(['2025/7', '2026/6', '2026/6']);
    expect(result).toEqual(resolveCalendarizedUtility(snapshot, fixed, projectSlice(canonical).meters));
    expect(ready(result).rows.map(row => Object.values(row.values)[0])).toEqual([
      expect.objectContaining({ state: 'missing', reason: expect.stringContaining('Duplicate') }),
      expect.objectContaining({ state: 'missing', value: null }),
      expect.objectContaining({ state: 'missing', value: null }),
      expect.objectContaining({ state: 'observed', value: 0 })
    ]);
  });

  it('blocks missing anchors and bounds dense projection work', () => {
    const { snapshot, request } = setup();
    expect(resolveCalendarizedUtility({ ...snapshot, meters: [] }, request, []).state).toBe('missing-source');
    const tooLarge: VisualizationSourceRequest = { ...request, period: { kind: 'fixed', start: '1000-01-01', end: '9999-12-31', basis: 'calendar' } };
    const rejectConversion = () => { throw new Error('Oversized chart attempted display projection'); };
    expect(resolveCalendarizedUtility(snapshot, tooLarge, [project(snapshot)], undefined, rejectConversion))
      .toMatchObject({ state: 'unsupported', projectionLimit: expect.any(Object), message: expect.stringContaining('too large') });
  });

  it('requires an explicit matching fiscal basis for yearly comparisons rather than silently reinterpreting calendar years', () => {
    const original = visualizationSnapshot();
    const { snapshot, request } = setup({}, { account: { ...original.account, energyUnit: 'kWh', fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: true } });
    expect(resolveCalendarizedUtility(snapshot, { ...request, chart: { kind: 'time-series', defaultTraceType: 'line', interval: 'yearly', stack: 'none' }, comparison: { kind: 'previous-year', basis: 'calendar' } }, [project(snapshot)]))
      .toMatchObject({ state: 'unsupported', message: expect.stringContaining('same calendar or fiscal basis') });
  });
});
