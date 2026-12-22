import { Injectable, signal } from '@angular/core';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { IdbAccount } from '@data/models/idbModels/account';
import { ApplicationLifecycleService } from './application-lifecycle.service';

export class CatalogPublicationError extends Error {
  readonly persistenceCommitted = true;
  constructor(readonly cause: unknown) {
    super('The account change was saved, but the account list could not refresh.');
  }
}

/** Application-level commands also work when there is no hydrated account workspace. */
@Injectable({ providedIn: 'root' })
export class AccountCatalogCommands {
  readonly pendingAccountGuid = signal<string | null>(null);
  readonly removalRefreshRequired = signal<string | null>(null);

  constructor(
    private readonly transactions: IndexedDbTransactionService,
    private readonly lifecycle: ApplicationLifecycleService,
    private readonly workspace: AccountWorkspaceStore,
    private readonly workspaceCommands: WorkspaceCommandBoundary
  ) { }

  async assertUsable(accountGuid: string): Promise<IdbAccount> {
    if (!this.lifecycle.persistenceReady()) throw new Error('Account storage is not ready.');
    return this.transactions.runTransaction(['accounts'], 'readonly', async tx => {
      const matches = await tx.getAllByIndex<IdbAccount>('accounts', 'guid', accountGuid);
      if (matches.length !== 1 || matches[0].deleteAccount) throw new Error('This account is no longer available.');
      return matches[0];
    });
  }

  async markForDeletion(accountGuid: string): Promise<void> {
    await this.run(accountGuid, async () => {
      await this.update(accountGuid, { deleteAccount: true });
      this.removalRefreshRequired.set(accountGuid);
      await this.refreshRemoval();
    });
  }

  /** Only reconcile publication; never repeat a committed marker or cascade. */
  async refreshRemoval(): Promise<void> {
    const guid = this.removalRefreshRequired();
    if (!guid) return;
    try {
      await this.lifecycle.reconcileAccountRemoval(guid);
      this.removalRefreshRequired.set(null);
    } catch (error) {
      throw new CatalogPublicationError(error);
    }
  }

  async recordBackupDate(accountGuid: string, initiatedAt: Date): Promise<void> {
    await this.run(accountGuid, async () => {
      const persist = () => this.update(accountGuid, { lastBackup: initiatedAt });
      if (this.workspace.isReady() && this.workspace.account()?.guid === accountGuid) {
        await this.workspaceCommands.execute({
          entityKind: 'account', changeKind: 'update', entityGuid: accountGuid,
          label: 'Recording backup date', notification: { suppressSuccessToast: true },
          publication: { mode: 'patch', buildPatch: account => ({ account }) }
        }, persist);
      } else {
        await persist();
      }
      try {
        await this.lifecycle.refreshAccountCatalog();
      } catch (error) {
        throw new CatalogPublicationError(error);
      }
    });
  }

  private async run<T>(guid: string, command: () => Promise<T>): Promise<T> {
    if (!this.lifecycle.persistenceReady()) throw new Error('Account storage is not ready.');
    if (this.pendingAccountGuid() || this.workspace.hasPending()) throw new Error('Wait for the current account operation to finish.');
    this.pendingAccountGuid.set(guid);
    try { return await command(); }
    finally { this.pendingAccountGuid.set(null); }
  }

  private update(guid: string, changes: Pick<IdbAccount, 'deleteAccount'> | Pick<IdbAccount, 'lastBackup'>): Promise<IdbAccount> {
    return this.transactions.runTransaction(['accounts'], 'readwrite', async tx => {
      const matches = await tx.getAllByIndex<IdbAccount>('accounts', 'guid', guid);
      if (matches.length !== 1 || matches[0].deleteAccount) throw new Error('This account is no longer available.');
      const account = { ...matches[0], ...changes, modifiedDate: new Date() };
      await tx.put('accounts', account);
      return account;
    });
  }
}
