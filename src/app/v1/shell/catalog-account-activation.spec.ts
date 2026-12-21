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
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { FacilitydbService } from '@data/indexedDB/facility-db.service';
import { facilityReadyGuard } from '@app/routing/workspace-readiness.guards';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkspaceNavigationService } from './workspace-navigation.service';
import { AccountDeletionQueue } from '@app/application-lifecycle/account-deletion-queue.service';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';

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
    let facilityId: number | undefined;
    const storage = {
      read: () => ({ accountId, facilityId }), storeAccount: vi.fn((id: number) => { accountId = id; }),
      clearAccount: vi.fn(() => { accountId = undefined; }),
      storeFacility: vi.fn((id: number) => { facilityId = id; }), clearFacility: vi.fn(() => { facilityId = undefined; }),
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
    const cascade = { deleteAccount: vi.fn(async (account: IdbAccount) => {
      const index = accounts.findIndex(item => item.guid === account.guid);
      if (index >= 0) accounts.splice(index, 1);
    }) };
    const deletions = new DeleteDataService(cascade as never, lifecycle, workspace, store);
    await workspace.selectAccount('account-a');
    TestBed.configureTestingModule({ providers: [
      provideRouter([
        { path: 'v1', pathMatch: 'full', component: Destination },
        { path: 'v1/manage-accounts', component: Destination },
        { path: 'v1/workspace/account/:accountGuid/home', component: Destination },
        { path: 'v1/workspace/facility/:facilityGuid/home', component: Destination, canActivate: [facilityReadyGuard] }
      ]),
      { provide: ApplicationLifecycleService, useValue: lifecycle },
      { provide: AccountWorkspaceService, useValue: workspace },
      { provide: AccountWorkspaceStore, useValue: store },
      { provide: DeleteDataService, useValue: deletions },
      { provide: FacilitydbService, useValue: { getStoredByGuid: async (guid: string) =>
        snapshots.flatMap(item => item.facilities).find(facility => facility.guid === guid) } },
      { provide: WorkspaceStatusService, useValue: {
        state: signal('idle'), accountTodos: signal([]), discardedItems: signal([])
      } }
    ] });
    const navigation = TestBed.inject(WorkspaceNavigationService);
    await RouterTestingHarness.create('/v1/manage-accounts');
    return { navigation, router: TestBed.inject(Router), lifecycle, workspace, store, repository, loader, storage, accounts, snapshots, cascade, deletions };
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

  it.each([false, true])('keeps an accepted same-owner facility route and its hints after obsolete loading (fails=%s)', async fails => {
    const context = await setup();
    vi.spyOn(context.lifecycle, 'initialize').mockResolvedValue({ status: 'ready' });
    const firstFacility = context.snapshots[0].facilities[0];
    const nextFacility = context.snapshots[0].facilities[1];
    context.workspace.selectFacility(firstFacility.guid);
    const workspaceRead = deferred<AccountWorkspaceSnapshot>();
    context.loader.load.mockImplementation(guid => guid === 'account-b'
      ? workspaceRead.promise : Promise.resolve(context.snapshots[0]));
    const opening = context.navigation.openCatalogAccount('account-b');
    await vi.waitFor(() => expect(context.loader.load).toHaveBeenCalledWith('account-b'));
    const destination = `/v1/workspace/facility/${nextFacility.guid}/home`;
    await context.router.navigateByUrl(destination);
    expect(context.store.selectedFacility()?.guid).toBe(nextFacility.guid);
    expect(context.storage.read().facilityId).toBe(nextFacility.id);
    const accountLoads = context.loader.load.mock.calls.length;
    if (fails) workspaceRead.reject(new Error('Obsolete workspace failed'));
    else workspaceRead.resolve(context.snapshots[1]);
    await expect(opening).resolves.toBe(false);
    expect(context.router.url).toBe(destination);
    expect(context.store.account()?.guid).toBe('account-a');
    expect(context.store.selectedFacility()?.guid).toBe(nextFacility.guid);
    expect(context.storage.read().facilityId).toBe(nextFacility.id);
    expect(context.store.status()).toBe('ready');
    expect(context.loader.load).toHaveBeenCalledTimes(accountLoads);
  });

  it.each([false, true])('lets Settings replacement reconciliation finish before queued cleanup (replacement fails=%s)', async fails => {
    const context = await setup();
    await context.lifecycle.activatePersistedAccount('account-a');
    TestBed.inject(AccountDeletionQueue); TestBed.tick();
    const replacementRead = deferred<AccountWorkspaceSnapshot>();
    context.loader.load.mockImplementation(guid => guid === 'account-b'
      ? replacementRead.promise : Promise.resolve(context.snapshots[0]));
    const index = context.accounts.findIndex(account => account.guid === 'account-a');
    context.accounts[index] = { ...context.accounts[index], deleteAccount: true };
    const replacement = context.lifecycle.handleMarkedAccountDeletion('account-a');
    await vi.waitFor(() => expect(context.loader.load).toHaveBeenCalledWith('account-b'));
    TestBed.tick();
    expect(context.cascade.deleteAccount).not.toHaveBeenCalled();
    expect(context.store.account()?.guid).toBe('account-a');
    if (fails) {
      replacementRead.reject(new Error('Replacement unavailable'));
      await expect(replacement).rejects.toThrow('Replacement unavailable');
      TestBed.tick();
      expect(context.cascade.deleteAccount).not.toHaveBeenCalled();
      expect(context.store.account()?.guid).toBe('account-a');
      context.workspace.clear();
    } else {
      replacementRead.resolve(context.snapshots[1]);
      await replacement;
      await context.navigation.openAccount('account-b');
      expect(context.router.url).toBe('/v1/workspace/account/account-b/home');
    }
    TestBed.tick();
    await vi.waitFor(() => expect(context.cascade.deleteAccount).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(context.deletions.isDeleting.value).toBe(false));
    expect(context.deletions.deletionError.value).toBeUndefined();
    expect(context.accounts.map(account => account.guid)).toEqual(['account-b']);
    expect(context.store.account()?.guid).toBe(fails ? undefined : 'account-b');
    expect(context.storage.read().accountId).toBe(fails ? undefined : 2);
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
  const account = { ...getNewIdbAccount(), guid, id, name: guid };
  return {
    account,
    facilities: [1, 2].map(index => ({ ...getNewIdbFacility(account), id: id * 10 + index, guid: `${guid}-facility-${index}` })),
    meters: [], meterData: [], meterGroups: [], predictors: [], predictorData: [],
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
