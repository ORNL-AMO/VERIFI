import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged } from 'rxjs';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { IdbAccount } from '@data/models/idbModels/account';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';

/** Keep outcome feedback alive when the catalog route is left during deletion. */
@Injectable({ providedIn: 'root' })
export class AccountDeletionNotificationService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly deletions = inject(DeleteDataService);
  private readonly notifications = inject(NotificationService);
  private activeAccount?: Pick<IdbAccount, 'guid' | 'name'>;

  constructor() {
    this.deletions.isDeleting.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(deleting => {
      if (deleting) {
        const account = this.deletions.accountToDelete;
        if (account) this.activeAccount = { guid: account.guid, name: account.name };
        return;
      }
      if (!this.activeAccount || this.deletions.deletionError.value) return;
      const account = this.activeAccount;
      this.activeAccount = undefined;
      // The shared service finishes only after the cascade and catalog publication.
      this.notifications.success(`Deleted ${account.name}.`);
    });
    this.deletions.deletionError.pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe(failure => {
      if (!failure) return;
      const name = this.activeAccount?.name ?? this.deletions.accountToDelete?.name ?? 'the account';
      if (failure.persistenceCommitted) {
        this.notifications.warning(`Deleted ${name}, but the account list could not refresh.`, {
          message: 'Use Retry refresh to finish updating the account list.'
        });
      } else {
        this.notifications.danger(`Could not delete ${name}.`, {
          message: 'Use Retry deletion to try again.'
        });
      }
    });
  }
}
