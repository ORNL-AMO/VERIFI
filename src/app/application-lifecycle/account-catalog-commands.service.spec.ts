import { signal } from '@angular/core';
import { AccountCatalogCommands } from './account-catalog-commands.service';

describe('AccountCatalogCommands', () => {
  function setup() {
    let account = { id: 7, guid: 'inactive', name: 'Account', notes: 'Newest edit' };
    const tx = { getAllByIndex: vi.fn(async () => [account]), put: vi.fn(async (_store, value) => { account = value; }) };
    const transactions = { runTransaction: vi.fn(async (_stores, _mode, operation) => operation(tx)) };
    const lifecycle = { persistenceReady: signal(true), refreshAccountCatalog: vi.fn(async () => []), reconcileAccountRemoval: vi.fn(async () => []) };
    const workspace = { isReady: () => false, hasPending: () => false, account: () => undefined };
    const service = new AccountCatalogCommands(transactions as any, lifecycle as any, workspace as any, {} as any);
    return { service, tx, transactions, lifecycle, account: () => account };
  }

  it('merges the backup date into the latest durable account without activating a workspace', async () => {
    const { service, account, tx } = setup();
    const date = new Date('2026-12-17T12:00:00Z');
    await service.recordBackupDate('inactive', date);
    expect(account()).toMatchObject({ id: 7, guid: 'inactive', notes: 'Newest edit', lastBackup: date });
    expect(tx.put).toHaveBeenCalledOnce();
  });

  it('retains a committed deletion receipt and retries only reconciliation', async () => {
    const { service, tx, lifecycle } = setup();
    lifecycle.reconcileAccountRemoval.mockRejectedValueOnce(new Error('Read failed'));
    await expect(service.markForDeletion('inactive')).rejects.toMatchObject({ persistenceCommitted: true });
    expect(service.removalRefreshRequired()).toBe('inactive');
    await service.refreshRemoval();
    expect(tx.put).toHaveBeenCalledOnce();
    expect(service.removalRefreshRequired()).toBeNull();
  });

  it('rejects unavailable accounts and storage without writing', async () => {
    const { service, tx, lifecycle } = setup();
    tx.getAllByIndex.mockResolvedValue([{ id: 7, guid: 'inactive', name: 'Account', deleteAccount: true } as any]);
    await expect(service.recordBackupDate('inactive', new Date())).rejects.toThrow('no longer available');
    lifecycle.persistenceReady.set(false);
    await expect(service.markForDeletion('inactive')).rejects.toThrow('not ready');
    expect(tx.put).not.toHaveBeenCalled();
  });
});
