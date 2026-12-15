import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import type { VisualizationSourceResolution, VisualizationObservation } from '../visualizations/visualization-source-provider';
import { homeEnergyConsumption, homeEnergyMeters } from './home-energy-consumption';
import { homeUtilityScope } from './home-utilities';

const initial = visualizationSnapshot();
const account = { ...initial.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true, energyUnit: 'kWh' };
const scopeOwner = { kind: 'account' as const, guid: account.guid };
const facilities = [initial.facilities[0], { ...initial.facilities[0], guid: 'other', name: 'Other plant' }, { ...initial.facilities[0], guid: 'no-meters' }];
const meters = facilities.slice(0, 2).map((facility, index) => ({ ...getNewIdbUtilityMeter(facility.guid, account.guid, false, 'kWh'),
  guid: String(index), name: 'Meter ' + index, source: 'Electricity' as const, includeInEnergy: true }));
const snapshot = { ...initial, account, meters, facilities };
type Values = Readonly<Record<string, readonly (number | undefined)[]>>;

function evidence(values: Values, measure: 'energy' | 'cost' = 'energy'): VisualizationSourceResolution {
  return { state: 'ready', identity: { accountGuid: account.guid, workspaceRevision: 1, definitionGuid: 'energy-test', definitionRevision: 1,
    scope: homeUtilityScope(scopeOwner, snapshot), sourceId: measure, requestId: 'test' },
    resolved: { series: meters.map(meter => ({ id: meter.guid, sourceId: measure, label: meter.name, resourceGuid: meter.guid,
      metric: measure, unit: measure === 'energy' ? 'kWh' : 'USD', dimension: measure === 'energy' ? 'energy' : 'currency', additive: true })),
      periods: [], references: [], provenance: ['measured'], quality: { partial: false, warnings: [] }, alignment: { kind: 'civil-month', key: 'YYYY-MM' },
      data: { kind: 'time-series', rows: Object.entries(values).map(([month, row]) => ({
        ...civilMonthRange(civilMonthIndex(month + '-01')), periodKey: month,
        values: Object.fromEntries(row.map((value, index): [string, VisualizationObservation] => [String(index), value === undefined
          ? { state: 'missing', value: null, reason: 'Bill unavailable' } : { state: 'observed', value, provenance: 'measured', partial: false }]))
      })) } } };
}

const usage = { '2024-07': [10, 20], '2024-08': [15, 20], '2024-09': [15, 20], '2024-10': [10, 20],
  '2025-07': [15, 30], '2025-08': [20, 35], '2025-09': [20, 30], '2025-10': [15, undefined] };

describe('Energy Consumption measured results', () => {
  it('uses the latest contiguous comparable fiscal month and keeps the partial newest month and facilities visible', () => {
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence(usage), evidence({ '2025-10': [0, undefined] }, 'cost'));
    expect(result.state).toBe('ready');
    if (result.state !== 'ready') return;
    expect(result.latest).toEqual({ value: 15, observed: 1, expected: 2, partial: true });
    expect(result.ytd).toMatchObject({ current: { start: '2025-07-01', end: '2025-09-30' },
      previous: { start: '2024-07-01', end: '2024-09-30' }, measured: { value: 150 }, prior: { value: 100 } });
    expect(result.ytdRelative).toBe(.5);
    expect(result.previousMonth?.relative).toBeUndefined();
    expect(result.previousYear?.relative).toBeUndefined();
    expect(result.cost).toMatchObject({ value: 0, partial: true });
    expect(result.details.map(row => [row.id, row.latest.value])).toEqual([[facilities[0].guid, 15], ['other', undefined], ['no-meters', undefined]]);
    expect(result.annual.map(year => [year.key, year.range.start])).toEqual([['2025', '2024-07-01'], ['2026', '2025-07-01']]);
  });

  it('does not skip a gap within fiscal YTD and keeps earlier fiscal years available', () => {
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence({ ...usage, '2025-07': [undefined, 30] }), undefined,
      { kind: 'fixed', basis: 'calendar', start: '2025-09-01', end: '2025-09-30' });
    expect(result).toMatchObject({ state: 'ready', ytd: undefined,
      recordedYtd: { range: { start: '2025-07-01', end: '2025-09-30' }, measured: { partial: true } },
      latest: { value: 50 }, previousMonth: { difference: -5 }, previousYear: { difference: 15 } });
  });

  it('preserves zero as an observed baseline and leaves its percentage change unavailable', () => {
    const zero = { '2024-07': [0, 0], '2025-07': [0, 0], '2025-08': [3, 4] };
    const result = homeEnergyConsumption(snapshot, scopeOwner, meters, evidence(zero), undefined);
    expect(result).toMatchObject({ state: 'ready', ytdRelative: undefined,
      ytd: { prior: { value: 0 }, measured: { value: 0 } }, previousMonth: { difference: 7, relative: undefined } });
  });

  it('does not count meters excluded from measured energy', () => {
    const third = { ...meters[0], guid: 'excluded', includeInEnergy: false };
    expect(homeEnergyMeters({ ...snapshot, meters: [...meters, third] }, scopeOwner).map(meter => meter.guid)).toEqual(['0', '1']);
  });
});
