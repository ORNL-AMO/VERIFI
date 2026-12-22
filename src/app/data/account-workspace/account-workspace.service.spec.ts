import { effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AccountWorkspaceLoaderService } from './account-workspace-loader.service';
import { AccountWorkspaceSnapshot } from './account-workspace.models';
import { AccountWorkspaceService } from './account-workspace.service';
import { AccountWorkspaceStore } from './account-workspace.store';

describe('AccountWorkspaceLoaderService', () => {
  it('sorts every collection and rejects cross-account records', async () => {
    const repositories = createRepositories();
    repositories.facilities.getAllAccountFacilities.mockResolvedValue([
      { id: 2, guid: 'facility-b', accountId: 'account-a' },
      { id: 1, guid: 'facility-a', accountId: 'account-a' }
    ]);
    const loader = createLoader(repositories);

    const snapshot = await loader.load('account-a');

    expect(snapshot.facilities.map(item => item.guid)).toEqual(['facility-a', 'facility-b']);

    repositories.savedVisualizations.getAllAccountVisualizations.mockResolvedValue([
      { id: 3, guid: 'chart-b', accountId: 'account-b' }
    ]);
    await expect(loader.load('account-a')).rejects.toThrow('savedVisualizations query returned data belonging to another account');
    repositories.savedVisualizations.getAllAccountVisualizations.mockResolvedValue([]);

    repositories.meters.getAllAccountMeters.mockResolvedValue([
      { id: 1, guid: 'meter-b', accountId: 'account-b' }
    ]);
    await expect(loader.load('account-a')).rejects.toThrow('meters query returned data belonging to another account');
  });

  it('starts independent collection queries before waiting for their results', async () => {
    const repositories = createRepositories();
    const facilities = deferred<any[]>();
    repositories.facilities.getAllAccountFacilities.mockReturnValue(facilities.promise);
    const loader = createLoader(repositories);

    const load = loader.load('account-a');
    await Promise.resolve();

    expect(repositories.facilities.getAllAccountFacilities).toHaveBeenCalled();
    expect(repositories.meters.getAllAccountMeters).toHaveBeenCalled();
    expect(repositories.energyUseEquipment.getAllAccountEnergyUseEquipment).toHaveBeenCalled();
    expect(repositories.savedVisualizations.getAllAccountVisualizations).toHaveBeenCalled();

    facilities.resolve([]);
    await expect(load).resolves.toMatchObject({ account: { guid: 'account-a' } });
  });
});

describe('AccountWorkspaceService', () => {
  it('ignores an already obsolete request without starting a load or changing hints', async () => {
    const store = new AccountWorkspaceStore();
    const loader = { load: vi.fn() };
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);
    const previous = store.state();
    await expect(service.selectAccount('account-b', () => false)).resolves.toBe('superseded');
    expect(loader.load).not.toHaveBeenCalled();
    expect(store.state()).toBe(previous);
    expect(storage.storeAccount).not.toHaveBeenCalled();
  });

  it.each([
    { ready: true, fails: false }, { ready: true, fails: true },
    { ready: false, fails: false }, { ready: false, fails: true }
  ])('cancels an owned load without publication or errors (ready=$ready, fails=$fails)', async ({ ready, fails }) => {
    const pending = deferred<AccountWorkspaceSnapshot>();
    const loader = { load: vi.fn().mockResolvedValue(createSnapshot('account-a', 1)) };
    const store = new AccountWorkspaceStore();
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);
    if (ready) await service.selectAccount('account-a');
    const previous = store.state();
    const session = store.sessionRevision();
    const hintWrites = storage.storeAccount.mock.calls.length;
    loader.load.mockReturnValueOnce(pending.promise);
    let current = true;
    const opening = service.selectAccount('account-b', () => current);
    current = false;
    if (fails) pending.reject(new Error('Obsolete load failed'));
    else pending.resolve(createSnapshot('account-b', 2));
    await expect(opening).resolves.toBe('superseded');
    expect(store.state()).toEqual(previous);
    expect(store.status()).toBe(ready ? 'ready' : 'idle');
    expect(store.error()).toBeUndefined();
    expect(store.sessionRevision()).toBe(session);
    expect(storage.storeAccount).toHaveBeenCalledTimes(hintWrites);
  });

  it.each([false, true])('preserves a newer same-account facility selection when a canceled load settles (fails=%s)', async fails => {
    const pending = deferred<AccountWorkspaceSnapshot>();
    const accountA = createSnapshot('account-a', 1);
    const secondFacility = { ...accountA.facilities[0], id: 12, guid: 'account-a-second-facility' };
    const loader = { load: vi.fn().mockResolvedValue({ ...accountA, facilities: [...accountA.facilities, secondFacility] }) };
    const store = new AccountWorkspaceStore();
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);
    await service.selectAccount('account-a');
    service.selectFacility(accountA.facilities[0].guid);
    loader.load.mockReturnValueOnce(pending.promise);
    let current = true;
    const opening = service.selectAccount('account-b', () => current);
    current = false;
    // A same-owner facility route can select the retained facility without a new account load.
    service.selectFacility(secondFacility.guid);
    const latestSelections = store.selections();
    const session = store.sessionRevision();
    if (fails) pending.reject(new Error('Obsolete workspace failed'));
    else pending.resolve(createSnapshot('account-b', 2));
    await expect(opening).resolves.toBe('superseded');
    expect(store.status()).toBe('ready');
    expect(store.account()?.guid).toBe('account-a');
    expect(store.selectedFacility()?.guid).toBe(secondFacility.guid);
    expect(store.selections()).toBe(latestSelections);
    expect(store.sessionRevision()).toBe(session);
    expect(storage.storeFacility).toHaveBeenLastCalledWith(secondFacility.id);
    expect(storage.storeFacility).toHaveBeenCalledTimes(2);
    expect(store.error()).toBeUndefined();
  });

  it.each(['selection', 'reload', 'clear'] as const)('never rolls back a newer %s when an obsolete load settles', async action => {
    const pending = deferred<AccountWorkspaceSnapshot>();
    const loader = { load: vi.fn().mockResolvedValue(createSnapshot('account-a', 1)) };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(loader as any, store, createSelectionStorage() as any);
    await service.selectAccount('account-a');
    loader.load.mockReturnValueOnce(pending.promise);
    let current = true;
    const opening = service.selectAccount('account-b', () => current);
    current = false;
    if (action === 'selection') {
      loader.load.mockResolvedValueOnce(createSnapshot('account-c', 3));
      await service.selectAccount('account-c');
    } else if (action === 'reload') {
      await service.reloadActiveWorkspace(true);
    } else {
      service.clear();
    }
    const latest = store.state();
    pending.resolve(createSnapshot('account-b', 2));
    await expect(opening).resolves.toBe('superseded');
    expect(store.state()).toBe(latest);
  });

  it('returns overlapping canceled loads to the retained ready workspace', async () => {
    const first = deferred<AccountWorkspaceSnapshot>();
    const second = deferred<AccountWorkspaceSnapshot>();
    const loader = { load: vi.fn().mockResolvedValueOnce(createSnapshot('account-a', 1))
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise) };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(loader as any, store, createSelectionStorage() as any);
    await service.selectAccount('account-a');
    const openingB = service.selectAccount('account-b');
    let current = true;
    const openingC = service.selectAccount('account-c', () => current);
    current = false;
    second.resolve(createSnapshot('account-c', 3));
    await expect(openingC).resolves.toBe('superseded');
    first.resolve(createSnapshot('account-b', 2));
    await expect(openingB).resolves.toBe('superseded');
    expect(store.account()?.guid).toBe('account-a');
    expect(store.status()).toBe('ready');
  });

  it('keeps a newer ordinary switch blocking when it supersedes a nonblocking catalog load', async () => {
    const backgroundRead = deferred<AccountWorkspaceSnapshot>();
    const foregroundRead = deferred<AccountWorkspaceSnapshot>();
    const loader = { load: vi.fn().mockResolvedValueOnce(createSnapshot('account-a', 1))
      .mockReturnValueOnce(backgroundRead.promise).mockReturnValueOnce(foregroundRead.promise) };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(loader as any, store, createSelectionStorage() as any);
    await service.selectAccount('account-a');
    const background = service.selectAccount('account-b', () => true);
    expect(store.isBlockingSwitch()).toBe(false);
    const foreground = service.selectAccount('account-c');
    expect(store.isBlockingSwitch()).toBe(true);
    foregroundRead.resolve(createSnapshot('account-c', 3));
    await expect(foreground).resolves.toBe('published');
    backgroundRead.resolve(createSnapshot('account-b', 2));
    await expect(background).resolves.toBe('superseded');
    expect(store.account()?.guid).toBe('account-c');
    expect(store.isBlockingSwitch()).toBe(false);
  });

  it('allows only the newest overlapping account request to publish', async () => {
    const accountA = deferred<AccountWorkspaceSnapshot>();
    const accountB = deferred<AccountWorkspaceSnapshot>();
    const loader = {
      load: vi.fn((guid: string) => guid === 'account-a' ? accountA.promise : accountB.promise)
    };
    const store = new AccountWorkspaceStore();
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);

    const first = service.selectAccount('account-a');
    const second = service.selectAccount('account-b');
    accountB.resolve(createSnapshot('account-b', 2));
    await expect(second).resolves.toBe('published');
    accountA.resolve(createSnapshot('account-a', 1));
    await expect(first).resolves.toBe('superseded');

    expect(store.account()?.guid).toBe('account-b');
    expect(storage.storeAccount).toHaveBeenCalledOnce();
    expect(storage.storeAccount).toHaveBeenCalledWith(2);
  });

  it('restores the previous ready workspace when a switch fails', async () => {
    const loader = { load: vi.fn() };
    const store = new AccountWorkspaceStore();
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);
    loader.load.mockResolvedValueOnce(createSnapshot('account-a', 1));
    await service.selectAccount('account-a');
    loader.load.mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(service.selectAccount('account-b')).rejects.toThrow('storage unavailable');

    expect(store.status()).toBe('ready');
    expect(store.account()?.guid).toBe('account-a');
    expect(store.error()?.accountGuid).toBe('account-b');
    expect(storage.storeAccount).toHaveBeenCalledTimes(1);
  });

  it('persists facility selection only after validating ownership', async () => {
    const loader = { load: vi.fn().mockResolvedValue(createSnapshot('account-a', 1)) };
    const store = new AccountWorkspaceStore();
    const storage = createSelectionStorage();
    const service = new AccountWorkspaceService(loader as any, store, storage as any);
    await service.selectAccount('account-a');

    expect(() => service.selectFacility('foreign-facility')).toThrow('does not belong to the active account');
    expect(storage.storeFacility).not.toHaveBeenCalled();

    service.selectFacility('account-a-facility');
    expect(storage.storeFacility).toHaveBeenCalledWith(11);
    expect(store.selectedFacility()?.guid).toBe('account-a-facility');
  });

  it('increments revision only for a committed reload', async () => {
    const loader = { load: vi.fn().mockResolvedValue(createSnapshot('account-a', 1)) };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(
      loader as any,
      store,
      createSelectionStorage() as any
    );
    await service.selectAccount('account-a');

    await service.reloadActiveWorkspace(false);
    expect(store.revision()).toBe(0);

    await service.reloadActiveWorkspace(true);
    expect(store.committedRevision()).toEqual({ accountGuid: 'account-a', revision: 1 });
  });

  it('rejects foreign meter and predictor selections and clears them with an undefined GUID', async () => {
    const snapshot: AccountWorkspaceSnapshot = {
      ...createSnapshot('account-a', 1),
      meters: [{ guid: 'meter-a', accountId: 'account-a', facilityId: 'account-a-facility' }] as any,
      predictors: [{ guid: 'predictor-a', accountId: 'account-a', facilityId: 'account-a-facility' }] as any
    };
    const loader = { load: vi.fn().mockResolvedValue(snapshot) };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(loader as any, store, createSelectionStorage() as any);
    await service.selectAccount('account-a');
    service.selectFacility('account-a-facility');

    expect(() => service.selectMeter('foreign-meter')).toThrow('does not belong');
    expect(() => service.selectPredictor('foreign-predictor')).toThrow('does not belong');
    service.selectMeter('meter-a');
    service.selectPredictor('predictor-a');
    service.selectMeter(undefined);
    service.selectPredictor(undefined);

    expect(store.selectedMeter()).toBeUndefined();
    expect(store.selectedPredictor()).toBeUndefined();
    expect(store.revision()).toBe(0);
  });

  it('does not turn command-internal selection reads into dependencies of a caller effect', async () => {
    const snapshot: AccountWorkspaceSnapshot = {
      ...createSnapshot('account-a', 1),
      meters: [{ guid: 'meter-a', accountId: 'account-a', facilityId: 'account-a-facility' }] as any
    };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(
      { load: vi.fn().mockResolvedValue(snapshot) } as any,
      store,
      createSelectionStorage() as any
    );
    await service.selectAccount('account-a');
    service.selectFacility('account-a-facility');
    const routeMeterGuid = signal('meter-a');
    let effectRuns = 0;

    TestBed.configureTestingModule({});
    const selectionEffect = TestBed.runInInjectionContext(() => effect(() => {
      effectRuns++;
      service.selectMeter(routeMeterGuid());
    }));
    TestBed.tick();

    expect(effectRuns).toBe(1);
    expect(store.selectedMeter()?.guid).toBe('meter-a');
    selectionEffect.destroy();
  });

  it('validates every analysis, report, and energy-use selector and resets facility-owned selections', async () => {
    const facilityGuid = 'account-a-facility';
    const snapshot: AccountWorkspaceSnapshot = {
      ...createSnapshot('account-a', 1),
      facilities: [
        { id: 11, guid: facilityGuid, accountId: 'account-a' },
        { id: 12, guid: 'account-a-facility-b', accountId: 'account-a' }
      ] as any,
      facilityAnalyses: [{ guid: 'facility-analysis', facilityId: facilityGuid }] as any,
      accountAnalyses: [{ guid: 'account-analysis', accountId: 'account-a' }] as any,
      accountReports: [{ guid: 'account-report', accountId: 'account-a' }] as any,
      facilityReports: [{ guid: 'facility-report', facilityId: facilityGuid }] as any,
      energyUseGroups: [{ guid: 'energy-group', facilityId: facilityGuid }] as any,
      energyUseEquipment: [{ guid: 'energy-equipment', facilityId: facilityGuid }] as any
    };
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(
      { load: vi.fn().mockResolvedValue(snapshot) } as any,
      store,
      createSelectionStorage() as any
    );
    await service.selectAccount('account-a');
    service.selectFacility(facilityGuid);

    service.selectFacilityAnalysis('facility-analysis');
    service.selectAccountAnalysis('account-analysis');
    service.selectAccountReport('account-report');
    service.selectFacilityReport('facility-report');
    service.selectEnergyUseGroup('energy-group');
    service.selectEnergyUseEquipment('energy-equipment');

    expect(() => service.selectFacilityAnalysis('foreign')).toThrow('active facility');
    expect(() => service.selectAccountAnalysis('foreign')).toThrow('active account');
    expect(() => service.selectAccountReport('foreign')).toThrow('active account');
    expect(() => service.selectFacilityReport('foreign')).toThrow('active facility');
    expect(() => service.selectEnergyUseGroup('foreign')).toThrow('active facility');
    expect(() => service.selectEnergyUseEquipment('foreign')).toThrow('active facility');

    service.selectFacility('account-a-facility-b');
    expect(store.selectedFacilityAnalysis()).toBeUndefined();
    expect(store.selectedFacilityReport()).toBeUndefined();
    expect(store.selectedEnergyUseGroup()).toBeUndefined();
    expect(store.selectedEnergyUseEquipment()).toBeUndefined();
    expect(store.selectedAccountAnalysis()?.guid).toBe('account-analysis');
    expect(store.selectedAccountReport()?.guid).toBe('account-report');

    service.selectAccountAnalysis(undefined);
    service.selectAccountReport(undefined);
    expect(store.selectedAccountAnalysis()).toBeUndefined();
    expect(store.selectedAccountReport()).toBeUndefined();
    expect(store.revision()).toBe(0);
  });

  it('clears invalid persisted selection hints only after publishing the validated workspace', async () => {
    const storage = createSelectionStorage();
    storage.read.mockReturnValue({
      facilityId: 999,
      facilityAnalysisId: 998,
      accountAnalysisId: 997,
      accountReportId: 996,
      facilityReportId: 995
    });
    const store = new AccountWorkspaceStore();
    const service = new AccountWorkspaceService(
      { load: vi.fn().mockResolvedValue(createSnapshot('account-a', 1)) } as any,
      store,
      storage as any
    );

    await service.selectAccount('account-a');

    expect(store.status()).toBe('ready');
    expect(storage.clearFacility).toHaveBeenCalledOnce();
    expect(storage.clearFacilityAnalysis).toHaveBeenCalledOnce();
    expect(storage.clearAccountAnalysis).toHaveBeenCalledOnce();
    expect(storage.clearAccountReport).toHaveBeenCalledOnce();
    expect(storage.clearFacilityReport).toHaveBeenCalledOnce();
  });
});

function createRepositories() {
  const empty = () => vi.fn().mockResolvedValue([]);
  return {
    accounts: {
      getStoredByGuid: vi.fn().mockResolvedValue({ id: 1, guid: 'account-a', name: 'Account A' })
    },
    facilities: { getAllAccountFacilities: empty() },
    meters: { getAllAccountMeters: empty() },
    meterData: { getAllAccountMeterData: empty() },
    meterGroups: { getAllAccountMeterGroups: empty() },
    predictors: { getAllAccountPredictors: empty() },
    predictorData: { getAllAccountPredictorData: empty() },
    facilityAnalyses: { getAllAccountAnalysisItems: empty() },
    accountAnalyses: { getAllAccountAnalysisItems: empty() },
    accountReports: { getAllAccountReports: empty() },
    facilityReports: { getAllFacilityReportsByAccountId: empty() },
    customEmissions: { getAllAccountCustomEmissions: empty() },
    customFuels: { getAllAccountCustomFuels: empty() },
    customGWPs: { getAllAccountCustomGWP: empty() },
    energyUseGroups: { getAllAccountEnergyUseGroups: empty() },
    energyUseEquipment: { getAllAccountEnergyUseEquipment: empty() },
    savedVisualizations: { getAllAccountVisualizations: empty() },
    homeDashboards: { getAllAccountDashboards: empty() }, homeOwners: { getAllAccountOwners: empty() }
  };
}

function createLoader(repositories: ReturnType<typeof createRepositories>): AccountWorkspaceLoaderService {
  return new AccountWorkspaceLoaderService(
    repositories.accounts as any,
    repositories.facilities as any,
    repositories.meters as any,
    repositories.meterData as any,
    repositories.meterGroups as any,
    repositories.predictors as any,
    repositories.predictorData as any,
    repositories.facilityAnalyses as any,
    repositories.accountAnalyses as any,
    repositories.accountReports as any,
    repositories.facilityReports as any,
    repositories.customEmissions as any,
    repositories.customFuels as any,
    repositories.customGWPs as any,
    repositories.energyUseGroups as any,
    repositories.energyUseEquipment as any,
    repositories.savedVisualizations as any, repositories.homeDashboards as any, repositories.homeOwners as any
  );
}

function createSelectionStorage() {
  return {
    read: vi.fn().mockReturnValue({}),
    storeAccount: vi.fn(),
    clearAccount: vi.fn(),
    storeFacility: vi.fn(),
    clearFacility: vi.fn(),
    storeFacilityAnalysis: vi.fn(),
    clearFacilityAnalysis: vi.fn(),
    storeAccountAnalysis: vi.fn(),
    clearAccountAnalysis: vi.fn(),
    storeAccountReport: vi.fn(),
    clearAccountReport: vi.fn(),
    storeFacilityReport: vi.fn(),
    clearFacilityReport: vi.fn()
  };
}

function createSnapshot(accountGuid: string, accountId: number): AccountWorkspaceSnapshot {
  return { homeDashboards: [], homeOwners: [],
    account: { id: accountId, guid: accountGuid, name: accountGuid } as any,
    facilities: [{ id: 11, guid: `${accountGuid}-facility`, accountId: accountGuid }] as any,
    meters: [], meterData: [], meterGroups: [], predictors: [], predictorData: [],
    facilityAnalyses: [], accountAnalyses: [], accountReports: [], facilityReports: [],
    customEmissions: [], customFuels: [], customGWPs: [], energyUseGroups: [], energyUseEquipment: [], savedVisualizations: []
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
