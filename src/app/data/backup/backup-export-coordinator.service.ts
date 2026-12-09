import { Injectable } from '@angular/core';
import { AccountWorkspaceLoaderService } from '@data/account-workspace/account-workspace-loader.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { BackupFile } from '@data/models/backup-file';
import { BrowserBackupDownloadService } from './browser-backup-download.service';
import { JsonBackupSerializer } from './backup-serializer.service';
import { WorkspaceBackupSnapshotBuilder } from './backup-snapshot-builder.service';
import { PreparedProductionAccountBackup, ProductionAccountBackup, ProductionBackupError, PRODUCTION_BACKUP_RELEASE,
  prepareProductionAccountBackup, validateProductionAnalysisPredictors } from './production-account-backup';

@Injectable({ providedIn: 'root' })
export class BackupExportCoordinator {
  constructor(
    private readonly workspaceStore: AccountWorkspaceStore,
    private readonly loader: AccountWorkspaceLoaderService,
    private readonly builder: WorkspaceBackupSnapshotBuilder,
    private readonly serializer: JsonBackupSerializer,
    private readonly browserDownloads: BrowserBackupDownloadService
  ) { }

  async exportActiveAccount(options?: { downloadAsZip?: boolean }): Promise<BackupFile> {
    const backup = this.buildActiveAccountBackup();
    await this.deliverToBrowser(backup, options?.downloadAsZip);
    return backup;
  }

  async exportAccountByGuid(accountGuid: string, options?: { downloadAsZip?: boolean }): Promise<BackupFile> {
    const backup = await this.buildAccountBackupByGuid(accountGuid);
    await this.deliverToBrowser(backup, options?.downloadAsZip);
    return backup;
  }

  async exportFacility(facilityGuid: string): Promise<BackupFile> {
    const backup = this.buildFacilityBackup(facilityGuid);
    await this.deliverToBrowser(backup, false);
    return backup;
  }

  buildActiveAccountBackup(): BackupFile {
    const snapshot = this.workspaceStore.snapshot();
    if (!snapshot) {
      throw new Error('An account workspace must be loaded before creating a backup.');
    }
    return this.builder.buildAccountBackup(snapshot);
  }

  buildProductionAccountBackup(): PreparedProductionAccountBackup {
    const snapshot = this.workspaceStore.snapshot();
    if (!snapshot) {
      throw new ProductionBackupError('Open the account before exporting it for production.');
    }
    validateProductionAnalysisPredictors(snapshot);
    let backup: BackupFile;
    try {
      backup = this.builder.buildAccountBackup(snapshot);
    } catch (error) {
      throw new ProductionBackupError(error instanceof Error
        ? error.message
        : 'The account backup could not be prepared. Reopen the account and try again.');
    }
    return prepareProductionAccountBackup(backup);
  }

  deliverProductionAccountToBrowser(backup: ProductionAccountBackup, signal: AbortSignal): void {
    this.deliverJsonToBrowser(backup, `${this.serializer.getBaseName(backup)}_Production_${PRODUCTION_BACKUP_RELEASE}.json`, signal);
  }

  async buildAccountBackupByGuid(accountGuid: string): Promise<BackupFile> {
    const active = this.workspaceStore.snapshot();
    if (active?.account.guid === accountGuid) {
      return this.builder.buildAccountBackup(active);
    }
    const snapshot = await this.loader.load(accountGuid);
    return this.builder.buildAccountBackup(snapshot);
  }

  buildFacilityBackup(facilityGuid: string): BackupFile {
    const snapshot = this.workspaceStore.snapshot();
    if (!snapshot) {
      throw new Error('An account workspace must be loaded before creating a facility backup.');
    }
    return this.builder.buildFacilityBackup(snapshot, facilityGuid);
  }

  async deliverToBrowser(backup: BackupFile, downloadAsZip = false, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (downloadAsZip) {
      const blob = await this.serializer.createZip(backup);
      signal?.throwIfAborted();
      this.browserDownloads.downloadBlob(blob, this.serializer.getFileName(backup, 'zip'));
      return;
    }
    this.deliverJsonToBrowser(backup, this.serializer.getFileName(backup), signal);
  }

  private deliverJsonToBrowser(backup: BackupFile, fileName: string, signal?: AbortSignal): void {
    signal?.throwIfAborted();
    const contents = this.serializer.serialize(backup);
    signal?.throwIfAborted();
    this.browserDownloads.downloadText(contents, fileName);
  }
}
