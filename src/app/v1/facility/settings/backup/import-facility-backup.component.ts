import { Component, ElementRef, EventEmitter, Output, afterRenderEffect, computed, input, inject, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { BackupImportCoordinator } from '@data/backup/backup-import-coordinator.service';
import { FutureBackupVersionError, PreparedBackupFile, skippedPredictorReadingsNotice } from '@data/backup/backup-preparation.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';

interface FacilityOverwriteReview {
  readonly backup: PreparedBackupFile;
  readonly target: IdbFacility;
  readonly workspaceRevision: number;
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
  readonly overwriteReview = signal<FacilityOverwriteReview | undefined>(undefined);
  private readonly backupInput = viewChild<ElementRef<HTMLInputElement>>('backupInput');
  private readonly targetSelect = viewChild<ElementRef<HTMLSelectElement>>('targetSelect');
  private readonly reviewHeading = viewChild<ElementRef<HTMLElement>>('reviewHeading');
  private readonly reviewButton = viewChild<ElementRef<HTMLButtonElement>>('reviewButton');
  private editSelection?: 'file' | 'target';
  private fileRequest = 0;

  constructor() {
    let reviewing = false;
    afterRenderEffect(() => {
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
    if (!backup || this.backupFileError() || this.isImporting() || !this.account()) return false;
    if (this.workspaceImport() && (!this.workspace.isReady() || this.workspace.hasPending())) return false;
    return backup.backupFileType === 'Account'
      || (this.importMode.value === 'replace' ? !!this.target : this.canAddFacility());
  }

  close(): void {
    if (!this.isImporting()) {
      this.closed.emit();
    }
  }

  async setImportFile(files: FileList | null): Promise<void> {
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

  requestImport(): void {
    if (!this.canImport) return;
    const target = this.target;
    const backup = this.backupFile();
    if (this.needsOverwriteReview && backup && target) {
      this.overwriteReview.set({ backup, target, workspaceRevision: this.workspace.revision() });
      return;
    }
    void this.importBackupFile();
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
    if (this.workspaceImport() && replace && !this.overwriteReview()) return;

    this.isImporting.set(true);
    this.importMode.disable();
    this.targetGuid.disable();
    try {
      const backup = structuredClone(selectedBackup);
      if (backup.backupFileType === 'Account') {
        this.accountImported.emit((await this.backupImportCoordinator.importNewAccount(backup)).guid);
      } else {
        const importedFacility = replace
          ? await this.backupImportCoordinator.replaceFacility(backup, account, currentFacility!)
          : await this.backupImportCoordinator.importNewFacility(backup, account.guid);
        this.completed.emit(importedFacility);
      }
    } catch (error) {
      console.warn('VERIFI could not import the backup.', error);
      this.backupFileError.set('There was an error importing this backup file.');
    } finally {
      this.isImporting.set(false);
      this.overwriteReview.set(undefined);
      this.importMode.enable();
      this.targetGuid.enable();
    }
  }
}
