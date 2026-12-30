import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { AccountDeletionError, DeleteDataService } from '@data/indexedDB/delete-data.service';
import { getNewIdbAccount, IdbAccount } from '@data/models/idbModels/account';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';
import { AccountDeletionNotificationService } from './account-deletion-notification.service';

describe('AccountDeletionNotificationService', () => {
  const account = { ...getNewIdbAccount(), guid: 'account-a', name: 'Example account' };
  const failure: AccountDeletionError = {
    accountGuid: account.guid, storeName: 'accounts', message: 'Injected deletion failure.', cause: new Error('Injected failure')
  };
  let deletions: { accountToDelete: IdbAccount; isDeleting: BehaviorSubject<boolean>; deletionError: BehaviorSubject<AccountDeletionError> };
  let notifications: NotificationService;

  beforeEach(() => {
    vi.useFakeTimers();
    deletions = { accountToDelete: undefined, isDeleting: new BehaviorSubject(false), deletionError: new BehaviorSubject(undefined) };
    TestBed.configureTestingModule({ providers: [{ provide: DeleteDataService, useValue: deletions }] });
    notifications = TestBed.inject(NotificationService);
    TestBed.inject(AccountDeletionNotificationService);
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });
  function start() { deletions.accountToDelete = account; deletions.isDeleting.next(true); }

  it('waits for completion and announces success only once', () => {
    expect(notifications.notifications()).toHaveLength(0);
    start();
    expect(notifications.notifications()).toHaveLength(0);
    deletions.isDeleting.next(false);
    deletions.isDeleting.next(false);
    expect(notifications.notifications()).toMatchObject([{ tone: 'success', title: 'Deleted Example account.' }]);
  });

  it('announces a rollback failure once without success', () => {
    start();
    deletions.deletionError.next(failure);
    deletions.deletionError.next(failure);
    expect(notifications.notifications()).toMatchObject([{ tone: 'danger', title: 'Could not delete Example account.' }]);
  });

  it('announces success after a failed deletion is retried successfully', () => {
    start(); deletions.deletionError.next(failure);
    deletions.deletionError.next(undefined);
    deletions.isDeleting.next(true);
    deletions.isDeleting.next(false);
    expect(notifications.notifications().map(notification => notification.tone)).toEqual(['danger', 'success']);
  });

  it('distinguishes a committed deletion with failed publication and its recovery', () => {
    start(); deletions.deletionError.next({ ...failure, persistenceCommitted: true });
    expect(notifications.notifications()).toMatchObject([{ tone: 'warning', title: 'Deleted Example account, but the account list could not refresh.' }]);
    deletions.deletionError.next(undefined);
    deletions.isDeleting.next(true);
    deletions.isDeleting.next(false);
    expect(notifications.notifications().map(notification => notification.tone)).toEqual(['warning', 'success']);
  });

  it('keeps distinct account names for consecutive deletions', () => {
    start(); deletions.isDeleting.next(false);
    deletions.accountToDelete = { ...account, guid: 'account-b', name: 'Second account' };
    deletions.isDeleting.next(true); deletions.isDeleting.next(false);
    expect(notifications.notifications().map(notification => notification.title)).toEqual(['Deleted Example account.', 'Deleted Second account.']);
  });

  it('unsubscribes when the application injector is destroyed', () => {
    start(); TestBed.resetTestingModule();
    deletions.isDeleting.next(false); deletions.deletionError.next(failure);
    expect(notifications.notifications()).toHaveLength(0);
  });
});
