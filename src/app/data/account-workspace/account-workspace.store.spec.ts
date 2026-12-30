import { AccountWorkspaceSnapshot } from './account-workspace.models';
import { AccountWorkspaceStore } from './account-workspace.store';
import { createVisualizationDefinition } from '@domain/visualizations/visualization-definition';
import { getNewIdbSavedVisualization } from '@data/models/idbModels/savedVisualization';

describe('AccountWorkspaceStore', () => {
  it('reclassifies live All from the facility catalog without rewriting saved intent or trusting stale facilityId', () => {
    const store = new AccountWorkspaceStore(), snapshot = createSnapshot();
    const record = { ...getNewIdbSavedVisualization(createVisualizationDefinition('Live', snapshot.account.guid, { kind: 'all' }, 'utility')), facilityId: 'stale-facility' };
    const before = structuredClone(record);
    store.publish({ ...snapshot, facilities: [snapshot.facilities[0]], savedVisualizations: [record] }, { facility: snapshot.facilities[0] });
    expect(store.facilitySavedVisualizations()).toEqual([record]);
    store.publishCommitted({ ...snapshot, savedVisualizations: [record] }, store.selections());
    expect(store.facilitySavedVisualizations()).toEqual([]);
    expect(store.savedVisualizations()).toEqual([before]); expect(record).toEqual(before);
  });
  it('publishes saved definitions atomically and derives facility-owned definitions without changing selections', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    const base = {
      recordVersion: 1, revision: 1, createdDate: new Date('2026-11-11'), modifiedDate: new Date('2026-11-11'),
      accountId: snapshot.account.guid, definition: { version: 999 }
    };
    const portfolio = { ...base, guid: 'portfolio-chart', id: 1 };
    const facility = { ...base, guid: 'facility-chart', id: 2, facilityId: snapshot.facilities[0].guid };
    store.publish({ ...snapshot, savedVisualizations: [portfolio, facility] }, { facility: snapshot.facilities[0] });
    expect(store.savedVisualizations()).toEqual([portfolio, facility]);
    expect(store.facilitySavedVisualizations()).toEqual([facility]);
    expect(store.committedRevision()).toBeUndefined();
    store.publishCommittedPatch({ collections: [{ collection: 'savedVisualizations', deleteGuids: [portfolio.guid] }] });
    expect(store.savedVisualizations()).toEqual([facility]);
    expect(store.selectedFacility()?.guid).toBe(snapshot.facilities[0].guid);
    expect(store.committedRevision()).toEqual({ accountGuid: snapshot.account.guid, revision: 1 });
  });

  it('publishes a complete snapshot atomically and derives facility collections', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();

    store.publish(snapshot, { facility: snapshot.facilities[0] });

    expect(store.status()).toBe('ready');
    expect(store.snapshot()).not.toBe(snapshot);
    expect(store.facilityMeters()).toEqual([snapshot.meters[0]]);
    expect(store.facilityMeterData()).toEqual([snapshot.meterData[0]]);
    expect(store.facilityPredictors()).toEqual([snapshot.predictors[0]]);
    expect(store.facilityEnergyUseEquipment()).toEqual([snapshot.energyUseEquipment[0]]);
  });

  it('keeps the previous selection unchanged when a foreign facility is rejected', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot, { facility: snapshot.facilities[0] });

    expect(() => store.selectFacility({ guid: 'foreign-facility' } as any)).toThrow(
      'does not belong to the active account'
    );
    expect(store.selectedFacility()).toBe(snapshot.facilities[0]);
  });

  it('clears facility selections when the selected facility changes', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot, {
      facility: snapshot.facilities[0],
      meter: snapshot.meters[0],
      predictor: snapshot.predictors[0]
    });

    store.selectFacility(snapshot.facilities[1]);

    expect(store.selectedFacility()).toBe(snapshot.facilities[1]);
    expect(store.selectedMeter()).toBeUndefined();
    expect(store.selectedPredictor()).toBeUndefined();
    expect(store.facilityMeters()).toEqual([snapshot.meters[1]]);
  });

  it('increments committed revisions without treating hydration as a change', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot);

    expect(store.revision()).toBe(0);
    expect(store.committedRevision()).toBeUndefined();

    store.publishCommitted({ ...snapshot, account: { ...snapshot.account, name: 'Updated' } }, {});

    expect(store.revision()).toBe(1);
    expect(store.committedRevision()).toEqual({ accountGuid: 'account-a', revision: 1 });
  });

  it('publishes a committed patch without replacing unchanged collections', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot, { facility: snapshot.facilities[0] });
    const meters = store.meters();
    const predictorData = store.predictorData();

    const updatedData = {
      ...snapshot.meterData[0],
      totalEnergyUse: 42
    } as any;
    const addedData = {
      id: 2,
      guid: 'data-b',
      facilityId: 'facility-a',
      accountId: 'account-a',
      meterId: 'meter-a'
    } as any;

    store.publishCommittedPatch({
      collections: [{
        collection: 'meterData',
        upsert: [updatedData, addedData]
      }]
    });

    expect(store.meterData()).toEqual([updatedData, addedData]);
    expect(store.facilityMeterData()).toEqual([updatedData, addedData]);
    expect(store.meters()).toBe(meters);
    expect(store.predictorData()).toBe(predictorData);
    expect(store.revision()).toBe(1);
    expect(store.committedRevision()).toEqual({ accountGuid: 'account-a', revision: 1 });
  });

  it('publishes canonical facility area when a transaction returns an unmigrated record', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    const original = snapshot.facilities[0];
    store.publish(snapshot, { facility: original });
    const updated = { ...original, size: '0' };

    store.publishCommittedPatch({ collections: [{ collection: 'facilities', upsert: [updated] }] });

    expect(store.selectedFacility()?.size).toBe(0);
    expect(updated.size).toBe('0');
  });

  it('removes records with a committed patch and clears invalid selections', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot, {
      facility: snapshot.facilities[0],
      meter: snapshot.meters[0]
    });

    store.publishCommittedPatch({
      collections: [{
        collection: 'meters',
        deleteGuids: ['meter-a']
      }]
    });

    expect(store.meters()).toEqual([snapshot.meters[1]]);
    expect(store.selectedFacility()).toBe(snapshot.facilities[0]);
    expect(store.selectedMeter()).toBeUndefined();
    expect(store.revision()).toBe(1);
  });

  it('isolates committed patch payload objects from later caller mutation', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot);

    const patchedAccount = {
      ...snapshot.account,
      name: 'Patched Account',
      metadata: { source: 'patch' }
    } as any;
    const patchedData = {
      ...snapshot.meterData[0],
      totalEnergyUse: 42,
      details: { normalized: true }
    } as any;

    store.publishCommittedPatch({
      account: patchedAccount,
      collections: [{
        collection: 'meterData',
        upsert: [patchedData]
      }]
    });

    patchedAccount.name = 'Mutated Account';
    patchedAccount.metadata.source = 'mutated';
    patchedData.totalEnergyUse = 999;
    patchedData.details.normalized = false;

    expect(store.account()).toMatchObject({
      guid: snapshot.account.guid,
      name: 'Patched Account'
    });
    expect((store.account() as any).metadata.source).toBe('patch');
    expect(store.meterData()[0]).toMatchObject({
      guid: snapshot.meterData[0].guid,
      totalEnergyUse: 42
    });
    expect((store.meterData()[0] as any).details.normalized).toBe(true);
  });

  it('rejects a committed patch that contains another account', () => {
    const store = new AccountWorkspaceStore();
    const snapshot = createSnapshot();
    store.publish(snapshot);

    expect(() => store.publishCommittedPatch({
      collections: [{
        collection: 'meterData',
        upsert: [{
          id: 2,
          guid: 'foreign-data',
          facilityId: 'facility-a',
          accountId: 'account-b'
        } as any]
      }]
    })).toThrow('belonging to another account');

    expect(store.revision()).toBe(0);
    expect(store.meterData()).toEqual(snapshot.meterData);
  });

  describe('pending operation tracking', () => {
    it('starts with no pending operations', () => {
      const store = new AccountWorkspaceStore();
      expect(store.hasPending()).toBe(false);
      expect(store.pendingOperations()).toEqual([]);
    });

    it('sets a pending operation and exposes it via hasPending and isPending', () => {
      const store = new AccountWorkspaceStore();
      store.setPending({ id: 1, label: 'Saving meter' });

      expect(store.hasPending()).toBe(true);
      expect(store.isPending(1)).toBe(true);
      expect(store.isPending(99)).toBe(false);
    });

    it('clears a pending operation by id', () => {
      const store = new AccountWorkspaceStore();
      store.setPending({ id: 1, label: 'Saving meter' });
      store.setPending({ id: 2, label: 'Saving facility' });
      store.clearPending(1);

      expect(store.hasPending()).toBe(true);
      expect(store.isPending(1)).toBe(false);
      expect(store.isPending(2)).toBe(true);
    });

    it('hasPending returns false after all operations are cleared', () => {
      const store = new AccountWorkspaceStore();
      store.setPending({ id: 1, label: 'Saving meter' });
      store.clearPending(1);

      expect(store.hasPending()).toBe(false);
    });

    it('multiple pending operations are each visible independently', () => {
      const store = new AccountWorkspaceStore();
      store.setPending({ id: 1, label: 'Op 1' });
      store.setPending({ id: 2, label: 'Op 2' });
      store.setPending({ id: 3, label: 'Op 3' });

      expect(store.pendingOperations()).toHaveLength(3);
      expect(store.isPending(2)).toBe(true);
    });

    it('publish resets pending operations', () => {
      const store = new AccountWorkspaceStore();
      const snapshot = createSnapshot();
      store.setPending({ id: 1, label: 'Op 1' });
      store.publish(snapshot);

      expect(store.hasPending()).toBe(false);
    });

    it('publishCommitted preserves in-flight pending operations', () => {
      const store = new AccountWorkspaceStore();
      const snapshot = createSnapshot();
      store.publish(snapshot);
      store.setPending({ id: 1, label: 'Op 1' });
      store.publishCommitted(snapshot, {});

      expect(store.isPending(1)).toBe(true);
    });
  });
});

function createSnapshot(): AccountWorkspaceSnapshot {
  const facilities = [
    { id: 1, guid: 'facility-a', accountId: 'account-a', name: 'A' },
    { id: 2, guid: 'facility-b', accountId: 'account-a', name: 'B' }
  ] as any;
  return { homeDashboards: [], homeOwners: [],
    account: { id: 1, guid: 'account-a', name: 'Account A' } as any,
    savedVisualizations: [],
    facilities,
    meters: [
      { id: 1, guid: 'meter-a', facilityId: 'facility-a', accountId: 'account-a' },
      { id: 2, guid: 'meter-b', facilityId: 'facility-b', accountId: 'account-a' }
    ] as any,
    meterData: [
      { id: 1, guid: 'data-a', facilityId: 'facility-a', accountId: 'account-a' }
    ] as any,
    meterGroups: [],
    predictors: [
      { id: 1, guid: 'predictor-a', facilityId: 'facility-a', accountId: 'account-a' }
    ] as any,
    predictorData: [],
    facilityAnalyses: [],
    accountAnalyses: [],
    accountReports: [],
    facilityReports: [],
    customEmissions: [],
    customFuels: [],
    customGWPs: [],
    energyUseGroups: [
      { id: 1, guid: 'group-a', facilityId: 'facility-a', accountId: 'account-a' }
    ] as any,
    energyUseEquipment: [
      { id: 1, guid: 'equipment-a', facilityId: 'facility-a', accountId: 'account-a' }
    ] as any
  };
}
