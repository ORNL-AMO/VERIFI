import { homeUtilityFixture as fixture } from './testing/home-utility-fixtures';
import { homeUtilityDefinition, homeUtilityMetric, homeUtilityRows, homeUtilityWindow, homeUtilityScope, homeWaterFacilities, type HomeUtilityWidget } from './home-utilities';
import { decodeHomeDashboard } from './home-validation';
import { homeDefinition } from './testing/home-fixtures';
const owner = {kind: 'account' as const, guid: 'account-a'};
const widget: HomeUtilityWidget = {id: 'summary', kind: 'summary', size: 'full', visibility: 'always', settings: {measure: 'energy', period: 'utility-window'}};
describe('Home measured utility adapters', () => {
  it('preserves canonical zero, missing costs, inclusive averages and signed comparison-minus-latest deltas', () => {
    const {snapshot, primary, cost, range} = fixture();
    const usage = homeUtilityMetric(primary, [snapshot.meters[0]], range), spending = homeUtilityMetric(cost, [snapshot.meters[0]], range);
    expect(usage).toMatchObject({unit: 'kWh', total: {value: 20}, latest: {value: 0}, previous: {value: 100}, average: {value: 10}, previousDelta: {value: 100}, averageDelta: {value: 10}, observed: 2, expected: 2});
    expect(spending.total).toMatchObject({state: 'observed', value: 10, partial: true}); expect(spending.latest.state).toBe('missing'); expect(spending.previousDelta.state).toBe('missing');
    const combined = homeUtilityRows(snapshot, owner, 'energy', primary, cost, range, 'source');
    expect(combined).toHaveLength(1); expect(combined[0].usage.total).toMatchObject({value: 15, partial: true}); expect(combined[0].meterCount).toBe(2);
  });
  it('keeps water directions separate, including negative corrections and facilities without meters', () => {
    const {snapshot, primary, cost, range} = fixture('water');
    const current = {...snapshot, facilities: [...snapshot.facilities, {...snapshot.facilities[0], guid: 'empty', name: 'Empty facility'}]};
    const totals = homeUtilityRows(current, owner, 'water', primary, cost, range, 'total');
    expect(totals.map(row => row.usage.total.value)).toEqual([20, -5]);
    const facilities = homeWaterFacilities(current, primary, cost, range);
    expect(facilities).toHaveLength(2);
    expect(facilities[0]).toMatchObject({intake: {total: {value: 20}, unit: 'kgal'}, discharge: {total: {value: -5, partial: true}}, cost: {total: {value: 8, partial: true}}});
    expect(facilities[1].intake.total.state).toBe('missing'); expect(facilities[1].cost.total.state).toBe('missing');
  });
  it('filters compatible inherited quantities and keeps emissions alternatives explicit', () => {
    const {snapshot} = fixture();
    const dashboard = {displaySettings: {units: {energy: {kind: 'pinned' as const, value: 'MWh'}, volume: {kind: 'pinned' as const, value: 'gal'}}}};
    const energy = homeUtilityDefinition(widget, owner, snapshot, dashboard);
    expect(energy.state).toBe('ready'); if (energy.state === 'ready') expect(energy.definition.sources[0].settings?.unit).toEqual({kind: 'pinned', value: 'MWh'});
    const emissions = {...widget, kind: 'summary' as const, settings: {measure: 'emissions' as const, period: 'utility-window' as const}};
    expect(homeUtilityDefinition(emissions, owner, {...snapshot, account: {...snapshot.account, displayEmissions: false}}, {}).state).toBe('unavailable');
    const location = homeUtilityDefinition(emissions, owner, {...snapshot, account: {...snapshot.account, displayEmissions: true}}, {emissionsTreatment: 'location'});
    expect(location.state).toBe('ready'); if (location.state === 'ready') expect(location.definition.sources.map(s => s.measure)).toEqual(['location-emissions', 'cost', 'location-emissions', 'cost', 'market-emissions', 'market-emissions']);
  });
  it('retains account scope for a one-facility portfolio', () => {
    const {snapshot} = fixture();
    expect(homeUtilityScope(owner, snapshot)).toEqual({kind: 'portfolio', facilityGuids: ['facility-a']});
    const result = homeUtilityDefinition(widget, owner, snapshot, {}); if (result.state !== 'ready') throw new Error(result.message);
    expect(result.definition.sources[0].settings).toMatchObject({unit: {kind: 'pinned', value: 'kWh'}, energyTreatment: {kind: 'pinned', value: 'site'}});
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
