import { TestBed } from '@angular/core/testing';
import { userEvent } from 'vitest/browser';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { HomeNavComponent } from './home-nav.component';
import { setupHome } from '../../testing/home-testing';

describe('Home navigation in Chromium', () => {
  it('uses the standard screen order for keyboard navigation and identifies the current page', async () => {
    const { store, route } = setupHome();
    route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/energy-consumption'));
    const before = store.snapshot();
    const fixture = TestBed.createComponent(HomeNavComponent); fixture.detectChanges();
    const links = fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>;
    links[0].focus(); expect(document.activeElement).toBe(links[0]);
    expect(links[0].getAttribute('href')).toBe('/v1/workspace/account/account-a/home');
    await userEvent.tab(); expect(document.activeElement).toBe(links[1]);
    expect(links[1].getAttribute('aria-current')).toBe('page');
    expect(store.snapshot()).toBe(before);
    fixture.destroy();
  });
});
