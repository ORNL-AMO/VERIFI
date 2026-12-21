import { Injectable, effect, inject, untracked } from '@angular/core';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { ApplicationLifecycleService } from './application-lifecycle.service';

/** Starts durable deletion markers independently of either version's presentation. */
@Injectable({ providedIn: 'root' })
export class AccountDeletionQueue {
  private readonly lifecycle = inject(ApplicationLifecycleService);
  private readonly deletions = inject(DeleteDataService);
  constructor() {
    effect(() => {
      const marked = this.lifecycle.accountCatalog().filter(account => account.deleteAccount);
      untracked(() => { void this.deletions.setAccountToDelete(marked); });
    });
  }
}
