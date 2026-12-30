import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import type { VisualizationSourceResolution, VisualizationObservation } from '../visualizations/visualization-source-provider';
import { homeEnergyConsumption, homeEnergyFiscalYears, homeEnergyHistoryOnLimit, homeEnergyMeters } from './home-energy-consumption';
import { homeUtilityScope } from './home-utilities';

const initial = visualizationSnapshot();
const account = { ...initial.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true, energyUnit: 'kWh' };
const scopeOwner = { kind: 'account' as const, guid: account.guid };
const facilities = [initial.facilities[0], { ...initial.facilities[0], guid: 'other', name: 'Other plant' }, { ...initial.facilities[0], guid: 'no-meters' }];
const meters = facilities.slice(0, 2).map((facility, index) => ({ ...getNewIdbUtilityMeter(facility.guid, account.guid, false, 'kWh'),
  guid: String(index), name: 'Meter ' + index, source: 'Electricity' as const, includeInEnergy: true }));
const snapshot = { ...initial, account, meters, facilities };
type Values = Readonly<Record<string, readonly (number | VisualizationObservation | undefined)[]>>;
const calendarDate = '2025-11-01';

function evidence(values: Values, measure: 'energy' | 'cost' = 'energy', seriesMeters = meters): VisualizationSourceResolution {
  return { state: 'ready', identity: { accountGuid: account.guid, workspaceRevision: 1, definitionGuid: 'energy-test', definitionRevision: 1,
    scope: homeUtilityScope(scopeOwner, snapshot), sourceId: measure, requestId: 'test' },
    resolved: { series: seriesMeters.map(meter => ({ id: meter.guid, sourceId: measure, label: meter.name, resourceGuid: meter.guid,
      metric: measure, unit: measure === 'energy' ? 'kWh' : 'USD', dimension: measure === 'energy' ? 'energy' : 'currency', additive: true })),
      periods: [], references: [], provenance: ['measured'], quality: { partial: false, warnings: [] }, alignment: { kind: 'civil-month', key: 'YYYY-MM' },
      data: { kind: 'time-series', rows: Object.entries(values).map(([month, row]) => ({
        ...civilMonthRange(civilMonthIndex(month + '-01')), periodKey: month,
        values: Object.fromEntries(row.map((value, index): [string, VisualizationObservation] => [String(index), value === undefined
          ? { state: 'missing', value: null, reason: 'Bill unavailable' }
          : typeof value === 'number' ? { state: 'observed', value, provenance: 'measured', partial: false } : value]))
      })) } } };
}

const usage = { '2024-07': [10, 20], '2024-08': [15, 20], '2024-09': [15, 20], '2024-10': [10, 20],
  '2025-07': [15, 30], '2025-08': [20, 35], '2025-09': [20, 30], '2025-10': [15, undefined] };

describe('Energy Consumption measured results', () => {
  it('uses the latest contiguous comparable fiscal month and keeps the partial newest month and facilities visible', () => {
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence(usage), evidence({ '2025-10': [0, undefined] }, 'cost'), calendarDate);
    expect(result.state).toBe('ready');
    if (result.state !== 'ready') return;
    expect(result.latest).toEqual({ value: 15, observed: 1, complete: 1, expected: 2, partial: true });
    expect(result.ytd).toMatchObject({ current: { start: '2025-07-01', end: '2025-09-30' },
      previous: { start: '2024-07-01', end: '2024-09-30' }, measured: { value: 150 }, prior: { value: 100 } });
    expect(result.ytdRelative).toBe(.5);
    expect(result.previousMonth?.relative).toBeUndefined();
    expect(result.previousYear?.relative).toBeUndefined();
    expect(result.cost).toMatchObject({ value: 0, partial: true });
    expect(result.annualGroups.map(group => group.id)).toEqual([facilities[0].guid, 'other']);
    expect(result.annual.map(year => [year.key, year.range.start])).toEqual([['2025', '2024-07-01'], ['2026', '2025-07-01']]);
  });

  it('does not skip a gap within fiscal YTD and keeps earlier fiscal years available', () => {
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence({ ...usage, '2025-07': [undefined, 30] }), undefined, calendarDate,
      { kind: 'fixed', basis: 'calendar', start: '2025-09-01', end: '2025-09-30' });
    expect(result).toMatchObject({ state: 'ready', ytd: undefined,
      recordedYtd: { range: { start: '2025-07-01', end: '2025-09-30' }, measured: { partial: true } },
      latest: { value: 50 }, previousMonth: { difference: -5 }, previousYear: { difference: 15 } });
  });

  it('keeps the full monthly history and its gaps outside the selected range', () => {
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence(usage), undefined, calendarDate,
      { kind: 'fixed', basis: 'calendar', start: '2025-09-01', end: '2025-09-30' });
    expect(result).toMatchObject({ state: 'ready', total: { value: 50 } });
    if (result.state !== 'ready') return;
    expect(result.monthly).toHaveLength(16);
    expect(result.monthly[0]).toMatchObject({ key: '2024-07-01', values: [{ value: 30 }] });
    expect(result.monthly.find(month => month.key === '2024-11-01')?.values[0].value).toBeUndefined();
    expect(result.monthly.at(-1)).toMatchObject({ key: '2025-10-01', values: [{ value: 15, partial: true }] });
  });

  it('filters amounts and coverage while keeping the owner’s rolling and fiscal date windows', () => {
    const mixed = [meters[0], { ...meters[1], source: 'Natural Gas' as const }];
    const mixedSnapshot = { ...snapshot, meters: mixed };
    const energy = evidence(usage), cost = evidence({ '2025-07': [10, 25], '2025-10': [1, undefined] }, 'cost');
    const fiscalPeriod = { kind: 'fiscal-year', year: 2026 } as const;
    const all = homeEnergyConsumption(mixedSnapshot, scopeOwner, mixed, energy, cost, calendarDate, fiscalPeriod);
    const gas = homeEnergyConsumption(mixedSnapshot, scopeOwner, mixed, energy, cost, calendarDate, fiscalPeriod, 'Natural Gas');
    expect(all.state).toBe('ready');
    expect(gas.state).toBe('ready');
    if (all.state !== 'ready' || gas.state !== 'ready') return;
    expect(gas.range).toEqual(all.range);
    expect(gas.latestRange).toEqual(all.latestRange);
    expect(gas.monthly.map(point => point.key)).toEqual(all.monthly.map(point => point.key));
    expect(gas).toMatchObject({ total: { value: 95, observed: 3, expected: 4 }, cost: { value: 25 },
      latest: { value: undefined, expected: 1 }, previousMonth: { previous: { value: 30 }, relative: undefined },
      ytd: { measured: { value: 95 }, prior: { value: 60 } }, facilitiesReporting: 0, facilitiesExpected: 1 });
    expect(gas.sources.map(group => group.id)).toEqual(['Natural Gas']);
    expect(gas.annualGroups.map(group => group.id)).toEqual(['other']);
    expect(gas.monthly.at(-1)?.values[0].value).toBeUndefined();

    const rolling = homeEnergyConsumption(mixedSnapshot, scopeOwner, mixed, energy, cost, calendarDate, undefined, 'Natural Gas');
    expect(rolling).toMatchObject({ state: 'ready', range: { start: '2024-11-01', end: '2025-10-31' }, latest: { value: undefined } });
  });

  it('preserves zero as an observed baseline and leaves its percentage change unavailable', () => {
    const zero = { '2024-07': [0, 0], '2025-07': [0, 0], '2025-08': [3, 4] };
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence(zero), undefined, calendarDate);
    expect(result).toMatchObject({ state: 'ready', ytdRelative: undefined,
      ytd: { prior: { value: 0 }, measured: { value: 0 } }, previousMonth: { difference: 7, relative: undefined } });
  });

  it('does not count meters excluded from measured energy', () => {
    const third = { ...meters[0], guid: 'excluded', includeInEnergy: false };
    expect(homeEnergyMeters({ ...snapshot, meters: [...meters, third] }, scopeOwner).map(meter => meter.guid)).toEqual(['0', '1']);
  });

  it('uses full dates for closed fiscal years and checks only elapsed months for an open fiscal year', () => {
    const energy = evidence({ '2024-07': [10, 20], '2025-07': [10, 20], '2025-08': [12, 25] });
    const open = { kind: 'fiscal-year', year: 2026 } as const;
    const closed = { kind: 'fiscal-year', year: 2025 } as const;
    const results = (period: typeof open | typeof closed, date = '2025-09-15') =>
      homeEnergyConsumption(snapshot, scopeOwner, meters, energy, undefined, date, period);

    expect(results(open)).toMatchObject({ state: 'ready', range: { start: '2025-07-01', end: '2025-08-31' }, inProgress: true,
      total: { partial: false, complete: 4, expected: 4 }, annual: [
        { key: '2025', inProgress: false, values: [{ partial: true, expected: 12 }, { partial: true, expected: 12 }] },
        { key: '2026', inProgress: true, values: [{ partial: false, expected: 2 }, { partial: false, expected: 2 }] }
      ] });
    expect(results(open, '2025-10-15')).toMatchObject({ inProgress: true, range: { end: '2025-09-30' }, total: { partial: true, complete: 4, expected: 6 } });
    expect(results(closed)).toMatchObject({ inProgress: false, range: { start: '2024-07-01', end: '2025-06-30' }, total: { partial: true, expected: 24 } });
  });

  it('retains an allocated subtotal and stops comparisons when a meter-month is incomplete', () => {
    const partial = { state: 'observed', value: 15, provenance: 'measured', partial: true } as const;
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence({ ...usage, '2025-10': [partial, 30] }), undefined, calendarDate);
    expect(result).toMatchObject({ latest: { value: 45, observed: 2, complete: 1, expected: 2, partial: true },
      ytd: { current: { end: '2025-09-30' } }, previousMonth: { difference: undefined }, previousYear: { difference: undefined } });
  });

  it('keeps closing-month use in totals and compares only meters eligible in both months', () => {
    const closed = { ...facilities[1], closureMonth: '2025-06' };
    const closedSnapshot = { ...snapshot, facilities: [facilities[0], closed] };
    const energy = evidence({ '2025-06': [100, 60], '2025-07': [105, 99], '2025-08': [undefined, 99] });
    const cost = evidence({ '2025-06': [40, 20], '2025-07': [50, 99] }, 'cost');
    const result = homeEnergyConsumption(closedSnapshot, scopeOwner, meters, energy, cost, calendarDate,
      { kind: 'fixed', basis: 'calendar', start: '2025-06-01', end: '2025-07-31' });
    expect(result).toMatchObject({ state: 'ready', latest: { value: 105, expected: 1, partial: false },
      total: { value: 265, expected: 3, observed: 3, partial: false }, cost: { value: 110, expected: 3, partial: false },
      facilitiesReporting: 1, facilitiesExpected: 1, previousMonth: { difference: 5, relative: 0.05,
        current: { value: 105 }, previous: { value: 100 }, limitedByClosure: true },
      annual: expect.arrayContaining([{ key: '2026', range: { start: '2025-07-01', end: '2025-10-31' },
        inProgress: true, values: [{ value: 105, partial: true, observed: 1, complete: 1, expected: 4 },
          { value: undefined, partial: false, observed: 0, complete: 0, expected: 0, closed: true }] }]) });
    expect(homeEnergyConsumption(closedSnapshot, scopeOwner, meters, energy, cost, calendarDate)).toMatchObject({
      state: 'ready', latestRange: { start: '2025-07-01' } });
    expect(homeEnergyConsumption(closedSnapshot, scopeOwner, meters, energy, cost, calendarDate,
      { kind: 'fixed', basis: 'calendar', start: '2025-08-01', end: '2025-08-31' })).toMatchObject({
      state: 'ready', latest: { value: undefined, expected: 1, observed: 0 }, previousMonth: { difference: undefined }
    });
  });

  it('compares the same meters over fiscal YTD while retaining use recorded before closure', () => {
    const closedSnapshot = { ...snapshot, facilities: [facilities[0], { ...facilities[1], closureMonth: '2025-08' }] };
    const result = homeEnergyConsumption(closedSnapshot, scopeOwner, meters, evidence(usage), undefined, calendarDate);
    expect(result).toMatchObject({ state: 'ready',
      ytd: { limitedByClosure: true, current: { start: '2025-07-01', end: '2025-10-31' },
        measured: { value: 70, expected: 4 }, prior: { value: 50, expected: 4 } },
      recordedYtd: { measured: { value: 135, observed: 6, expected: 6, partial: false } }, ytdRelative: 0.4 });

    const gap = evidence({ ...usage, '2025-09': [undefined, 30] });
    expect(homeEnergyConsumption(closedSnapshot, scopeOwner, meters, gap, undefined, calendarDate)).toMatchObject({
      state: 'ready', ytd: { limitedByClosure: false, current: { start: '2025-07-01', end: '2025-08-31' },
        measured: { value: 100 }, prior: { value: 65 } },
      recordedYtd: { measured: { value: 115, partial: true } }
    });
  });

  it('uses the historical YTD comparison when the selected period ends after the last facility closes', () => {
    const closed = { ...facilities[0], closureMonth: '2025-06', fiscalYear: 'calendarYear' as const };
    const owner = { kind: 'facility' as const, guid: closed.guid };
    const closedSnapshot = { ...snapshot, facilities: [closed], meters: [meters[0]] };
    const readings: Record<string, number[]> = {};
    for (let month = 1; month <= 6; month++) {
      readings[`2024-0${month}`] = [10];
      readings[`2025-0${month}`] = [20];
    }
    const result = homeEnergyConsumption(closedSnapshot, owner, [meters[0]], evidence(readings), undefined, '2026-01-01',
      { kind: 'fixed', basis: 'calendar', start: '2025-01-01', end: '2025-12-31' });

    expect(result).toMatchObject({ state: 'ready', ytd: { current: { end: '2025-06-30' },
      measured: { value: 120 }, prior: { value: 60 } }, ytdRelative: 1 });
  });

  it('uses only continuing meters when a facility closes and another meter retires', () => {
    const closed = { ...facilities[1], closureMonth: '2025-06' };
    const retired = { ...meters[0], guid: '2', noLongerInUse: true, noLongerInUseYear: 2025, noLongerInUseMonth: 5 };
    const comparedMeters = [...meters, retired];
    const value = { ...snapshot, facilities: [facilities[0], closed], meters: comparedMeters };
    const energy = evidence({ '2025-06': [100, 60, 20], '2025-07': [105, undefined, undefined] }, 'energy', comparedMeters);

    expect(homeEnergyConsumption(value, scopeOwner, comparedMeters, energy, undefined, calendarDate)).toMatchObject({
      state: 'ready', previousMonth: { current: { value: 105 }, previous: { value: 100 }, relative: 0.05 }
    });
  });

  it('uses shared meters when an earlier retirement changes coverage at a facility with a saved closure', () => {
    const closing = { ...facilities[0], closureMonth: '2025-07' };
    const retired = { ...meters[0], guid: '1', noLongerInUse: true, noLongerInUseYear: 2025, noLongerInUseMonth: 4 };
    const comparedMeters = [meters[0], retired];
    const value = { ...snapshot, facilities: [closing], meters: comparedMeters };
    const energy = evidence({ '2025-05': [100, 60], '2025-06': [105, undefined] }, 'energy', comparedMeters);

    expect(homeEnergyConsumption(value, scopeOwner, comparedMeters, energy, undefined, '2025-06-30')).toMatchObject({
      state: 'ready', previousMonth: { current: { value: 105 }, previous: { value: 100 }, relative: 0.05, limitedByClosure: true }
    });
  });

  it('keeps closing-year annual energy and cost across fiscal years without extending reporting', () => {
    const annualMeter = { ...meters[1], meterReadingDataApplication: 'fullYear' as const };
    const closed = { ...facilities[1], fiscalYear: account.fiscalYear, fiscalYearMonth: account.fiscalYearMonth,
      fiscalYearCalendarEnd: true, closureMonth: '2025-06' };
    const owner = { kind: 'facility' as const, guid: closed.guid };
    const closedSnapshot = { ...snapshot, facilities: [closed], meters: [annualMeter] };
    const annualReadings = (value: number, count = 12) => Object.fromEntries(Array.from({ length: count }, (_, month) =>
      [`2025-${String(month + 1).padStart(2, '0')}`, [undefined, value]]));
    const energy = evidence({ ...annualReadings(10), '2026-01': [undefined, 999] });
    const cost = evidence({ ...annualReadings(20), '2026-01': [undefined, 999] }, 'cost');
    const date = '2026-09-01';
    const fullYear = homeEnergyConsumption(closedSnapshot, owner, [annualMeter], energy, cost, date,
      { kind: 'fixed', basis: 'calendar', start: '2025-01-01', end: '2025-12-31' });
    expect(fullYear).toMatchObject({ state: 'ready',
      total: { value: 120, observed: 6, expected: 6, partial: false, includesAnnualAllocation: true },
      cost: { value: 240, observed: 6, expected: 6, partial: false, includesAnnualAllocation: true },
      latest: { value: 10, observed: 0, expected: 0, closed: true, includesAnnualAllocation: true },
      previousMonth: { difference: undefined }, previousYear: { difference: undefined },
      annual: [{ key: '2025', values: [{ value: 60 }] },
        { key: '2026', values: [{ value: 60, expected: 0, includesAnnualAllocation: true }] }]
    });
    expect(homeEnergyFiscalYears(closedSnapshot, closed, [annualMeter], energy)).toEqual({ state: 'ready', years: [2026, 2025] });
    expect(homeEnergyConsumption(closedSnapshot, owner, [annualMeter], energy, cost, date)).toMatchObject({
      state: 'ready', latestRange: { start: '2025-06-01' }, latest: { value: 10, observed: 1, expected: 1 }
    });
    expect(homeEnergyConsumption(closedSnapshot, owner, [annualMeter], energy, cost, date, { kind: 'all-history' })).toMatchObject({
      state: 'ready', range: { start: '2025-01-01', end: '2025-12-31' }, latestRange: { start: '2025-06-01' },
      total: { value: 120 }, cost: { value: 240 }, monthly: expect.arrayContaining([{ key: '2025-12-01',
        range: civilMonthRange(civilMonthIndex('2025-12-01')), values: [expect.objectContaining({ value: 10 })] }])
    });
    expect(homeEnergyConsumption(closedSnapshot, owner, [annualMeter], energy, cost, '2025-07-15',
      { kind: 'fiscal-year', year: 2026 })).toMatchObject({ state: 'ready', inProgress: true,
      range: { start: '2025-07-01', end: '2025-07-31' }, total: { value: 10, expected: 0, includesAnnualAllocation: true } });
    const calendarSnapshot = { ...closedSnapshot, facilities: [{ ...closed, fiscalYear: 'calendarYear' as const }] };
    expect(homeEnergyConsumption(calendarSnapshot, owner, [annualMeter], energy, cost, '2025-07-15',
      { kind: 'fiscal-year', year: 2025 })).toMatchObject({ state: 'ready', inProgress: true,
      range: { start: '2025-01-01', end: '2025-07-31' }, latestRange: { start: '2025-06-01' },
      total: { value: 70, expected: 6, includesAnnualAllocation: true }, cost: { value: 140 } });

    const retiredAnnualMeter = { ...annualMeter, noLongerInUse: true, noLongerInUseYear: 2025, noLongerInUseMonth: 4 };
    const retiredSnapshot = { ...closedSnapshot, meters: [retiredAnnualMeter] };
    const retiredEnergy = evidence(annualReadings(10, 5)), retiredCost = evidence(annualReadings(20, 5), 'cost');
    expect(homeEnergyConsumption(retiredSnapshot, owner, [retiredAnnualMeter], retiredEnergy, retiredCost, date,
      { kind: 'all-history' })).toMatchObject({ state: 'ready', range: { start: '2025-01-01', end: '2025-12-31' },
      latestRange: { start: '2025-05-01' }, total: { value: 120, observed: 5, expected: 5, includesAnnualAllocation: true },
      cost: { value: 240, observed: 5, expected: 5, includesAnnualAllocation: true } });
    expect(homeEnergyFiscalYears(retiredSnapshot, closed, [retiredAnnualMeter], retiredEnergy)).toEqual({ state: 'ready', years: [2026, 2025] });
    const boundedMonths = Array.from({ length: 5 }, (_, month) => 2025 * 12 + month);
    const history = homeEnergyHistoryOnLimit(retiredSnapshot, [retiredAnnualMeter], new Map([
      [retiredAnnualMeter.guid, { months: boundedMonths, annualShares: new Map([[2025, 10]]) }]
    ]));
    expect(history.reporting).toEqual(boundedMonths);
    expect(history.recorded).toHaveLength(12);
    const range = { start: '2025-07-01', end: '2026-06-30' };
    expect(homeEnergyConsumption(retiredSnapshot, owner, [retiredAnnualMeter], evidence({}), undefined, date,
      { kind: 'fiscal-year', year: 2026 }, null, { range, history })).toMatchObject({
      state: 'ready', historyLimited: true, range, total: { value: 60, expected: 0, includesAnnualAllocation: true },
      annual: [{ key: '2026', values: [{ value: 60 }] }]
    });
    expect(homeEnergyConsumption(closedSnapshot, owner, [annualMeter], energy, cost, date,
      { kind: 'fixed', basis: 'calendar', start: '2026-01-01', end: '2026-01-31' })).toMatchObject({
      state: 'ready', total: { value: undefined, expected: 0, closed: true }, cost: { value: undefined, expected: 0, closed: true }
    });
  });
});
