import { homeEquipmentProjection } from './home-equipment';
import { homeEquipmentFixture } from './testing/home-equipment-fixtures';
import type { HomeWidget } from './home-dashboard';
import { decodeHomeDashboard } from './home-validation';
import { homeDefinition } from './testing/home-fixtures';
const owner = {kind: 'account' as const, guid: 'account-a'};
const widget: Extract<HomeWidget, {kind: 'table'}> = {id: 'equipment', kind: 'table', size: 'full', visibility: 'always', settings: {view: 'equipment-summary', measure: 'energy', period: 'latest-equipment-year', presentation: 'summary'}};
describe('Home annual equipment estimates', () => {
  it('uses the latest saved equipment horizon, preserves zero, carry-forward origin/override, retirement and invalid newer values', () => {
    const snapshot = homeEquipmentFixture(), before = structuredClone(snapshot), result = homeEquipmentProjection(snapshot, owner, widget, {});
    if (result.state !== 'ready') throw new Error(result.message);
    expect(result.years).toEqual([2026]); expect(result.rows).toHaveLength(5);
    expect(result.rows[0]).toMatchObject({amount: 10, sources: [{state: 'carried', originYear: 2024, originalAmount: 10, originalUnit: 'kWh', override: true}]});
    expect(result.rows[1]).toMatchObject({amount: 0, group: 'Unavailable group', groupGuid: 'unavailable'});
    expect(result.rows[2]).toMatchObject({amount: null, partial: true, sources: [{state: 'invalid', originYear: 2025}]});
    expect(result.rows[3]).toMatchObject({amount: 0, sources: [{state: 'inactive'}]}); expect(snapshot).toEqual(before);
  });
  it('forms only compatible actual-interval subtotals and retains unavailable rows/partial source coverage', () => {
    const snapshot = homeEquipmentFixture(), result = homeEquipmentProjection(snapshot, owner, widget, {}); if (result.state !== 'ready') throw new Error(result.message);
    expect(result.subtotals).toHaveLength(2); expect(result.subtotals[0]).toMatchObject({period: '2026-01-01 / 2026-12-31', amount: 10, partial: true, observed: 3, expected: 4});
    expect(result.subtotals[1]).toMatchObject({period: '2025-07-01 / 2026-06-30', amount: 30});
    const invalid = homeEquipmentProjection({...snapshot, facilities: snapshot.facilities.map(f => ({...f, fiscalYearMonth: 99, fiscalYear: 'nonCalendarYear'}))}, owner, widget, {});
    if (invalid.state !== 'ready') throw new Error(invalid.message); expect(invalid.rows).toHaveLength(5); expect(invalid.rows.every(row => row.amount === null)).toBe(true); expect(invalid.subtotals).toEqual([]);
    expect(invalid.rows[0].sources[0]).toMatchObject({source: 'Electricity', state: 'carried', originYear: 2024, originalAmount: 10, originalUnit: 'kWh', override: true});
  });
  it('uses intervening equipment years, scoped owner units and membership without adopting measured-data dates', () => {
    const snapshot = homeEquipmentFixture(), history = {...widget, settings: {...widget.settings, presentation: 'equipment-history' as const, period: 'all-years' as const}};
    const result = homeEquipmentProjection(snapshot, {kind: 'facility', guid: 'facility-a'}, history, {period: {kind: 'fixed', start: '2030-01-01', end: '2030-12-31', basis: 'calendar'}});
    if (result.state !== 'ready') throw new Error(result.message); expect(result.years).toEqual([2024, 2025, 2026]); expect(result.rows).toHaveLength(12); expect(result.rows.every(row => row.facilityGuid === 'facility-a')).toBe(true);
    expect(result.rows[0].sources[0].state).toBe('entered');
    expect(homeEquipmentProjection(snapshot, {kind: 'facility', guid: 'foreign'}, widget, {}).state).toBe('unavailable');
    expect(homeEquipmentProjection(snapshot, owner, {...widget, overrides: {period: {kind: 'all-history'}}}, {}).state).toBe('unavailable');
    expect(homeEquipmentProjection(snapshot, owner, {...widget, overrides: {displaySettings: {energyTreatment: {kind: 'pinned', value: 'source'}}}}, {}).state).toBe('unavailable');
  });
  it('preserves missing and incompatible source occurrences rather than manufacturing zero or falling back', () => {
    const snapshot = homeEquipmentFixture(), item = snapshot.energyUseEquipment[0];
    const changed = {...snapshot, energyUseEquipment: [{...item, utilityData: [...item.utilityData, {...item.utilityData[0], energySource: 'Water Intake' as const, energyUse: [{year: 2026, energyUse: 5, energyUseUnit: 'gal', overrideEnergyUse: false}]}]}]};
    const result = homeEquipmentProjection(changed, owner, widget, {}); if (result.state !== 'ready') throw new Error(result.message);
    expect(result.rows[0]).toMatchObject({amount: 10, partial: true, sources: [{state: 'carried'}, {state: 'invalid', originalUnit: 'gal'}]}); expect(result.subtotals[0]).toMatchObject({observed: 1, expected: 2, partial: true});
  });
  it('validates typed annual presentations and retains legacy unsupported intent', () => {
    expect(decodeHomeDashboard(homeDefinition([widget])).state).toBe('valid');
    expect(decodeHomeDashboard(homeDefinition([{...widget, settings: {...widget.settings, period: 'utility-window'}}])).state).toBe('invalid');
    const legacy = {...widget, settings: {view: 'equipment-summary' as const, measure: 'emissions' as const, period: 'latest-equipment-year' as const}};
    expect(decodeHomeDashboard(homeDefinition([legacy])).state).toBe('valid'); expect(homeEquipmentProjection(homeEquipmentFixture(), owner, legacy, {}).state).toBe('unavailable');
  });
});
