import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { HomePortfolioMapComponent } from './portfolio-map.component';
import { HomeMapAssets } from '../../display/home-map-assets.service';
import { setupHome } from '../../testing/home-testing';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';

describe('Home map unavailable and scoped states', () => {
  it('retains complete facility tables without a utility period or coordinates, supports asset retry, and disables facility-scope demand', async () => {
    const load = vi.fn(async () => {throw new Error('Coordinate lookup could not load.');});
    TestBed.overrideProvider(HomeMapAssets, {useValue: {load}});
    const {store, snapshot, route} = setupHome();
    const fixture = TestBed.createComponent(HomePortfolioMapComponent); fixture.componentRef.setInput('widget', {id: 'map', kind: 'map', size: 'full', visibility: 'always', settings: {measure: 'energy'}}); fixture.detectChanges();
    await vi.waitFor(() => {fixture.detectChanges(); expect(fixture.componentInstance.assetState()).toBe('error');});
    expect(fixture.componentInstance.panels()[0].rows).toHaveLength(1); expect(fixture.componentInstance.panels()[0].rows[0].metric).toBeUndefined(); expect(fixture.nativeElement.textContent).toContain('No resolved utility window'); expect(fixture.nativeElement.textContent).toContain('Coordinate lookup could not load.');
    fixture.componentInstance.retryAssets(); fixture.detectChanges(); await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    route.set(parseWorkspaceRoute('/v1/workspace/facility/facility-a/home/overview')); fixture.detectChanges(); expect(fixture.componentInstance.panels()).toEqual([]); expect(fixture.nativeElement.textContent).toContain('require an account dashboard'); expect(load).toHaveBeenCalledTimes(2);
    expect(store.homeDashboards()).toEqual(snapshot.homeDashboards); expect(store.homeOwners()).toEqual([]); expect(store.savedVisualizations()).toEqual([]); fixture.destroy();
  });
});
