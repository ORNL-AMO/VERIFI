import { Injectable, effect, inject, untracked } from '@angular/core';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { ApplicationLifecycleService } from './application-lifecycle.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';

/** Starts durable deletion markers independently of either version's presentation. */
@Injectable({ providedIn: 'root' })
export class AccountDeletionQueue {
  private readonly lifecycle = inject(ApplicationLifecycleService);
  private readonly deletions = inject(DeleteDataService);
  private readonly workspace = inject(AccountWorkspaceStore);
  constructor() {
    effect(() => {
      // Settings selects its replacement before cleanup; the catalog clears ownership explicitly.
      const activeGuid = this.workspace.account()?.guid;
      const marked = this.lifecycle.accountCatalog().filter(account => account.deleteAccount && account.guid !== activeGuid);
      untracked(() => { void this.deletions.setAccountToDelete(marked, account => account.guid !== this.workspace.account()?.guid); });
    });
  }
}
