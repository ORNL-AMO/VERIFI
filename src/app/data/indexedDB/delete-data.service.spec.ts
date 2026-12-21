import { vi } from 'vitest';
import { IdbAccount } from '@data/models/idbModels/account';
import { CascadeDeletionProgress } from './indexed-db-cascade-delete.service';
import { DeleteDataService } from './delete-data.service';

describe('DeleteDataService', () => {
  const accountA = {
    id: 1,
    guid: 'account-a',
    name: 'Account A',
    deleteAccount: true
  } as IdbAccount;
  const accountB = {
    id: 2,
    guid: 'account-b',
    name: 'Account B',
    deleteAccount: false
  } as IdbAccount;

  function deferred<T>() {
    let resolve: (value: T | PromiseLike<T>) => void;
    let reject: (reason?: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    return { promise, resolve: resolve!, reject: reject! };
  }

  function setup(deleteAccount = vi.fn().mockResolvedValue(undefined)) {
    const cascadeDeleteService = { deleteAccount };
    const applicationLifecycle = { reconcileAccountRemoval: vi.fn().mockResolvedValue([accountB]), accountCatalog: vi.fn(() => [accountB]) };
    const workspaceService = { clear: vi.fn() };
    const workspaceStore = { account: vi.fn().mockReturnValue(accountA) };
    const service = new DeleteDataService(
      cascadeDeleteService as any,
      applicationLifecycle as any,
      workspaceService as any,
      workspaceStore as any
    );
    return { service, applicationLifecycle, workspaceService, workspaceStore, cascadeDeleteService };
  }

  it('publishes the retained accounts only after the transaction completes', async () => {
    const transaction = deferred<void>();
    const deleteAccount = vi.fn(() => transaction.promise);
    const { service, applicationLifecycle, workspaceService } = setup(deleteAccount);

    const deletion = service.setAccountToDelete([accountA]);
    await Promise.resolve();

    expect(deleteAccount).toHaveBeenCalledWith(accountA, expect.any(Function));
    expect(applicationLifecycle.reconcileAccountRemoval).not.toHaveBeenCalled();
    expect(service.isDeleting.getValue()).toBe(true);

    transaction.resolve();
    await deletion;

    expect(applicationLifecycle.reconcileAccountRemoval).toHaveBeenCalledOnce();
    expect(workspaceService.clear).toHaveBeenCalledOnce();
    expect(service.accountToDelete).toBeUndefined();
    expect(service.isDeleting.getValue()).toBe(false);
  });

  it('retains catalog and workspace state after rollback and reruns the whole transaction on retry', async () => {
    let attempt = 0;
    const deleteAccount = vi.fn(async (_account: IdbAccount, onProgress: CascadeDeletionProgress) => {
      attempt++;
      onProgress({
        index: 5,
        total: 18,
        storeName: 'utilityMeter',
        message: 'Deleting Meters'
      });
      if (attempt === 1) {
        throw new Error('Injected transaction failure');
      }
    });
    const { service, applicationLifecycle, workspaceService } = setup(deleteAccount);

    await service.setAccountToDelete([accountA]);

    expect(applicationLifecycle.reconcileAccountRemoval).not.toHaveBeenCalled();
    expect(workspaceService.clear).not.toHaveBeenCalled();
    expect(service.accountToDelete).toBe(accountA);
    expect(service.isDeleting.getValue()).toBe(true);
    expect(service.deletionError.getValue()).toMatchObject({
      accountGuid: accountA.guid,
      storeName: 'utilityMeter'
    });

    await service.retryDelete();

    expect(deleteAccount).toHaveBeenCalledTimes(2);
    expect(applicationLifecycle.reconcileAccountRemoval).toHaveBeenCalledOnce();
    expect(workspaceService.clear).toHaveBeenCalledOnce();
    expect(service.deletionError.getValue()).toBeUndefined();
    expect(service.isDeleting.getValue()).toBe(false);
  });

  it('holds a queued deletion until every nested suspension is resumed', async () => {
    const { service, applicationLifecycle, cascadeDeleteService } = setup();
    service.suspendQueuedDeletion();
    service.suspendQueuedDeletion();

    await service.setAccountToDelete([accountA]);

    expect(cascadeDeleteService.deleteAccount).not.toHaveBeenCalled();
    expect(applicationLifecycle.reconcileAccountRemoval).not.toHaveBeenCalled();
    expect(service.accountToDelete).toBe(accountA);

    await service.resumeQueuedDeletion();

    expect(cascadeDeleteService.deleteAccount).not.toHaveBeenCalled();
    expect(applicationLifecycle.reconcileAccountRemoval).not.toHaveBeenCalled();

    await service.resumeQueuedDeletion();

    expect(cascadeDeleteService.deleteAccount).toHaveBeenCalledOnce();
    expect(applicationLifecycle.reconcileAccountRemoval).toHaveBeenCalledOnce();
  });

  it('does not clear the active workspace when deleting an inactive account', async () => {
    const { service, workspaceService, workspaceStore } = setup();
    workspaceStore.account.mockReturnValue(accountB);

    await service.setAccountToDelete([accountA]);

    expect(workspaceService.clear).not.toHaveBeenCalled();
  });

  it('retries only catalog publication after deletion has committed', async () => {
    const { service, applicationLifecycle, cascadeDeleteService } = setup();
    applicationLifecycle.reconcileAccountRemoval.mockRejectedValueOnce(new Error('Read failed'));
    await service.setAccountToDelete([accountA]);
    expect(service.deletionError.getValue()).toMatchObject({ persistenceCommitted: true });
    await service.retryDelete();
    expect(cascadeDeleteService.deleteAccount).toHaveBeenCalledOnce();
    expect(applicationLifecycle.reconcileAccountRemoval).toHaveBeenCalledTimes(2);
    expect(service.deletionError.getValue()).toBeUndefined();
  });

  it('rechecks caller eligibility after waiting for another cascade before choosing the next account', async () => {
    const transaction = deferred<void>();
    const { service, applicationLifecycle, workspaceStore, workspaceService, cascadeDeleteService } = setup(vi.fn(() => transaction.promise));
    applicationLifecycle.accountCatalog.mockReturnValue([accountA]);
    const eligible = (account: IdbAccount) => account.guid !== workspaceStore.account()?.guid;
    const inactive = { ...accountB, deleteAccount: true };
    const first = service.setAccountToDelete([inactive], eligible);
    const waiting = service.setAccountToDelete([], eligible);
    transaction.resolve();
    await Promise.all([first, waiting]);
    expect(cascadeDeleteService.deleteAccount).toHaveBeenCalledExactlyOnceWith(inactive, expect.any(Function));
    expect(workspaceService.clear).not.toHaveBeenCalled();
    expect(service.accountToDelete).toBeUndefined();
  });

  it('does not replay deletion when a second observer queued the pre-commit catalog', async () => {
    const transaction = deferred<void>();
    const { service, cascadeDeleteService } = setup(vi.fn(() => transaction.promise));
    const first = service.setAccountToDelete([accountA]);
    const second = service.setAccountToDelete([accountA]);
    transaction.resolve();
    await Promise.all([first, second]);
    expect(cascadeDeleteService.deleteAccount).toHaveBeenCalledOnce();
  });
});
