import { calendarizedMeter, meter, monthlyData, reading } from '@app/v1/data/meters/facility-meters.testing';
import { HomeUtilityCoverage } from '@app/v1/home/display/home-utility-coverage.service';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import { homeFacilityTotalColumns } from '@domain/home/home-facility-totals';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { observedCalendarizedUtilityMonths } from '@domain/visualizations/utility/utility-calendarized';
import { civilMonthIndex } from '@domain/visualizations/visualization-periods';

describe('Overview utility history Worker in Chromium', () => {
  afterEach(() => vi.restoreAllMocks());

  it('offloads dense history with matching energy, intake and cost dates and terminates on cancellation', async () => {
    const realWorker = globalThis.Worker;
    const pendingWorkers: Worker[] = [];
    vi.spyOn(globalThis, 'Worker').mockImplementation(function (url, options) {
      const original = new URL(url, location.href), filename = original.pathname.split('/').at(-1)!;
      const worker = new realWorker(/^worker-[\w-]+\.js$/.test(filename) ? new URL(`/${filename}`, original) : original, options);
      vi.spyOn(worker, 'terminate');
      pendingWorkers.push(worker);
      return worker;
    });

    const initial = visualizationSnapshot();
    const owner = { kind: 'account' as const, guid: initial.account.guid };
    const accountsMeters = Array.from({ length: 100 }, (_, index) => meter({ guid: `energy-${index}`, meterReadingDataApplication: 'fullMonth' }));
    const water = meter({ guid: 'water', source: 'Water Intake', startingUnit: 'gal', meterReadingDataApplication: 'fullMonth' });
    const cost = meter({ guid: 'cost', includeInEnergy: false, meterReadingDataApplication: 'fullMonth' });
    const misplaced = meter({ guid: 'misplaced', includeInEnergy: false, meterReadingDataApplication: 'fullMonth' });
    const retired = meter({ guid: 'retired', meterReadingDataApplication: 'fullMonth', noLongerInUse: true, noLongerInUseYear: 2023, noLongerInUseMonth: 2 });
    const dates = Array.from({ length: 120 }, (_, index) => monthlyData({ year: 2020 + Math.floor(index / 12), monthNumValue: index % 12, energyUse: 0 }));
    const snapshot = { ...initial, meters: [...accountsMeters, water, cost, misplaced, retired], meterData: [
      ...accountsMeters.map(input => reading({ guid: `bill-${input.guid}`, meterId: input.guid, year: 2024, month: 1, totalEnergyUse: 0, totalCost: undefined })),
      reading({ guid: 'water-zero', meterId: water.guid, year: 2024, month: 2, totalEnergyUse: undefined, totalVolume: 0, totalCost: undefined }),
      reading({ guid: 'cost-zero', meterId: cost.guid, year: 2024, month: 3, totalEnergyUse: undefined, totalCost: 0 }),
      reading({ guid: 'cost-owned', meterId: misplaced.guid, year: 2024, month: 4, totalEnergyUse: undefined, totalCost: 100 }),
      reading({ guid: 'cost-wrong-owner', meterId: misplaced.guid, year: 2024, month: 4, day: 30, accountId: 'other-account', totalEnergyUse: undefined, totalCost: 100 }),
      reading({ guid: 'retired-zero', meterId: retired.guid, year: 2025, month: 6, totalEnergyUse: 0, totalCost: undefined })
    ] };
    const base: WorkspaceCalendarizationBaseResult = { state: 'ready', accountGuid: initial.account.guid, inputFingerprint: 'home-history-test', meters: [
      ...accountsMeters.map(input => calendarizedMeter(input, dates)),
      calendarizedMeter(water, [monthlyData({ year: 2024, monthNumValue: 1, energyConsumption: 0 })], { consumptionUnit: 'gal' }),
      calendarizedMeter(cost, [monthlyData({ year: 2024, monthNumValue: 2, energyCost: 0 })]),
      calendarizedMeter(misplaced, [monthlyData({ year: 2024, monthNumValue: 3, energyCost: 200 })]),
      calendarizedMeter(retired, [monthlyData({ year: 2025, monthNumValue: 5, energyUse: 0 })])
    ] };
    const scope = homeUtilityScope(owner, snapshot);
    const sources = homeFacilityTotalColumns(snapshot, owner).flatMap(column => column.source ? [column.source] : []);
    const expected = observedCalendarizedUtilityMonths(snapshot, scope, sources, base.meters);
    expect(expected).toEqual(['2024-01-01', '2024-02-01', '2024-03-01'].map(civilMonthIndex));

    const coverage = new HomeUtilityCoverage();
    await expect(coverage.calculate(snapshot, base, scope, sources, 'history', new AbortController().signal)).resolves.toEqual(expected);
    expect(pendingWorkers).toHaveLength(1);
    expect(pendingWorkers[0].terminate).toHaveBeenCalledOnce();

    const controller = new AbortController();
    const pending = coverage.calculate(snapshot, base, scope, sources, 'superseded-history', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(pendingWorkers).toHaveLength(2);
    expect(pendingWorkers[1].terminate).toHaveBeenCalledOnce();
  });
});
