import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { BehaviorSubject, of } from 'rxjs';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { EmailListSubscribeService } from '@shared/email-list-subscribe/email-list-subscribe.service';
import { ElectronService } from '@platform/electron/electron.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { reportFacility, reportSnapshot } from '@app/v1/reports/facility/testing/report-test-fixtures';
import { InfoModule } from '../info.module';
import { INFO_ROUTE } from '../info.routes';
import { INFO_PAGES } from '../info-pages';

@Component({ imports: [RouterOutlet], template: '<router-outlet/>' })
class WorkspaceHost {}
@Component({ template: '<h1>Workspace destination</h1>' })
class Destination {}

describe('shared Info navigation', () => {
  let store: AccountWorkspaceStore;
  let electron: { isElectron: boolean };
  let subscribeEmail: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    store = new AccountWorkspaceStore();
    electron = { isElectron: false };
    subscribeEmail = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({ imports: [InfoModule], providers: [
      provideRouter([{ path: 'v1', children: [
        { path: '', pathMatch: 'full', component: Destination }, INFO_ROUTE,
        { path: 'workspace/account/:accountGuid', component: WorkspaceHost, children: [
          INFO_ROUTE, { path: 'data/portfolio/meters', component: Destination }, { path: 'home', component: Destination }
        ] },
        { path: 'workspace/facility/:facilityGuid', component: WorkspaceHost, children: [
          INFO_ROUTE, { path: 'home', component: Destination }
        ] }
      ] }]),
      { provide: AccountWorkspaceStore, useValue: store },
      { provide: AccountWorkspaceService, useValue: {} },
      { provide: ApplicationLifecycleService, useValue: { usableAccounts: () => store.account() ? [store.account()] : [] } },
      { provide: WorkspaceStatusService, useValue: { state: signal('idle'), accountTodos: signal([]), discardedItems: signal([]) } },
      { provide: ElectronService, useValue: electron },
      { provide: EmailListSubscribeService, useValue: {
        submittedStatus: new BehaviorSubject(undefined), checkEmailValid: () => undefined, submitSubscriberEmail: subscribeEmail
      } }
    ] });
    // Subscribe to accepted navigation before the first direct link is activated.
    TestBed.inject(WorkspaceNavigationService);
  });

  it.each(INFO_PAGES)('opens public $label directly with no workspace and exposes all four destinations', async page => {
    const harness = await RouterTestingHarness.create(`/v1/info/${page.id}`);
    const root = harness.routeNativeElement!;
    expect(store.account()).toBeUndefined();
    expect(root.querySelector('h1')?.textContent).toBe(page.label);
    const links = [...root.querySelectorAll<HTMLAnchorElement>('app-info-nav a')];
    expect(links.map(link => link.getAttribute('href'))).toEqual(INFO_PAGES.map(item => `/v1/info/${item.id}`));
    const icons = harness.routeDebugElement!.queryAll(By.css('app-info-nav app-ui-icon'));
    expect(icons.map(icon => icon.componentInstance.name)).toEqual(['file', 'feedback', 'acknowledgments', 'privacy']);
    for (const icon of icons) {
      expect(icon.componentInstance).toBeInstanceOf(IconComponent);
      expect(icon.nativeElement.getAttribute('aria-hidden')).toBe('true');
      expect(icon.nativeElement.querySelector('svg')?.childElementCount).toBeGreaterThan(0);
    }
    expect(root.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(page.label);
    expect(root.querySelector('.v1-info__header button')).toBeNull();
  });

  it.each(['/v1/info', '/v1/info/help', '/v1/info/unknown'])('defaults %s to About', async url => {
    const harness = await RouterTestingHarness.create(url);
    expect(TestBed.inject(Router).url).toBe('/v1/info/about');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('About');
  });

  it('retains a scoped origin across workspace pages and a newly created routed view', async () => {
    store.publish({ ...reportSnapshot(), facilities: [reportFacility] }, { facility: reportFacility });
    const source = '/v1/workspace/account/account-a/data/portfolio/meters?facility=facility-a#readings';
    const query = `?returnUrl=${encodeURIComponent(source)}`;
    const harness = await RouterTestingHarness.create(`/v1/workspace/facility/facility-a/info/about${query}`);
    const navigation = TestBed.inject(WorkspaceNavigationService);
    expect(navigation.headerFacility()?.guid).toBe('facility-a');
    expect(harness.routeNativeElement?.querySelector('app-info-nav')).toBeNull();
    const feedback = navigation.infoLinks().find(page => page.id === 'feedback')!;
    await TestBed.inject(Router).navigate(feedback.route, { queryParams: feedback.queryParams });
    expect(navigation.infoReturnUrl()).toBe(source);
    // Recreate the Info host through a direct URL; return state comes from the URL, not component memory.
    await harness.navigateByUrl('/v1');
    await harness.navigateByUrl(`/v1/workspace/facility/facility-a/info/privacy${query}`);
    await navigation.returnFromInfo();
    expect(TestBed.inject(Router).url).toBe(source);
    expect(navigation.inventoryFacilityGuid()).toBe('facility-a');
  });

  it('falls back to owner Home for a foreign return URL', async () => {
    store.publish({ ...reportSnapshot(), facilities: [reportFacility] }, { facility: reportFacility });
    await RouterTestingHarness.create('/v1/workspace/facility/facility-a/info/privacy?returnUrl=https://example.com');
    await TestBed.inject(WorkspaceNavigationService).returnFromInfo();
    expect(TestBed.inject(Router).url).toBe('/v1/workspace/facility/facility-a/home');
  });

  it('shows the appropriate web or desktop application link', async () => {
    const harness = await RouterTestingHarness.create('/v1/info/about');
    expect(harness.routeNativeElement?.querySelector('a[href="https://industrialresources.ornl.gov/verifi/downloads"]')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('a[href="https://verifi.ornl.gov"]')).toBeNull();
    electron.isElectron = true;
    await harness.navigateByUrl('/v1/info/privacy');
    await harness.navigateByUrl('/v1/info/about');
    expect(harness.routeNativeElement?.querySelector('a[href="https://verifi.ornl.gov"]')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('a[href="https://industrialresources.ornl.gov/verifi/downloads"]')).toBeNull();
  });

  it('reuses the typed signup on Feedback without adding feedback submission', async () => {
    const harness = await RouterTestingHarness.create('/v1/info/feedback');
    const root = harness.routeNativeElement!;
    const input = root.querySelector<HTMLInputElement>('input[type="email"]')!;
    input.value = 'person@example.com'; input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(subscribeEmail).toHaveBeenCalledWith('person@example.com');
    expect(root.querySelector('a[href="mailto:verifi-help@ornl.gov"]')).not.toBeNull();
  });
});
