import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject } from 'rxjs';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { getNewIdbAccount, IdbAccount } from '@data/models/idbModels/account';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkspaceNavigationService } from './workspace-navigation.service';

@Component({ template: '' })
class Destination {}

describe('catalog activation through real navigation, lifecycle, and workspace services', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  async function setup() {
    const snapshots = [snapshot('account-a', 1), snapshot('account-b', 2)];
    const accounts = snapshots.map(item => item.account);
    const repository = { getAll: vi.fn(() => of(accounts)) };
    const loader = { load: vi.fn(async (guid: string) => snapshots.find(item => item.account.guid === guid)!) };
    let accountId: number | undefined;
    const storage = {
      read: () => ({ accountId }), storeAccount: vi.fn((id: number) => { accountId = id; }),
      clearAccount: vi.fn(() => { accountId = undefined; }),
      storeFacility: vi.fn(), clearFacility: vi.fn(),
      storeFacilityAnalysis: vi.fn(), clearFacilityAnalysis: vi.fn(),
      storeAccountAnalysis: vi.fn(), clearAccountAnalysis: vi.fn(),
      storeAccountReport: vi.fn(), clearAccountReport: vi.fn(),
      storeFacilityReport: vi.fn(), clearFacilityReport: vi.fn()
    };
    const store = new AccountWorkspaceStore();
    const workspace = new AccountWorkspaceService(loader as never, store, storage as never);
    // Only catalog activation is under test; startup integrations are not invoked.
    const unused = {} as never;
    const lifecycle = new ApplicationLifecycleService(unused, unused, unused, unused, repository as never,
      unused, unused, unused, workspace, store, storage as never, unused, unused);
    await workspace.selectAccount('account-a');
    TestBed.configureTestingModule({ providers: [
      provideRouter([
        { path: 'v1', pathMatch: 'full', component: Destination },
        { path: 'v1/manage-accounts', component: Destination },
        { path: 'v1/workspace/account/:accountGuid/home', component: Destination }
      ]),
      { provide: ApplicationLifecycleService, useValue: lifecycle },
      { provide: AccountWorkspaceService, useValue: workspace },
      { provide: AccountWorkspaceStore, useValue: store },
      { provide: WorkspaceStatusService, useValue: {
        state: signal('idle'), accountTodos: signal([]), discardedItems: signal([])
      } }
    ] });
    const navigation = TestBed.inject(WorkspaceNavigationService);
    await RouterTestingHarness.create('/v1/manage-accounts');
    return { navigation, router: TestBed.inject(Router), lifecycle, workspace, store, repository, loader, storage, accounts, snapshots };
  }

  it.each([
    { phase: 'catalog', fails: false }, { phase: 'catalog', fails: true },
    { phase: 'workspace', fails: false }, { phase: 'workspace', fails: true }
  ])('preserves account A after leaving a delayed B $phase read (fails=$fails)', async ({ phase, fails }) => {
    const context = await setup();
    const catalogRead = new Subject<IdbAccount[]>();
    const workspaceRead = deferred<AccountWorkspaceSnapshot>();
    if (phase === 'catalog') context.repository.getAll.mockReturnValueOnce(catalogRead);
    else context.loader.load.mockImplementation(guid => guid === 'account-b'
      ? workspaceRead.promise : Promise.resolve(context.snapshots[0]));
    let alive = true;
    const opening = context.navigation.openCatalogAccount('account-b', () => alive);
    await vi.waitFor(() => phase === 'catalog'
      ? expect(context.repository.getAll).toHaveBeenCalledOnce()
      : expect(context.loader.load).toHaveBeenCalledWith('account-b'));
    alive = false;
    await context.router.navigateByUrl('/v1');
    await context.navigation.openWorkspace('account-a');
    const accepted = context.store.state();
    const session = context.store.sessionRevision();
    const startup = context.lifecycle.state();
    const hints = context.storage.storeAccount.mock.calls.length;
    if (phase === 'catalog') {
      if (fails) catalogRead.error(new Error('Obsolete catalog failed'));
      else { catalogRead.next(context.accounts); catalogRead.complete(); }
    } else if (fails) workspaceRead.reject(new Error('Obsolete workspace failed'));
    else workspaceRead.resolve(context.snapshots[1]);
    await expect(opening).resolves.toBe(false);
    expect(context.router.url).toBe('/v1/workspace/account/account-a/home');
    expect(context.store.state()).toBe(accepted);
    expect(context.store.account()?.guid).toBe('account-a');
    expect(context.store.sessionRevision()).toBe(session);
    expect(context.lifecycle.state()).toBe(startup);
    expect(context.storage.read().accountId).toBe(1);
    expect(context.storage.storeAccount).toHaveBeenCalledTimes(hints);
    if (phase === 'catalog') expect(context.loader.load).not.toHaveBeenCalledWith('account-b');
  });

  it('invalidates an activation when the accepted source changes even if its caller remains alive', async () => {
    const context = await setup();
    const catalogRead = new Subject<IdbAccount[]>();
    context.repository.getAll.mockReturnValueOnce(catalogRead);
    const opening = context.navigation.openCatalogAccount('account-b', () => true);
    await vi.waitFor(() => expect(context.repository.getAll).toHaveBeenCalledOnce());
    await context.router.navigateByUrl('/v1');
    catalogRead.next(context.accounts); catalogRead.complete();
    await expect(opening).resolves.toBe(false);
    expect(context.router.url).toBe('/v1');
    expect(context.store.account()?.guid).toBe('account-a');
    expect(context.storage.read().accountId).toBe(1);
  });

  it('keeps the newest activation when destination navigation is canceled on the same source URL', async () => {
    const context = await setup();
    const catalogRead = new Subject<IdbAccount[]>();
    context.repository.getAll.mockReturnValueOnce(catalogRead);
    vi.spyOn(context.router, 'navigate').mockResolvedValue(false);
    const oldOpening = context.navigation.openCatalogAccount('account-b');
    await vi.waitFor(() => expect(context.repository.getAll).toHaveBeenCalledOnce());
    await expect(context.navigation.openCatalogAccount('account-a')).resolves.toBe(false);
    catalogRead.next(context.accounts); catalogRead.complete();
    await expect(oldOpening).resolves.toBe(false);
    expect(context.router.url).toBe('/v1/manage-accounts');
    expect(context.store.account()?.guid).toBe('account-a');
    expect(context.storage.read().accountId).toBe(1);
    expect(context.loader.load).not.toHaveBeenCalledWith('account-b');
  });
});

function snapshot(guid: string, id: number): AccountWorkspaceSnapshot {
  return {
    account: { ...getNewIdbAccount(), guid, id, name: guid },
    facilities: [], meters: [], meterData: [], meterGroups: [], predictors: [], predictorData: [],
    facilityAnalyses: [], accountAnalyses: [], accountReports: [], facilityReports: [],
    customEmissions: [], customFuels: [], customGWPs: [], energyUseGroups: [], energyUseEquipment: [],
    savedVisualizations: [], homeDashboards: [], homeOwners: []
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
