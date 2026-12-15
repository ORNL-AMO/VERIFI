import { TestBed } from '@angular/core/testing';
import { HomeOwnerSummaryComponent } from './owner-summary.component';
import { setupHome } from '../../testing/home-testing';
import { homeEquipmentFixture } from '@domain/home/testing/home-equipment-fixtures';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';

describe('Home committed owner details', () => {
  it('scopes details/counts and destinations to the explicit owner without writing or creating records', () => {
    const {store, route} = setupHome(), snapshot = homeEquipmentFixture();
    store.publish({...snapshot, account: {...snapshot.account, address: 'Account address', contactName: 'Account contact'}, facilities: snapshot.facilities.map(f => ({...f, address: f.guid, naics1: '31'}))});
    const fixture = TestBed.createComponent(HomeOwnerSummaryComponent); fixture.detectChanges();
    expect(fixture.componentInstance.model()).toMatchObject({address: 'Account address', facilities: 2, equipment: 5});
    route.set(parseWorkspaceRoute('/v1/workspace/facility/facility-b/home/overview')); fixture.detectChanges();
    expect(fixture.componentInstance.model()).toMatchObject({record: {guid: 'facility-b'}, facilities: 1, equipment: 1, naics: '31', query: {facility: 'facility-b'}});
    expect(fixture.nativeElement.textContent).not.toContain('Account contact'); expect(store.homeDashboards()).toEqual([]); expect(store.homeOwners()).toEqual([]);
  });
});
