import { TestBed } from '@angular/core/testing';
import { HomeEquipmentComponent } from './equipment.component';
import { HomeEquipmentData } from './home-equipment-data.service';
import { setupHome } from '../../testing/home-testing';
import { homeEquipmentFixture } from '@domain/home/testing/home-equipment-fixtures';
const widget = {id: 'equipment', kind: 'table' as const, size: 'full' as const, visibility: 'always' as const, settings: {view: 'equipment-summary' as const, measure: 'energy' as const, period: 'latest-equipment-year' as const, presentation: 'summary' as const}};
describe('Home equipment demand and recovery', () => {
  it('shares identical annual projections, pauses inactive demand and retains unsupported display intent with explicit recovery', () => {
    const {store} = setupHome(), snapshot = homeEquipmentFixture(); store.publish(snapshot);
    const cache = TestBed.inject(HomeEquipmentData), first = cache.project(snapshot, {kind: 'account', guid: 'account-a'}, widget, {});
    expect(cache.project(snapshot, {kind: 'account', guid: 'account-a'}, {...widget, settings: {...widget.settings, presentation: 'equipment-types'}}, {})).toBe(first);
    const fixture = TestBed.createComponent(HomeEquipmentComponent); fixture.componentRef.setInput('widget', widget); fixture.componentRef.setInput('active', false); fixture.detectChanges(); expect(fixture.componentInstance.model().state).toBe('paused');
    fixture.componentRef.setInput('active', true); fixture.detectChanges(); expect(fixture.componentInstance.rows()[0].sources[0]).toMatchObject({originYear: 2024, state: 'carried'});
    fixture.componentRef.setInput('widget', {...widget, overrides: {period: {kind: 'all-history'}}}); fixture.detectChanges(); expect(fixture.componentInstance.model().state).toBe('unavailable'); expect(fixture.nativeElement.textContent).toContain('Saved settings are retained');
    fixture.componentRef.setInput('widget', widget); fixture.detectChanges(); expect(fixture.componentInstance.model().state).toBe('ready');
    store.publishCommitted({...snapshot, energyUseEquipment: []}, {}); fixture.detectChanges(); expect(fixture.componentInstance.model().state).toBe('empty'); expect(store.savedVisualizations()).toEqual([]);
  });
});
