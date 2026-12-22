import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { IdbAccount } from '@data/models/idbModels/account';
import { IndexedDbCascadeDeleteService } from './indexed-db-cascade-delete.service';
import { VerifiStoreName } from './indexed-db-schema';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';

export interface AccountDeletionError {
  accountGuid: string;
  storeName: VerifiStoreName;
  message: string;
  cause: unknown;
  persistenceCommitted?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class DeleteDataService {

  isDeleting: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  deletingMessaging: BehaviorSubject<{
    index: number,
    totalCount: number,
    message: string,
    percent: number
  }> = new BehaviorSubject(undefined);
  deletionError: BehaviorSubject<AccountDeletionError> = new BehaviorSubject(undefined);

  accountToDelete: IdbAccount;
  private activeDeletion: Promise<void>;
  private activeStoreName: VerifiStoreName = 'accounts';
  private deletionSuspensionCount = 0;
  private deletionCommitted = false;

  constructor(
    private cascadeDeleteService: IndexedDbCascadeDeleteService,
    private applicationLifecycle: ApplicationLifecycleService,
    private workspaceService: AccountWorkspaceService,
    private workspaceStore: AccountWorkspaceStore
  ) { }

  setDeletingMessage(index: number, totalCount: number, message: string) {
    this.deletingMessaging.next({
      index,
      totalCount,
      message,
      percent: totalCount === 0 ? 100 : (index / totalCount) * 100
    });
  }

  async setAccountToDelete(allDeleteAccounts: Array<IdbAccount>, isEligible: (account: IdbAccount) => boolean = () => true): Promise<void> {
    if (this.activeDeletion) {
      await this.activeDeletion;
      // Another catalog observer may have queued an older list while this account committed.
      allDeleteAccounts = this.applicationLifecycle.accountCatalog().filter(account => account.deleteAccount);
    }
    if (!this.accountToDelete) {
      const account = allDeleteAccounts.find(isEligible);
      if (!account) { return; }
      this.accountToDelete = account;
      this.deletionCommitted = false;
      await this.gatherAndDelete();
    }
  }

  async gatherAndDelete(): Promise<void> {
    if (!this.accountToDelete || this.deletionSuspensionCount > 0) {
      return;
    }
    if (this.activeDeletion) {
      return this.activeDeletion;
    }

    const account = this.accountToDelete;
    this.activeDeletion = this.deleteAccountData(account);
    try {
      await this.activeDeletion;
    } finally {
      this.activeDeletion = undefined;
    }
  }

  async retryDelete(): Promise<void> {
    if (this.activeDeletion) {
      await this.activeDeletion;
    }
    this.deletionError.next(undefined);
    await this.gatherAndDelete();
  }

  suspendQueuedDeletion(): void {
    this.deletionSuspensionCount++;
  }

  async resumeQueuedDeletion(): Promise<void> {
    if (this.deletionSuspensionCount > 0) {
      this.deletionSuspensionCount--;
    }
    if (this.deletionSuspensionCount === 0) {
      await this.gatherAndDelete();
    }
  }

  private async deleteAccountData(account: IdbAccount): Promise<void> {
    this.isDeleting.next(true);
    this.deletionError.next(undefined);

    try {
      if (!this.deletionCommitted) {
        await this.cascadeDeleteService.deleteAccount(account, phase => {
          this.activeStoreName = phase.storeName;
          this.setDeletingMessage(phase.index, phase.total, phase.message);
        });
        this.deletionCommitted = true;
      }
      if (this.workspaceStore.account()?.guid === account.guid) {
        this.workspaceService.clear();
      }
      await this.applicationLifecycle.reconcileAccountRemoval(account.guid);
      this.resetDeletionState();
    } catch (error) {
      this.deletionError.next({
        accountGuid: account.guid,
        storeName: this.activeStoreName,
        message: this.deletionCommitted
          ? 'Account deleted, but the account list could not refresh. Retry refresh to see the saved changes.'
          : `Account deletion rolled back while processing ${this.activeStoreName}. Retry to try again.`,
        persistenceCommitted: this.deletionCommitted,
        cause: error
      });
    }
  }

  private resetDeletionState(): void {
    this.deletingMessaging.next(undefined);
    this.deletionError.next(undefined);
    this.isDeleting.next(false);
    this.accountToDelete = undefined;
    this.deletionCommitted = false;
  }
}
