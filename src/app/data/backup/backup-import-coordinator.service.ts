import { Injectable } from '@angular/core';
import { AnalyticsService } from '@platform/analytics/analytics.service';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { DeleteDataService } from '@data/indexedDB/delete-data.service';
import { FACILITY_DELETION_MESSAGES } from '@data/indexedDB/facility-deletion.config';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { LoadingService } from '@app/core-components/loading/loading.service';
import { ToastNotificationsService } from '@shared/notifications/toast-notifications.service';
import { BackupPreparationService, PreparedBackupFile, skippedPredictorReadingsNotice } from './backup-preparation.service';
import { BackupComparisonService, FacilityBackupDifference } from './backup-comparison.service';
import { BackupImportCommandService } from './backup-import-command.service';

export interface PreparedBackupSelection {
  readonly selectedFacility: IdbFacility;
  readonly backup: PreparedBackupFile;
}

@Injectable({ providedIn: 'root' })
export class BackupImportCoordinator {
  constructor(
    private readonly backupPreparation: BackupPreparationService,
    private readonly backupComparison: BackupComparisonService,
    private readonly backupImportCommand: BackupImportCommandService,
    private readonly loadingService: LoadingService,
    private readonly commandBoundary: WorkspaceCommandBoundary,
    private readonly accountHandler: AccountCommandHandler,
    private readonly applicationLifecycle: ApplicationLifecycleService,
    private readonly workspaceService: AccountWorkspaceService,
    private readonly deleteDataService: DeleteDataService,
    private readonly analytics: AnalyticsService,
    private readonly toastNotifications: ToastNotificationsService
  ) { }

  get visualizationImportSummary() { return this.backupImportCommand.visualizationImportSummary; }

  clearVisualizationImportSummary(): void { this.backupImportCommand.clearVisualizationImportSummary(); }

  prepareParsedBackup(input: unknown): PreparedBackupFile {
    return this.backupPreparation.prepare(input);
  }

  prepareTextBackup(text: string): PreparedBackupFile {
    return this.prepareParsedBackup(JSON.parse(text));
  }

  extractFacility(backup: PreparedBackupFile, facilityGuid: string): PreparedBackupFile {
    return this.backupPreparation.extractFacility(backup, facilityGuid);
  }

  comparePreparedAccountBackup(backup: PreparedBackupFile): Array<FacilityBackupDifference> {
    return this.backupComparison.comparePreparedAccountBackup(backup);
  }

  async importNewAccount(backup: PreparedBackupFile): Promise<IdbAccount> {
    this.analytics.sendEvent('import_backup_file');
    this.deleteDataService.suspendQueuedDeletion();
    try {
      const newAccount = await this.backupImportCommand.importAccountBackupFile(backup, 0);
      await this.accountHandler.update(newAccount, newAccount.guid);
      await this.applicationLifecycle.activatePersistedAccount(newAccount.guid);
      this.warnAboutSkippedPredictorReadings(backup);
      return newAccount;
    } finally {
      await this.deleteDataService.resumeQueuedDeletion();
    }
  }

  async replaceActiveAccount(backup: PreparedBackupFile): Promise<IdbAccount> {
    this.analytics.sendEvent('import_backup_file');
    this.deleteDataService.suspendQueuedDeletion();
    try {
      const newAccount = await this.applicationLifecycle.replaceActiveAccount(
        () => this.backupImportCommand.importAccountBackupFile(backup, 0)
      );
      this.warnAboutSkippedPredictorReadings(backup);
      return newAccount;
    } finally {
      await this.deleteDataService.resumeQueuedDeletion();
    }
  }

  async importNewFacility(backup: PreparedBackupFile, selectedAccountGuid: string, currIdx = 0): Promise<IdbFacility> {
    this.analytics.sendEvent('import_backup_file');
    const result = await this.commandBoundary.execute(
      { entityKind: 'facility', changeKind: 'add', label: 'Importing facility' },
      async () => {
        const { facility } = await this.backupImportCommand.importFacilityBackupFile(backup, selectedAccountGuid, currIdx);
        return facility;
      }
    );
    this.workspaceService.selectFacility(result.value.guid);
    this.warnAboutSkippedPredictorReadings(backup);
    return result.value;
  }

  async replaceFacility(
    backup: PreparedBackupFile,
    selectedAccount: IdbAccount,
    facilityToReplace: IdbFacility
  ): Promise<IdbFacility> {
    this.analytics.sendEvent('import_backup_file');
    const result = await this.commandBoundary.execute(
      { entityKind: 'facility', changeKind: 'bulk', label: 'Replacing facility' },
      async () => {
        FACILITY_DELETION_MESSAGES.forEach(message => this.loadingService.addLoadingMessage(message));
        this.loadingService.setContext('import-facility-backup');
        this.loadingService.setTitle('Replacing facility');
        const { facility } = await this.backupImportCommand.replaceFacilityBackupFile(
          backup,
          selectedAccount.guid,
          facilityToReplace,
          0
        );
        return facility;
      }
    );
    this.workspaceService.selectFacility(result.value.guid);
    this.warnAboutSkippedPredictorReadings(backup);
    return result.value;
  }

  async importSelectedFacilities(
    selectedAccount: IdbAccount,
    preparedFacilities: Array<PreparedBackupSelection>,
    facilityImportSelections: Record<string, { importAs: 'new' | 'replace'; replacedFacility?: string }>,
    accountFacilities: Array<IdbFacility>
  ): Promise<void> {
    this.analytics.sendEvent('import_backup_file');
    await this.commandBoundary.execute(
      { entityKind: 'facility', changeKind: 'bulk', label: 'Importing facilities' },
      async () => {
        await this.backupImportCommand.importSelectedFacilities(
          selectedAccount,
          preparedFacilities,
          facilityImportSelections,
          accountFacilities
        );
      }
    );
    this.warnAboutSkippedPredictorReadings(...preparedFacilities.map(selection => selection.backup));
  }

  private warnAboutSkippedPredictorReadings(...backups: PreparedBackupFile[]): void {
    const message = skippedPredictorReadingsNotice(...backups);
    if (message) {
      this.toastNotifications.showToast('Backup imported with missing predictor data', message, 15000, false, 'alert-warning');
    }
  }
}
