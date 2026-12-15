import { TestBed } from '@angular/core/testing';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { homeRecord, setupHome } from '../../testing/home-testing';
import { HomeNavComponent } from './home-nav.component';

describe('Home sidebar', () => {
  it('lists only standard screens, using the current owner for Water and account settings for Emissions', () => {
    const { store, snapshot, route } = setupHome();
    const water = { ...getNewIdbUtilityMeter('facility-a', snapshot.account.guid, false, 'gal'), source: 'Water Discharge' as const };
    const other = { ...snapshot.facilities[0], guid: 'facility-b' };
    store.publish({ ...snapshot, account: { ...snapshot.account, displayEmissions: true },
      facilities: [...snapshot.facilities, other], meters: [water], homeDashboards: [homeRecord('a', 'Custom dashboard')] });
    route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/water-consumption'));
    const fixture = TestBed.createComponent(HomeNavComponent); fixture.detectChanges();
    const sidebar: HTMLElement = fixture.nativeElement;
    const links = () => [...sidebar.querySelectorAll('a')];
    expect(links().map(link => link.textContent?.trim())).toEqual([
      'Home', 'Energy Consumption', 'Water Consumption', 'Energy Footprint', 'Cost Overview', 'Emissions Overview'
    ]);
    expect(sidebar.querySelector('[aria-current="page"]')?.getAttribute('href')).toBe('/v1/workspace/account/account-a/home/water-consumption');
    route.set(parseWorkspaceRoute('/v1/workspace/facility/facility-b/home')); fixture.detectChanges();
    expect(links().map(link => link.textContent?.trim())).toEqual(['Home', 'Energy Consumption', 'Energy Footprint', 'Cost Overview', 'Emissions Overview']);
    expect(sidebar.querySelector('[aria-current="page"]')?.getAttribute('href')).toBe('/v1/workspace/facility/facility-b/home');
    expect(sidebar.querySelector('button')).toBeNull();
  });
});
