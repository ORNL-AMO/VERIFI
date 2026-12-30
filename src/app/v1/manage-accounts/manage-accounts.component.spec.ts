import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { PortalModule } from '@angular/cdk/portal';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountCatalogCommands } from '@app/application-lifecycle/account-catalog-commands.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { ManageAccountsComponent } from './manage-accounts.component';
import { ManageAccountsModule } from './manage-accounts.module';

describe('ManageAccountsComponent', () => {
  const account = { id: 1, guid: 'a', name: 'Local account' };
  let fixture: ComponentFixture<ManageAccountsComponent>;
  let lifecycle: { accountCatalog: ReturnType<typeof signal<any[]>>; refreshAccountCatalog: ReturnType<typeof vi.fn> };
  let commands: { pendingAccountGuid: ReturnType<typeof signal<string | null>>; removalRefreshRequired: ReturnType<typeof signal<string | null>>; markForDeletion: ReturnType<typeof vi.fn> };
  let navigation: { openCatalogAccount: ReturnType<typeof vi.fn>; showWelcome: ReturnType<typeof vi.fn> };
  let backups: { preparing: ReturnType<typeof signal<boolean>>; catalogAccountGuid: ReturnType<typeof signal<string | null>>; downloadCatalogAccount: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    lifecycle = { accountCatalog: signal([account]), refreshAccountCatalog: vi.fn(async () => [account]) };
    commands = { pendingAccountGuid: signal(null), removalRefreshRequired: signal(null), markForDeletion: vi.fn(async () => undefined) };
    navigation = { openCatalogAccount: vi.fn(async () => true), showWelcome: vi.fn() };
    backups = { preparing: signal(false), catalogAccountGuid: signal(null), downloadCatalogAccount: vi.fn(async () => ({ status: 'started' })) };
    TestBed.configureTestingModule({ imports: [ManageAccountsModule, PortalModule], providers: [
      { provide: ApplicationLifecycleService, useValue: lifecycle },
      { provide: AccountCatalogCommands, useValue: commands },
      { provide: AccountWorkspaceStore, useValue: { account: signal(account) } },
      { provide: WorkspaceNavigationService, useValue: navigation },
      { provide: ManualBackupDownloadService, useValue: backups },
      { provide: DeleteDataService, useValue: { isDeleting: new BehaviorSubject(false), deletionError: new BehaviorSubject(undefined), deletingMessaging: new BehaviorSubject(undefined) } }
    ] });
    fixture = TestBed.createComponent(ManageAccountsComponent);
    fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
  });

  function button(label: string): HTMLButtonElement {
    return [...fixture.nativeElement.querySelectorAll('button')].find(item => item.textContent.trim() === label);
  }

  it('renders active context and opens accounts through guarded navigation', async () => {
    expect(fixture.nativeElement.textContent).toContain('Active account');
    expect(fixture.nativeElement.querySelector('.manage-accounts__count').textContent.trim()).toBe('1 account');
    button('Local account').click(); await fixture.whenStable();
    expect(navigation.openCatalogAccount).toHaveBeenCalledWith('a', expect.any(Function));
  });

  it('allows returning to Welcome while an account is opening and suppresses late feedback after departure', async () => {
    let finish!: (opened: boolean) => void;
    navigation.openCatalogAccount.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const opening = fixture.componentInstance.open({ ...getNewIdbAccount(), ...account });
    fixture.detectChanges();
    expect(button('Back to welcome').disabled).toBe(false);
    expect(button('Back up account').disabled).toBe(true);
    expect(fixture.componentInstance.canLeave()).toBe(true);
    button('Back to welcome').click();
    expect(navigation.showWelcome).toHaveBeenCalledOnce();
    commands.pendingAccountGuid.set(account.guid); fixture.detectChanges();
    expect(button('Back to welcome').disabled).toBe(true);
    fixture.destroy();
    finish(false); await opening;
    expect(fixture.componentInstance.error()).toBe('');
  });

  it('offers a single JSON backup action', async () => {
    expect(fixture.nativeElement.textContent).not.toContain('ZIP');
    button('Back up account').click(); await fixture.whenStable();
    expect(backups.downloadCatalogAccount).toHaveBeenCalledWith('a', 'json', expect.any(AbortSignal));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Backup download started');
  });

  it('requires the confirmation portal before issuing a deletion command', async () => {
    button('Delete account').click(); fixture.detectChanges();
    expect(commands.markForDeletion).not.toHaveBeenCalled();
    expect(fixture.componentInstance.reviewedAccount()?.name).toBe('Local account');
    expect(TestBed.inject(ModalPortalService).activePortal()).not.toBeNull();
    await fixture.componentInstance.confirmDelete();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Deletion requested');
    expect(commands.markForDeletion).toHaveBeenCalledWith('a');
    expect(navigation.openCatalogAccount).not.toHaveBeenCalled();
  });

  it('shows a failure toast if the deletion request cannot be saved', async () => {
    commands.markForDeletion.mockRejectedValueOnce(new Error('Write failed'));
    button('Delete account').click(); fixture.detectChanges();
    await fixture.componentInstance.confirmDelete(); fixture.detectChanges();
    expect(TestBed.inject(NotificationService).notifications()).toMatchObject([{ tone: 'danger', title: 'Could not delete Local account.' }]);
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('could not be marked for deletion');
  });
  it('keeps deletion outcome feedback alive after leaving the catalog', () => {
    const deletions = TestBed.inject(DeleteDataService);
    const notifications = TestBed.inject(NotificationService);
    deletions.accountToDelete = { ...getNewIdbAccount(), ...account };
    deletions.isDeleting.next(true);
    fixture.destroy();
    deletions.isDeleting.next(false);
    expect(notifications.notifications()).toMatchObject([{ tone: 'success', title: 'Deleted Local account.' }]);
  });
  it('retains account-open errors and leaves other actions available', async () => {
    navigation.openCatalogAccount.mockRejectedValueOnce(new Error('Load failed'));
    button('Local account').click(); await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('could not be opened');
    expect(button('Back up account').disabled).toBe(false);
  });

  it('shows marked accounts without normal account actions', () => {
    lifecycle.accountCatalog.set([{ ...account, deleteAccount: true }]); fixture.detectChanges();
    expect(button('Local account')).toBeUndefined();
    expect(button('Delete account')).toBeUndefined();
  });

  it('keeps create and import available after the final account is removed', () => {
    lifecycle.accountCatalog.set([]); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.manage-accounts__count').textContent.trim()).toBe('0 accounts');
    expect(fixture.nativeElement.querySelector('[aria-label="No accounts"]')).not.toBeNull();
    expect(button('Add new account').disabled).toBe(false);
    expect(button('Import backup').disabled).toBe(false);
  });
});
