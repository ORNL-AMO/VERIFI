import { homeMapCoordinate, homeMapPanels, homeMapUtilityWidget } from './home-maps';
import { homeUtilityFixture } from './testing/home-utility-fixtures';
import { homeDefinition } from './testing/home-fixtures';
import { decodeHomeDashboard } from './home-validation';
const coordinates = [{ZIP: '00501', LAT: '0', LNG: '0'}, {ZIP: '37830', LAT: '35.96', LNG: '-84.3'}];
describe('Home existing-coordinate portfolio maps', () => {
  it('uses valid existing ZIP coordinates, preserves zero coordinates and excludes foreign-country, ambiguous/missing/nonfinite coordinates', () => {
    expect(homeMapCoordinate('US', 501, coordinates)).toMatchObject({lat: 0, lon: 0});
    expect(homeMapCoordinate('US', '37830-1234', coordinates)).toMatchObject({lat: 35.96, lon: -84.3});
    for (const point of [homeMapCoordinate('CA', '37830', coordinates), homeMapCoordinate('US', '', coordinates), homeMapCoordinate('US', '37830', [...coordinates, coordinates[1]]), homeMapCoordinate('US', '37830', [{ZIP: '37830', LAT: 'NaN', LNG: '-84.3'}])]) expect(point.lat).toBeUndefined();
  });
  it('retains every owned facility, missing coordinates, zero, signed/partial values and unavailable rows without fabricating a common result', () => {
    const data = homeUtilityFixture(); const snapshot = {...data.snapshot, facilities: [{...data.snapshot.facilities[0], country: 'US', zip: '37830'}, {...data.snapshot.facilities[0], guid: 'empty', country: 'US', zip: '99999', name: 'No meters or coordinate'}, {...data.snapshot.facilities[0], accountId: 'foreign', guid: 'foreign'}]};
    const panels = homeMapPanels(snapshot, 'energy', data.primary, data.range, coordinates);
    expect(panels[0].rows.map(row => row.facility.guid)).toEqual(['facility-a', 'empty']);
    expect(panels[0].rows[0].metric?.total).toMatchObject({value: 15, partial: true}); expect(panels[0].rows[1].metric?.total.state).toBe('missing'); expect(panels[0].rows[1].coordinate.lat).toBeUndefined();
    const missingPeriod = homeMapPanels(snapshot, 'energy', [], undefined, coordinates); expect(missingPeriod[0].rows).toHaveLength(2); expect(missingPeriod[0].rows[0].metric).toBeUndefined();
  });
  it('keeps water directions and independently missing contributions separate', () => {
    const data = homeUtilityFixture('water'); const panels = homeMapPanels(data.snapshot, 'water', data.primary, data.range, coordinates);
    expect(panels.map(p => p.direction)).toEqual(['Water Intake', 'Water Discharge']); expect(panels[0].rows[0].metric?.total.value).toBe(20); expect(panels[1].rows[0].metric?.total.value).toBe(-5);
  });
  it('round trips existing map settings with explicit U inheritance/overrides without frozen coordinates or results', () => {
    const widget = {id: 'map', kind: 'map' as const, size: 'full' as const, visibility: 'always' as const, settings: {measure: 'water' as const}, inherit: ['period', 'units'] as const, overrides: {period: {kind: 'all-history' as const}}};
    expect(decodeHomeDashboard(homeDefinition([widget])).state).toBe('valid'); expect(homeMapUtilityWidget(widget)).toMatchObject({settings: {measure: 'water', period: 'utility-window'}, inherit: ['period', 'units'], overrides: widget.overrides});
    expect(decodeHomeDashboard(homeDefinition([{...widget, coordinates: []} as any])).state).toBe('invalid');
  });
});
