import { Component, DestroyRef, ElementRef, EventEmitter, Output, afterRenderEffect, computed, input, inject, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { BackupImportCoordinator, BackupImportPublicationError, BackupImportReceipt } from '@data/backup/backup-import-coordinator.service';
import { FacilityImportDestinationConflict, FacilityOverwriteBaseline, FacilityOverwriteConflict } from '@data/backup/backup-import-command.service';
import { FutureBackupVersionError, PreparedBackupFile, skippedPredictorReadingsNotice } from '@data/backup/backup-preparation.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';

interface FacilityOverwriteReview {
  readonly backup: PreparedBackupFile;
  readonly target: IdbFacility;
  readonly workspaceRevision: number;
  readonly baseline: FacilityOverwriteBaseline;
}

@Component({
  selector: 'app-import-facility-backup-panel',
  templateUrl: './import-facility-backup.component.html',
  styleUrls: ['../../../shared/creation-flow/creation-flow.css', './import-facility-backup.component.css'],
  imports: [WorkspaceSlideoutComponent, IconComponent, ReactiveFormsModule],
  standalone: true
})
export class ImportFacilityBackupComponent {
  @Output() closed = new EventEmitter<void>();
  @Output() completed = new EventEmitter<IdbFacility>();
  @Output() accountImported = new EventEmitter<string>();

  private readonly backupImportCoordinator = inject(BackupImportCoordinator);
  private readonly workspace = inject(AccountWorkspaceStore);

  readonly account = this.workspace.account;
  readonly facilityContext = input<IdbFacility | undefined>();
  readonly workspaceImport = input(false);
  readonly facility = computed(() => this.facilityContext() ?? this.workspace.selectedFacility());
  readonly facilities = computed(() => this.workspace.facilities().filter(facility => facility.accountId === this.account()?.guid));
  readonly canAddFacility = computed(() => !this.workspaceImport() || this.account()?.isSingleFacilityCompany !== true);
  readonly importMode = new FormControl<'new' | 'replace'>('replace', { nonNullable: true });
  readonly targetGuid = new FormControl('', { nonNullable: true });

  readonly backupFile = signal<PreparedBackupFile | undefined>(undefined);
  readonly backupFileError = signal('');
  readonly backupFileNotice = signal('');
  readonly selectedFileName = signal('');
  readonly isImporting = signal(false);
  readonly preparingReview = signal(false);
  readonly busy = computed(() => this.isImporting() || this.preparingReview());
  readonly committedImport = signal<BackupImportReceipt | undefined>(undefined);
  readonly refreshError = signal('');
  readonly overwriteReview = signal<FacilityOverwriteReview | undefined>(undefined);
  private readonly backupInput = viewChild<ElementRef<HTMLInputElement>>('backupInput');
  private readonly targetSelect = viewChild<ElementRef<HTMLSelectElement>>('targetSelect');
  private readonly reviewHeading = viewChild<ElementRef<HTMLElement>>('reviewHeading');
  private readonly reviewButton = viewChild<ElementRef<HTMLButtonElement>>('reviewButton');
  private readonly refreshButton = viewChild<ElementRef<HTMLButtonElement>>('refreshButton');
  private editSelection?: 'file' | 'target';
  private fileRequest = 0;

  constructor() {
    const unregister = inject(UnsavedChangesService).registerNavigationPreflight(async () => !this.isImporting());
    inject(DestroyRef).onDestroy(unregister);
    let reviewing = false, recovering = false;
    afterRenderEffect(() => {
      const refresh = this.refreshButton();
      if (this.committedImport()) {
        if (!recovering && refresh && !this.busy()) {
          recovering = true;
          refresh.nativeElement.focus();
        }
        reviewing = false;
        return;
      }
      recovering = false;
      const next = !!this.overwriteReview();
      if (next === reviewing) return;
      const editField = this.editSelection === 'file' ? this.backupInput() : this.editSelection === 'target' ? this.targetSelect() : undefined;
      const focusTarget = next ? this.reviewHeading() : editField ?? this.reviewButton();
      if (!focusTarget) return;
      reviewing = next;
      this.editSelection = undefined;
      focusTarget.nativeElement.focus();
    });
  }

  get backupName(): string {
    const backup = this.backupFile();
    return (backup?.backupFileType === 'Account' ? backup.account?.name : backup?.facility?.name) ?? '';
  }

  get meterCount(): number {
    return this.backupFile()?.meters?.length || 0;
  }

  get predictorCount(): number {
    return this.backupFile()?.predictors?.length || 0;
  }

  get target(): IdbFacility | undefined {
    return this.workspaceImport() ? this.facilities().find(facility => facility.guid === this.targetGuid.value) : this.facility();
  }

  get needsOverwriteReview(): boolean {
    return this.workspaceImport() && this.backupFile()?.backupFileType === 'Facility' && this.importMode.value === 'replace';
  }

  get canImport(): boolean {
    const backup = this.backupFile();
    if (!backup || this.backupFileError() || this.busy() || this.committedImport() || !this.account()) return false;
    if (this.workspaceImport() && (!this.workspace.isReady() || this.workspace.hasPending())) return false;
    return backup.backupFileType === 'Account'
      || (this.importMode.value === 'replace' ? !!this.target : this.canAddFacility());
  }

  close(): void {
    if (!this.busy()) {
      this.closed.emit();
    }
  }

  async setImportFile(files: FileList | null): Promise<void> {
    if (this.busy() || this.committedImport()) return;
    const request = ++this.fileRequest;
    const file = files?.[0];
    this.backupFile.set(undefined);
    this.backupFileError.set('');
    this.backupFileNotice.set('');
    this.selectedFileName.set(file?.name || '');
    this.overwriteReview.set(undefined);

    if (!file) {
      return;
    }

    try {
      const fileText = await file.text();
      if (request !== this.fileRequest) return;
      const preparedBackup = this.backupImportCoordinator.prepareTextBackup(fileText);

      if (preparedBackup.origin !== 'VERIFI') {
        this.backupFileError.set('Selected file does not come from VERIFI and cannot be imported.');
        return;
      }

      if (preparedBackup.backupFileType !== 'Facility' && !this.workspaceImport()) {
        this.backupFileError.set('Selected file is an account backup. Facility settings can import facility backup files only.');
        return;
      }

      this.backupFile.set(preparedBackup);
      this.backupFileNotice.set(skippedPredictorReadingsNotice(preparedBackup));
      if (this.workspaceImport()) {
        const canAdd = this.canAddFacility();
        const defaultTarget = canAdd ? this.facilityContext() : this.facilities()[0];
        this.importMode.reset(canAdd ? 'new' : 'replace');
        this.targetGuid.reset(defaultTarget?.guid ?? '');
      }
    } catch (error) {
      if (request !== this.fileRequest) return;
      console.warn('VERIFI could not read the backup.', error);
      this.backupFileError.set(error instanceof FutureBackupVersionError
        ? error.message
        : error instanceof Error ? error.message : 'Selected file is not a valid VERIFI backup.');
    }
  }

  async requestImport(): Promise<void> {
    if (!this.canImport) return;
    const target = this.target;
    const backup = this.backupFile();
    const account = this.account();
    if (this.needsOverwriteReview && backup && target && account) {
      const workspaceRevision = this.workspace.revision();
      this.preparingReview.set(true);
      try {
        const baseline = await this.backupImportCoordinator.reviewFacilityOverwrite(account, target);
        if (!this.needsOverwriteReview || backup !== this.backupFile() || target !== this.target || workspaceRevision !== this.workspace.revision()) return;
        this.backupFileNotice.set(skippedPredictorReadingsNotice(backup));
        this.overwriteReview.set({ backup, target, workspaceRevision, baseline });
      } catch (error) {
        if (!await this.resolveImportConflict(error, account.guid)) {
          this.backupFileNotice.set('The facility could not be checked. Try reviewing the overwrite again.');
        }
      } finally {
        this.preparingReview.set(false);
      }
    } else {
      await this.importBackupFile();
    }
  }

  backToFile(editSelection?: 'file' | 'target'): void {
    if (this.isImporting()) return;
    this.editSelection = editSelection;
    this.overwriteReview.set(undefined);
  }

  async confirmOverwrite(): Promise<void> {
    const review = this.overwriteReview();
    if (!review || !this.canImport) return;
    if (review.backup !== this.backupFile() || review.target !== this.target || review.workspaceRevision !== this.workspace.revision()) {
      this.overwriteReview.set(undefined);
      this.backupFileNotice.set('Workspace data changed. Review the facility and confirm again.');
      return;
    }
    await this.importBackupFile();
  }

  async importBackupFile(): Promise<void> {
    const account = this.account();
    const currentFacility = this.target;
    const selectedBackup = this.backupFile();
    if (!account || !this.canImport || !selectedBackup) return;
    const replace = selectedBackup.backupFileType === 'Facility' && this.importMode.value === 'replace';
    const review = this.overwriteReview();
    if (this.workspaceImport() && replace && !review) return;

    this.isImporting.set(true);
    this.importMode.disable();
    this.targetGuid.disable();
    let imported: BackupImportReceipt | undefined;
    try {
      const backup = structuredClone(selectedBackup);
      if (backup.backupFileType === 'Account') {
        imported = { scope: 'account', accountGuid: (await this.backupImportCoordinator.importNewAccount(backup)).guid };
      } else {
        let importedFacility: IdbFacility;
        if (replace) {
          importedFacility = await this.backupImportCoordinator.replaceFacility(backup, account, currentFacility!, ...(review ? [review.baseline] as const : []));
        } else if (this.workspaceImport()) {
          importedFacility = await this.backupImportCoordinator.importNewFacility(backup, account.guid, 0, account);
        } else {
          importedFacility = await this.backupImportCoordinator.importNewFacility(backup, account.guid);
        }
        imported = { scope: 'facility', accountGuid: account.guid, facility: importedFacility };
      }
    } catch (error) {
      if (error instanceof BackupImportPublicationError) this.committedImport.set(error.receipt);
      else if (!await this.resolveImportConflict(error, account.guid)) {
        console.warn('VERIFI could not import the backup.', error);
        this.backupFileError.set('There was an error importing this backup file.');
      }
    } finally {
      this.isImporting.set(false);
      this.overwriteReview.set(undefined);
      this.importMode.enable();
      this.targetGuid.enable();
    }
    if (imported) this.finishImport(imported);
  }

  async refreshImportedWorkspace(): Promise<void> {
    const imported = this.committedImport();
    if (!imported || this.busy()) return;
    this.isImporting.set(true);
    this.refreshError.set('');
    try {
      await this.backupImportCoordinator.recoverImport(imported);
      this.committedImport.set(undefined);
    } catch {
      this.refreshError.set('The workspace could not be refreshed. Try refreshing again.');
      return;
    } finally {
      this.isImporting.set(false);
    }
    this.finishImport(imported);
  }

  private finishImport(imported: BackupImportReceipt): void {
    if (imported.scope === 'account') this.accountImported.emit(imported.accountGuid);
    else this.completed.emit(imported.facility);
  }

  private async resolveImportConflict(error: unknown, accountGuid: string): Promise<boolean> {
    if (!(error instanceof FacilityOverwriteConflict) && !(error instanceof FacilityImportDestinationConflict)) return false;
    this.overwriteReview.set(undefined);
    if (error instanceof FacilityImportDestinationConflict && error.unavailable) {
      this.backupFileError.set('The destination account is no longer available. Open another workspace to import this backup.');
      return true;
    }
    try {
      await this.backupImportCoordinator.refreshFacilityWorkspace(accountGuid);
      if (!this.canAddFacility()) {
        const facilities = this.facilities();
        this.importMode.setValue('replace');
        this.targetGuid.setValue(facilities.length === 1 ? facilities[0].guid : '');
      }
      this.backupFileNotice.set(error instanceof FacilityOverwriteConflict
        ? 'Facility data changed. Review the updated facility before overwriting.'
        : 'The destination account changed. Review your import choices.');
    } catch {
      this.backupFileNotice.set('The destination account or facility changed. Reopen the account to refresh it before importing.');
    }
    return true;
  }
}
