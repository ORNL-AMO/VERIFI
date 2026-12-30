import { CommonModule } from '@angular/common';
import { Component, computed, inject, NgModule, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, RouterModule } from '@angular/router';
import { AnalyticsService } from '@platform/analytics/analytics.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { ApplicationLifecycleService } from './application-lifecycle/application-lifecycle.service';
import { AppStartupState } from './application-lifecycle/application-lifecycle.models';
import { DatabaseResetService } from './application-lifecycle/database-reset.service';
import { MigrationRecoveryService } from './application-lifecycle/recovery/migration-recovery.service';
import { StartupErrorComponent } from './application-lifecycle/startup-error/startup-error.component';
import { AppComponent } from './app.component';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { getNewIdbAccount } from '@data/models/idbModels/account';

@NgModule({
  imports: [CommonModule, RouterModule.forRoot([])],
  declarations: [AppComponent, StartupErrorComponent],
  schemas: [NO_ERRORS_SCHEMA]
})
class AppComponentTestModule { }

describe('AppComponent shell state', () => {
  let fixture: ComponentFixture<AppComponent>;
  const workspaceStatus = signal<'ready' | 'switching'>('switching');
  const startupState = signal<AppStartupState>({ status: 'ready' });
  const lifecycle = {
    state: startupState,
    persistenceReady: signal(true),
    initialize: () => Promise.resolve({ status: 'ready' }),
    retry: vi.fn(async () => ({ status: 'ready' as const }))
  };

  beforeEach(() => {
    workspaceStatus.set('switching');
    startupState.set({ status: 'ready' });
    lifecycle.retry.mockClear();
    TestBed.configureTestingModule({
      imports: [AppComponentTestModule],
      providers: [
        {
          provide: ApplicationLifecycleService,
          useValue: lifecycle
        },
        { provide: AccountWorkspaceStore, useValue: { status: workspaceStatus, isBlockingSwitch: computed(() => workspaceStatus() === 'switching') } },
        { provide: MigrationRecoveryService, useValue: {} },
        { provide: DatabaseResetService, useValue: {} },
        {
          provide: AnalyticsService,
          useValue: { initialize: () => undefined, sendEvent: () => undefined, getPageWithoutId: (url: string) => url }
        }
      ]
    });
    fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
  });

  it('renders an accessible startup screen while the application initializes', () => {
    startupState.set({ status: 'initializing', message: 'Loading workspace...' });
    fixture.detectChanges();

    const startupContent: HTMLElement = fixture.nativeElement.querySelector('.app-startup-content');

    expect(startupContent).not.toBeNull();
    expect(startupContent.getAttribute('aria-busy')).toBe('true');
    expect(startupContent.textContent).toContain('Loading workspace...');
  });

  it('renders startup errors with retry and support links', () => {
    startupState.set({
      status: 'error',
      error: {
        message: 'IndexedDB could not be opened.',
        step: 'database',
        retryable: true
      }
    });
    fixture.detectChanges();

    const alert: HTMLElement = fixture.nativeElement.querySelector('[role="alert"]');

    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Application data could not be initialized');
    expect(alert.textContent).toContain('IndexedDB could not be opened.');
    expect(alert.textContent).toContain('database');
    expect(alert.querySelector('a[href="/feedback"]')).not.toBeNull();
    expect(alert.querySelector('a[href="/privacy"]')).not.toBeNull();

    alert.querySelector<HTMLButtonElement>('button').click();

    expect(lifecycle.retry).toHaveBeenCalledOnce();
  });

  it('renders one full-viewport switching layer while the workspace changes', () => {
    const overlay: HTMLElement = fixture.nativeElement.querySelector('.workspace-switch-overlay');

    expect(overlay).not.toBeNull();
    expect(overlay.getAttribute('role')).toBe('status');
    expect(overlay.getAttribute('aria-busy')).toBe('true');
    expect(overlay.textContent).toContain('Switching accounts...');
    expect(fixture.nativeElement.querySelector('.windowOverlay')).toBeNull();
  });

  it('removes the switching layer when the workspace is ready', () => {
    workspaceStatus.set('ready');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.workspace-switch-overlay')).toBeNull();
  });

  it('delegates startup errors to the startup error component', () => {
    setStartupError('database');
    expect(fixture.nativeElement.querySelector('app-startup-error')).not.toBeNull();

    startupState.set({ status: 'ready' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-startup-error')).toBeNull();
  });

  function setStartupError(step: 'database' | 'migrations'): void {
    startupState.set({
      status: 'error',
      step,
      message: 'Startup failed.',
      error: { step, message: 'Startup failed.', retryable: true, cause: new Error('cause') }
    });
    fixture.detectChanges();
  }

});

@Component({ template: '<button type="button" (click)="back()">Back to welcome</button>' })
class CatalogDeparture {
  private readonly router = inject(Router);
  back(): void { void this.router.navigateByUrl('/v1'); }
}

describe('AppComponent account-loading presentation', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it.each([false, true])('keeps ordinary switching blocking and catalog departure available (catalog=%s)', async catalog => {
    const store = new AccountWorkspaceStore();
    store.publish(shellSnapshot('account-a', 1));
    let finish!: (snapshot: AccountWorkspaceSnapshot) => void;
    const read = new Promise<AccountWorkspaceSnapshot>(resolve => { finish = resolve; });
    const storage = {
      read: () => ({}), storeAccount: vi.fn(), clearAccount: vi.fn(),
      storeFacility: vi.fn(), clearFacility: vi.fn(),
      storeFacilityAnalysis: vi.fn(), clearFacilityAnalysis: vi.fn(),
      storeAccountAnalysis: vi.fn(), clearAccountAnalysis: vi.fn(),
      storeAccountReport: vi.fn(), clearAccountReport: vi.fn(),
      storeFacilityReport: vi.fn(), clearFacilityReport: vi.fn()
    };
    const workspace = new AccountWorkspaceService({ load: () => read } as never, store, storage as never);
    TestBed.configureTestingModule({ imports: [AppComponentTestModule], providers: [
      provideRouter([{ path: 'v1/manage-accounts', component: CatalogDeparture }, { path: 'v1', component: CatalogDeparture }]),
      { provide: AccountWorkspaceStore, useValue: store },
      { provide: ApplicationLifecycleService, useValue: {
        state: signal<AppStartupState>({ status: 'ready' }), initialize: async () => ({ status: 'ready' })
      } },
      { provide: MigrationRecoveryService, useValue: {} }, { provide: DatabaseResetService, useValue: {} },
      { provide: AnalyticsService, useValue: { initialize: () => undefined } }
    ] });
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/v1/manage-accounts'); fixture.detectChanges();
    let alive = true;
    const opening = catalog ? workspace.selectAccount('account-b', () => alive) : workspace.selectAccount('account-b');
    fixture.detectChanges();
    expect(store.status()).toBe('switching');
    const overlay = () => fixture.nativeElement.querySelector('.workspace-switch-overlay');
    if (catalog) {
      expect(overlay()).toBeNull();
      fixture.nativeElement.querySelector('button').click();
      await vi.waitFor(() => expect(router.url).toBe('/v1'));
      fixture.detectChanges();
      expect(overlay()).toBeNull();
      alive = false;
    } else {
      expect(overlay()).not.toBeNull();
    }
    finish(shellSnapshot('account-b', 2));
    await expect(opening).resolves.toBe(catalog ? 'superseded' : 'published');
    fixture.detectChanges();
    expect(store.account()?.guid).toBe(catalog ? 'account-a' : 'account-b');
    expect(overlay()).toBeNull();
  });
});

function shellSnapshot(guid: string, id: number): AccountWorkspaceSnapshot {
  return {
    account: { ...getNewIdbAccount(), guid, id, name: guid },
    facilities: [], meters: [], meterData: [], meterGroups: [], predictors: [], predictorData: [],
    facilityAnalyses: [], accountAnalyses: [], accountReports: [], facilityReports: [],
    customEmissions: [], customFuels: [], customGWPs: [], energyUseGroups: [], energyUseEquipment: [],
    savedVisualizations: [], homeDashboards: [], homeOwners: []
  };
}
