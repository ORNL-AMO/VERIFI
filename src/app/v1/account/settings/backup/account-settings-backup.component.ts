import { Component, DestroyRef, Injector, afterNextRender, TemplateRef, ViewChild, ViewContainerRef, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { TemplatePortal } from '@angular/cdk/portal';
import { BackupSettingsForm } from '@shared/settings-forms/settings-form.models';
import { BackupExportCoordinator } from '@data/backup/backup-export-coordinator.service';
import { PRODUCTION_BACKUP_RELEASE } from '@data/backup/production-account-backup';
import { IdbAccount } from '@data/models/idbModels/account';
import { AutomaticBackupStatus, AutomaticBackupsService } from '@platform/electron/automatic-backups.service';
import { ElectronBackupFileGateway } from '@platform/electron/electron-backup-file.gateway';
import { ManualBackupDownloadService, ManualBackupRequest, ProductionBackupReview } from '@app/v1/shared/backup/manual-backup-download.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { AccountSettingsDetailBase } from '../account-settings-detail.base';

@Component({
  selector: 'app-account-settings-backup',
  templateUrl: './account-settings-backup.component.html',
  styleUrls: ['../account-settings.component.css'],
  host: { style: 'display: block;' },
  standalone: false
})
export class AccountSettingsBackupComponent extends AccountSettingsDetailBase {
  private readonly backupExportCoordinator = inject(BackupExportCoordinator);
  private readonly automaticBackups = inject(AutomaticBackupsService);
  readonly navigation = inject(WorkspaceNavigationService);
  private readonly modalPortal = inject(ModalPortalService);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private backupOpener?: HTMLElement;
  readonly backupGateway = inject(ElectronBackupFileGateway);

  readonly automaticBackupStatus = toSignal(this.automaticBackups.status, { initialValue: 'disabled' as AutomaticBackupStatus });
  readonly automaticBackupSaving = toSignal(this.automaticBackups.saving, { initialValue: false });

  @ViewChild('backupConfirmModal') private readonly backupConfirmModal!: TemplateRef<unknown>;
  @ViewChild('productionBackupModal') private readonly productionBackupModal!: TemplateRef<unknown>;

  private finishProductionReview?: (confirmed: boolean) => void;
  readonly productionReview = signal<ProductionBackupReview | null>(null);
  readonly productionRelease = PRODUCTION_BACKUP_RELEASE;

  form: BackupSettingsForm;
  showBackupConfirm = false;
  showImportPanel = false;
  readonly backups = inject(ManualBackupDownloadService);
  backupRequest: ManualBackupRequest | null = null;
  backupName = '';

  readonly isBackingUp = this.backups.preparing;

  override ngOnDestroy(): void {
    this.finishProductionReview?.(false);
    super.ngOnDestroy();
    this.showBackupConfirm = false;
    this.modalPortal.hide();
  }

  get automaticBackupLabel(): string {
    if (!this.backupGateway.isAvailable) {
      return 'Available in the desktop application';
    }
    switch (this.automaticBackupStatus()) {
      case 'checking':
        return 'Checking selected backup file';
      case 'ready':
        return 'Automatic backup is ready';
      case 'pending':
        return 'Backup queued';
      case 'saving':
        return 'Saving backup file';
      case 'conflict':
        return 'Backup file needs review';
      case 'error':
        return 'Backup file needs attention';
      default:
        return this.account()?.dataBackupFilePath ? 'Backup file selected' : 'No automatic backup file selected';
    }
  }

  constructor() {
    super();
    effect(() => {
      const account = this.account();
      if (!account || !this.shouldRefreshSettingsForm(account.guid)) {
        return;
      }
      this.buildForm(account);
    });
    effect(() => {
      this.applyFormAvailability(this.canWrite());
    });
  }

  scheduleBackupSettingsSave(): void {
    this.scheduleSave(() => this.saveBackupSettings());
  }

  flushBackupSettingsSave(): void {
    this.flushSave(() => this.saveBackupSettings());
  }

  async saveBackupSettings(): Promise<void> {
    if (!this.form) {
      return;
    }
    this.applyFormAvailability(this.canWrite());
    await this.saveAccount('Saving backup settings', account => ({
      ...account,
      isSharedBackupFile: !!this.form.controls['isSharedBackupFile'].value,
      sharedFileAuthor: this.form.controls['sharedFileAuthor'].value,
      archiveOption: this.form.controls['archiveOption'].value
    }));
  }

  openBackupConfirm(format: 'json' | 'zip' = 'json'): void {
    const account = this.account();
    if (!account || !this.backups.available()) return;
    this.backupRequest = { scope: 'account', accountGuid: account.guid, format };
    this.backupName = this.navigation.singleFacilityContext()?.name ?? account.name;
    this.backupOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.showBackupConfirm = true;
    this.modalPortal.show(new TemplatePortal(this.backupConfirmModal, this.viewContainerRef));
  }

  cancelBackupConfirm(): void {
    this.showBackupConfirm = false;
    this.backupRequest = null;
    this.modalPortal.hide();
  }

  async confirmBackupDownload(): Promise<void> {
    const request = this.backupRequest;
    if (!request || !this.backups.available()) return;
    this.cancelBackupConfirm();
    await this.backups.download(request);
    if (this.destroyRef.destroyed) return;
    const opener = this.backupOpener;
    afterNextRender(() => { if (opener?.isConnected) opener.focus(); }, { injector: this.injector });
  }

  async exportForProduction(): Promise<void> {
    const account = this.account();
    if (!account || !this.backups.available()) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    await this.backups.download({
      scope: 'account', accountGuid: account.guid, format: 'json',
      confirmProduction: (review, signal) => this.reviewProductionExport(review, signal)
    });
    if (this.destroyRef.destroyed) return;
    afterNextRender(() => { if (opener?.isConnected) opener.focus(); }, { injector: this.injector });
  }

  completeProductionReview(confirmed: boolean): void {
    this.finishProductionReview?.(confirmed);
  }

  private reviewProductionExport(review: ProductionBackupReview, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted || this.destroyRef.destroyed) return Promise.resolve(false);
    return new Promise(resolve => {
      const portal = new TemplatePortal(this.productionBackupModal, this.viewContainerRef);
      const abort = () => this.completeProductionReview(false);
      this.finishProductionReview = confirmed => {
        signal.removeEventListener('abort', abort);
        this.finishProductionReview = undefined;
        this.productionReview.set(null);
        if (this.modalPortal.activePortal() === portal) this.modalPortal.hide();
        resolve(confirmed);
      };
      signal.addEventListener('abort', abort, { once: true });
      this.productionReview.set(review);
      this.modalPortal.show(portal, { blockWorkspace: true });
    });
  }

  async chooseAutomaticBackupLocation(): Promise<void> {
    const account = this.account();
    if (!account || !this.canWrite() || !this.backupGateway.isAvailable) {
      return;
    }
    const backupFile = this.backupExportCoordinator.buildActiveAccountBackup();
    const defaultPath = account.dataBackupFilePath ?? `${account.name}.json`;
    const savedFilePath = await this.backupGateway.chooseSavePath(defaultPath);
    if (!savedFilePath) {
      return;
    }

    await this.runSave('Saving automatic backup settings', async () => {
      await this.backupGateway.write(savedFilePath, backupFile);
      await this.automaticBackups.addOrUpdateFile(backupFile.dataBackupId, account.guid);
      const updatedAccount: IdbAccount = {
        ...structuredClone(account),
        dataBackupFilePath: savedFilePath,
        dataBackupId: backupFile.dataBackupId
      };
      await this.commandBoundary.execute(
        {
          entityKind: 'account',
          changeKind: 'update',
          entityGuid: updatedAccount.guid,
          label: 'Saving automatic backup settings',
          notification: { suppressSuccessToast: true },
          publication: { mode: 'patch', buildPatch: value => ({ account: value }) }
        },
        () => this.accountHandler.update(updatedAccount, updatedAccount.guid)
      );
      await this.automaticBackups.inspectCurrentAccountFile();
      await this.lifecycle.refreshAccountCatalog();
    });
  }

  openImportPanel(): void {
    this.showImportPanel = true;
    this.saveError = '';
  }

  closeImportPanel(): void {
    this.showImportPanel = false;
  }

  async openImportedAccount(account: IdbAccount): Promise<void> {
    this.closeImportPanel();
    await this.navigation.openAccount(account.guid);
  }

  private buildForm(account: IdbAccount): void {
    this.form = new FormGroup({
      isSharedBackupFile: new FormControl(!!account.isSharedBackupFile),
      sharedFileAuthor: new FormControl(account.sharedFileAuthor || ''),
      archiveOption: new FormControl(account.archiveOption || 'skip')
    });
    this.applyFormAvailability(untracked(() => this.canWrite()));
    this.trackSettingsForm(this.form, account.guid, () => this.saveBackupSettings());
  }

  private applyFormAvailability(canWrite: boolean): void {
    const hasAutomaticBackupFile = !!this.account()?.dataBackupFilePath;
    this.setFormEnabled(this.form, canWrite && hasAutomaticBackupFile);
    this.setControlEnabled(
      this.form?.controls['sharedFileAuthor'],
      canWrite && hasAutomaticBackupFile && !!this.form?.controls['isSharedBackupFile'].value
    );
  }
}
