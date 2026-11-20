import { homeUtilityDefinition, homeUtilityMetric, homeUtilityRows, homeUtilityWindow, type HomeUtilityEvidence, type HomeUtilityWidget } from './home-utilities';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { meter, reading, calendarizedMeter, monthlyData } from '@app/v1/data/meters/facility-meters.testing';
import { resolveCalendarizedUtility } from '../visualizations/utility/utility-calendarized';
import { resolveVisualizationFacilities } from '../visualizations/visualization-facilities';
import type { VisualizationSourceRequest } from '../visualizations/visualization-source-provider';
import { decodeHomeDashboard } from './home-validation';
import { homeDefinition } from './testing/home-fixtures';

const owner = {kind: 'account' as const, guid: 'account-a'};
const widget: HomeUtilityWidget = {id: 'summary', kind: 'summary', size: 'full', visibility: 'always', settings: {measure: 'energy', period: 'utility-window'}};
function fixture() {
  const meters = [meter({meterReadingDataApplication: 'fullMonth', canBeNegative: true}), meter({guid: 'correction', meterReadingDataApplication: 'fullMonth', canBeNegative: true})];
  const points = [{meter: 0, year: 2024, month: 2, value: 100, cost: 50}, {meter: 0, year: 2025, month: 1, value: 20, cost: 10},
    {meter: 0, year: 2025, month: 2, value: 0, cost: undefined}, {meter: 1, year: 2025, month: 2, value: -5, cost: -2}];
  const initial = visualizationSnapshot();
  const snapshot = {...initial, account: {...initial.account, energyUnit: 'kWh', energyIsSource: false}, meters,
    meterData: points.map((p, index) => reading({guid: `bill-${index}`, meterId: meters[p.meter].guid, year: p.year, month: p.month, totalEnergyUse: p.value, totalCost: p.cost}))};
  const canonical = meters.map((meter, index) => calendarizedMeter(meter, points.filter(p => p.meter === index).map(p => monthlyData({date: new Date(p.year, p.month - 1, 1), year: p.year, monthNumValue: p.month - 1, energyUse: p.value, energyCost: p.cost ?? 0})), {energyUnit: 'kWh', energyIsSource: false}));
  const config = homeUtilityDefinition(widget, owner, snapshot, {});
  expect(config.state, JSON.stringify(config)).toBe('ready'); if (config.state !== 'ready') throw new Error(config.message);
  const results = config.definition.sources.map(source => {
    const request: VisualizationSourceRequest = {identity: {accountGuid: 'account-a', definitionGuid: 'summary', definitionRevision: 1, workspaceRevision: 1,
      requestId: 'test', sourceId: source.id, scope: resolveVisualizationFacilities(config.definition, snapshot.facilities).scope}, source,
      chart: config.definition.chart!, period: {kind: 'fixed', start: '2024-02-01', end: '2025-02-28', basis: 'calendar'}, comparison: {kind: 'none'}, series: [], dateContext: {calendarDate: '2026-01-01'}};
    return resolveCalendarizedUtility(snapshot, request, canonical);
  });
  const primary: HomeUtilityEvidence = meters.map((meter, index) => ({meterGuid: meter.guid, result: results[index * 2]}));
  const cost: HomeUtilityEvidence = meters.map((meter, index) => ({meterGuid: meter.guid, result: results[index * 2 + 1]}));
  return {snapshot, primary, cost, range: {start: '2025-01-01', end: '2025-02-28'}};
}
describe('Home measured utility adapters', () => {
  it('preserves canonical zero, missing costs, inclusive averages and signed comparison-minus-latest deltas', () => {
    const {snapshot, primary, cost, range} = fixture();
    const usage = homeUtilityMetric(primary, [snapshot.meters[0]], range), spending = homeUtilityMetric(cost, [snapshot.meters[0]], range);
    expect(usage).toMatchObject({unit: 'kWh', total: {value: 20}, latest: {value: 0}, previous: {value: 100}, average: {value: 10}, previousDelta: {value: 100}, averageDelta: {value: 10}, observed: 2, expected: 2});
    expect(spending.total).toMatchObject({state: 'observed', value: 10, partial: true}); expect(spending.latest.state).toBe('missing'); expect(spending.previousDelta.state).toBe('missing');
    const combined = homeUtilityRows(snapshot, owner, 'energy', primary, cost, range, 'source');
    expect(combined).toHaveLength(1); expect(combined[0].usage.total).toMatchObject({value: 15, partial: true}); expect(combined[0].meterCount).toBe(2);
  });
  it('keeps owner isolation and unsupported date/unit requests explicit without rewriting settings', () => {
    const {snapshot} = fixture();
    expect(homeUtilityDefinition(widget, {kind: 'facility', guid: 'foreign'}, snapshot, {}).state).toBe('setup-required');
    const changed = {...widget, overrides: {period: {kind: 'fixed' as const, start: '2025-01-15', end: '2025-02-28', basis: 'calendar' as const}}};
    const before = structuredClone(changed); expect(homeUtilityDefinition(changed, owner, snapshot, {}).state).toBe('unavailable'); expect(changed).toEqual(before);
    expect(decodeHomeDashboard(homeDefinition([changed])).state).toBe('valid');
    const config = homeUtilityDefinition(widget, owner, snapshot, {}); if (config.state !== 'ready') throw new Error('Expected configuration');
    expect(homeUtilityWindow(config.definition, {calendarDate: '2030-01-01'})).toBeUndefined();
    expect(homeUtilityWindow(config.definition, {calendarDate: '2030-01-01', latestDataDate: '2025-02-28'})).toEqual({start: '2024-03-01', end: '2025-02-28'});
  });
});
