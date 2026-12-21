import { DOCUMENT } from '@angular/common';
import { TemplatePortal } from '@angular/cdk/portal';
import { Component, DestroyRef, TemplateRef, ViewChild, ViewContainerRef, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CanDeactivateFn } from '@angular/router';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountCatalogCommands } from '@app/application-lifecycle/account-catalog-commands.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { IdbAccount } from '@data/models/idbModels/account';
import { getBackupReminder } from '@app/v1/shared/backup/backup-reminder';
import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';
import { AccountDeletionNotificationService } from './account-deletion-notification.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { CreateAccountResult } from '@app/v1/welcome/welcome.models';
import { CreateAccountComponent } from '@app/v1/welcome/create-account/create-account.component';
import { ImportAccountBackupComponent } from '@app/v1/welcome/import-account-backup/import-account-backup.component';

@Component({
  selector: 'app-manage-accounts', standalone: false,
  templateUrl: './manage-accounts.component.html', styleUrls: ['./manage-accounts.component.css']
})
export class ManageAccountsComponent {
  private readonly lifecycle = inject(ApplicationLifecycleService);
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  private readonly destroy = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationService);
  private readonly deletionNotifications = inject(AccountDeletionNotificationService);
  readonly commands = inject(AccountCatalogCommands);
  readonly backups = inject(ManualBackupDownloadService);
  readonly deletions = inject(DeleteDataService);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly deleting = toSignal(this.deletions.isDeleting, { initialValue: false });
  readonly deletionError = toSignal(this.deletions.deletionError);
  readonly deletionProgress = toSignal(this.deletions.deletingMessaging);
  readonly loading = signal(true);
  readonly openingGuid = signal<string | null>(null);
  readonly backupGuid = signal<string | null>(null);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly panel = signal<'create' | 'import' | null>(null);
  readonly reviewedAccount = signal<IdbAccount | null>(null);
  readonly backDisabled = computed(() => this.loading() || !!this.commands.pendingAccountGuid()
    || this.backups.preparing() || this.deleting());
  readonly busy = computed(() => this.backDisabled() || !!this.openingGuid());
  readonly accounts = computed(() => this.lifecycle.accountCatalog().map(account => {
    const backup = getBackupReminder(account.lastBackup, new Date());
    return {
      account, active: this.workspace.account()?.guid === account.guid,
      type: account.isSingleFacilityCompany ? 'Single facility' : 'Portfolio',
      backup, backupLabel: backup.label.replace('Last backup: ', ''),
      modified: account.modifiedDate && Number.isFinite(new Date(account.modifiedDate).getTime())
        ? new Date(account.modifiedDate).toLocaleString() : 'Not available'
    };
  }).sort((a, b) => (new Date(b.account.modifiedDate || 0).getTime() || 0)
    - (new Date(a.account.modifiedDate || 0).getTime() || 0) || a.account.name.localeCompare(b.account.name)));
  private readonly downloadController = new AbortController();

  @ViewChild('confirmation') private confirmation!: TemplateRef<unknown>;
  @ViewChild('accountPanel') private accountPanel!: TemplateRef<unknown>;
  @ViewChild(CreateAccountComponent) private createPanel?: CreateAccountComponent;
  @ViewChild(ImportAccountBackupComponent) private importPanel?: ImportAccountBackupComponent;

  canLeave(): boolean {
    return !this.commands.pendingAccountGuid() && (!this.panel() || (!this.createPanel?.isCreating && !this.importPanel?.isImporting));
  }

  constructor() {
    this.destroy.onDestroy(() => { this.downloadController.abort(); this.modal.hide(); });
    void this.refresh();
  }

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      if (this.commands.removalRefreshRequired()) await this.commands.refreshRemoval();
      else await this.lifecycle.refreshAccountCatalog();
    } catch {
      if (!this.destroy.destroyed) this.error.set('The account list could not refresh. Try again.');
    } finally {
      if (!this.destroy.destroyed) this.loading.set(false);
    }
  }

  async open(account: IdbAccount): Promise<void> {
    if (this.busy() || this.commands.removalRefreshRequired() || account.deleteAccount) return;
    this.openingGuid.set(account.guid);
    this.error.set('');
    try {
      const opened = await this.navigation.openCatalogAccount(account.guid, () => !this.destroy.destroyed);
      if (!opened && !this.destroy.destroyed) this.error.set(`${account.name} was not opened. Try again when pending changes are resolved.`);
    } catch {
      if (!this.destroy.destroyed) this.error.set(`${account.name} could not be opened. You can try another account or download a backup.`);
    } finally {
      if (!this.destroy.destroyed) this.openingGuid.set(null);
    }
  }

  async download(account: IdbAccount): Promise<void> {
    if (this.busy() || this.commands.removalRefreshRequired() || account.deleteAccount) return;
    this.feedback.set('');
    this.error.set('');
    this.backupGuid.set(account.guid);
    const result = await this.backups.downloadCatalogAccount(account.guid, 'json', this.downloadController.signal);
    this.backupGuid.set(null);
    if (this.destroy.destroyed) return;
    if (result.status === 'failed' || result.status === 'warning') this.error.set(result.message ?? 'The backup could not be prepared.');
  }

  requestDelete(account: IdbAccount): void {
    if (this.busy() || this.commands.removalRefreshRequired() || account.deleteAccount) return;
    this.reviewedAccount.set(account);
    this.modal.show(new TemplatePortal(this.confirmation, this.container), { blockWorkspace: true });
  }

  closePanel(): void {
    this.panel.set(null);
    this.reviewedAccount.set(null);
    this.modal.hide();
  }

  async confirmDelete(): Promise<void> {
    const account = this.reviewedAccount();
    if (!account || this.busy()) return;
    this.closePanel();
    this.error.set('');
    this.feedback.set('');
    try {
      await this.commands.markForDeletion(account.guid);
      if (!this.destroy.destroyed) {
        this.document.getElementById('manage-accounts-title')?.focus();
      }
    } catch {
      if (!this.destroy.destroyed) {
        const message = this.commands.removalRefreshRequired()
          ? 'The deletion request was saved, but the account list could not refresh. Refresh the list to continue.'
          : `${account.name} could not be marked for deletion. Try again.`;
        this.error.set(message);
        this.notifications.danger(`Could not delete ${account.name}.`, { message });
      }
    }
  }

  openPanel(panel: 'create' | 'import'): void {
    if (this.busy()) return;
    this.panel.set(panel);
    this.modal.show(new TemplatePortal(this.accountPanel, this.container), { blockWorkspace: true });
  }

  async created(result: CreateAccountResult): Promise<void> {
    this.closePanel();
    try {
      if (result.path === 'singleFacility' && result.facility) await this.navigation.openFacility(result.facility.guid);
      else await this.navigation.openAccountData(result.account.guid);
    } catch {
      if (!this.destroy.destroyed) this.error.set('The account was created. Open it from the account list to continue.');
    }
  }

  async imported(account: IdbAccount): Promise<void> {
    this.closePanel();
    await this.open(account);
  }
}

export const manageAccountsLeaveGuard: CanDeactivateFn<ManageAccountsComponent> = component => component.canLeave();
