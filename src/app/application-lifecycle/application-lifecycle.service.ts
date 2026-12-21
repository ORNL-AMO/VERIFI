import { computed, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceSelectionStorageService } from '@data/account-workspace/workspace-selection-storage.service';
import { AutomaticBackupsService } from '@platform/electron/automatic-backups.service';
import { ElectronService } from '@platform/electron/electron.service';
import { AccountdbService } from '@data/indexedDB/account-db.service';
import { AnalysisSelectionRepairService } from '@data/indexedDB/analysis-selection-repair.service';
import { ApplicationInstanceDbService } from '@data/indexedDB/application-instance-db.service';
import { CustomEmissionsDbService } from '@data/indexedDB/custom-emissions-db.service';
import { DataMigrationRunnerService } from '@data/indexedDB/data-migrations/data-migration-runner.service';
import { FacilitydbService } from '@data/indexedDB/facility-db.service';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { IdbAccount } from '@data/models/idbModels/account';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { AppStartupState, AppStartupStep } from './application-lifecycle.models';
import { ApplicationInstanceData } from '@data/models/idbModels/applicationInstanceData';

const INITIAL_STATE: AppStartupState = { status: 'idle' };

@Injectable({ providedIn: 'root' })
export class ApplicationLifecycleService {
  private readonly writableState = signal<AppStartupState>(INITIAL_STATE);
  private readonly writablePersistenceReady = signal(false);
  private readonly writableAccountCatalog = signal<readonly IdbAccount[]>([]);
  private readonly writableApplicationMetadata = signal<ApplicationInstanceData | undefined>(undefined);
  private activeInitialization?: Promise<AppStartupState>;

  readonly state = this.writableState.asReadonly();
  readonly persistenceReady = this.writablePersistenceReady.asReadonly();
  readonly accountCatalog = this.writableAccountCatalog.asReadonly();
  readonly applicationMetadata = this.writableApplicationMetadata.asReadonly();
  readonly usableAccounts = computed(() => this.accountCatalog().filter(account => !account.deleteAccount));
  readonly hasAccounts = computed(() => this.usableAccounts().length > 0);
  readonly isInitializing = computed(() => this.state().status === 'initializing');
  readonly error = computed(() => this.state().error);

  constructor(
    private transactions: IndexedDbTransactionService,
    private migrations: DataMigrationRunnerService,
    private applicationInstance: ApplicationInstanceDbService,
    private eGrid: EGridService,
    private accounts: AccountdbService,
    private facilities: FacilitydbService,
    private customEmissions: CustomEmissionsDbService,
    private analysisSelectionRepair: AnalysisSelectionRepairService,
    private workspace: AccountWorkspaceService,
    private workspaceStore: AccountWorkspaceStore,
    private selectionStorage: WorkspaceSelectionStorageService,
    private electron: ElectronService,
    private automaticBackups: AutomaticBackupsService
  ) { }

  initialize(): Promise<AppStartupState> {
    if (this.activeInitialization) { return this.activeInitialization; }
    const currentState = this.state();
    if (currentState.status === 'ready' || currentState.status === 'empty' || currentState.status === 'error') {
      return Promise.resolve(currentState);
    }
    const active = this.runInitialization().finally(() => {
      if (this.activeInitialization === active) { this.activeInitialization = undefined; }
    });
    this.activeInitialization = active;
    return active;
  }

  retry(): Promise<AppStartupState> {
    if (this.activeInitialization) { return this.activeInitialization; }
    this.writableState.set(INITIAL_STATE);
    return this.initialize();
  }

  async refreshAccountCatalog(): Promise<readonly IdbAccount[]> {
    const accounts = sortAccounts(await firstValueFrom(this.accounts.getAll()));
    this.writableAccountCatalog.set(accounts);
    return accounts;
  }

  async activatePersistedAccount(accountGuid: string, isCurrent?: () => boolean): Promise<void> {
    const current = isCurrent ?? (() => true);
    if (!current()) { return; }
    await this.refreshAccountCatalog();
    if (!current()) { return; }
    const account = this.usableAccounts().find(item => item.guid === accountGuid);
    if (!account) {
      throw new Error('The requested account is not available in the account catalog.');
    }

    const result = await (isCurrent ? this.workspace.selectAccount(accountGuid, isCurrent) : this.workspace.selectAccount(accountGuid));
    if (!current()) { return; }
    if (result !== 'published') {
      throw new Error('The requested account workspace was superseded before it could be loaded.');
    }
    this.writableState.set({ status: 'ready' });
  }

  async createAccount(account: IdbAccount): Promise<IdbAccount> {
    const created = await firstValueFrom(this.accounts.addWithObservable({ ...account }));
    await this.activatePersistedAccount(created.guid);
    return created;
  }

  async replaceActiveAccount(importReplacement: () => Promise<IdbAccount>): Promise<IdbAccount> {
    const previousAccount = this.workspaceStore.account();
    if (!previousAccount?.guid) {
      throw new Error('An active account is required before replacing it.');
    }

    const replacement = await importReplacement();
    await this.activatePersistedAccount(replacement.guid);

    try {
      await firstValueFrom(this.accounts.updateWithObservable({ ...previousAccount, deleteAccount: true }));
      await this.refreshAccountCatalog();
    } catch (error) {
      console.warn('Replacement account activated, but the previous account could not be marked for deletion.', error);
    }

    return replacement;
  }

  async handleMarkedAccountDeletion(accountGuid: string): Promise<readonly IdbAccount[]> {
    const accounts = await this.refreshAccountCatalog();
    const usableAccounts = this.usableAccounts();
    if (this.workspaceStore.account()?.guid !== accountGuid) {
      if (usableAccounts.length === 0) {
        this.workspace.clear();
        this.selectionStorage.clearAccount();
        this.writableState.set({ status: 'empty', message: 'No accounts are available.' });
      }
      return accounts;
    }

    const replacement = resolveInitialAccount(usableAccounts, this.selectionStorage.read().accountId);
    if (!replacement) {
      this.workspace.clear();
      this.selectionStorage.clearAccount();
      this.writableState.set({ status: 'empty', message: 'No accounts are available.' });
      return accounts;
    }

    const result = await this.workspace.selectAccount(replacement.guid);
    if (result !== 'published') {
      throw new Error('The replacement account workspace was superseded before it could be loaded.');
    }
    this.writableState.set({ status: 'ready' });
    return accounts;
  }

  /** Catalog management leaves the user in the catalog instead of loading a replacement. */
  async reconcileAccountRemoval(accountGuid: string): Promise<readonly IdbAccount[]> {
    const removed = this.accountCatalog().find(account => account.guid === accountGuid);
    if (this.workspaceStore.account()?.guid === accountGuid) {
      this.workspace.clear();
      this.selectionStorage.clearAccount();
    } else if (removed?.id !== undefined && this.selectionStorage.read().accountId === removed.id) {
      this.selectionStorage.clearAccount();
    }
    const accounts = await this.refreshAccountCatalog();
    if (!this.hasAccounts()) {
      this.writableState.set({ status: 'empty', message: 'No accounts are available.' });
    }
    return accounts;
  }

  async updateApplicationMetadata(
    update: (current: ApplicationInstanceData) => ApplicationInstanceData
  ): Promise<ApplicationInstanceData> {
    const current = this.applicationMetadata();
    if (!current) { throw new Error('Application instance metadata is not ready.'); }
    const updated = await firstValueFrom(
      this.applicationInstance.updateWithObservable(update({ ...current }))
    );
    this.writableApplicationMetadata.set(updated);
    return updated;
  }

  private async runInitialization(): Promise<AppStartupState> {
    let currentStep: AppStartupStep = 'database';
    try {
      this.setStep(currentStep, 'Opening application data...');
      await this.transactions.runTransaction(['application'], 'readonly', transaction =>
        transaction.getAll('application')
      );

      currentStep = 'migrations';
      this.setStep(currentStep, 'Updating application data...');
      await this.migrations.runMigrations();
      this.writablePersistenceReady.set(true);

      currentStep = 'application-metadata';
      this.setStep(currentStep, 'Initializing application metadata...');
      this.writableApplicationMetadata.set(
        await this.applicationInstance.initializeApplicationInstanceData()
      );

      currentStep = 'reference-data';
      this.setStep(currentStep, 'Loading reference data...');
      await Promise.all([this.eGrid.parseZipCodeLongLat(), this.eGrid.parseEGridData()]);

      currentStep = 'account-catalog';
      this.setStep(currentStep, 'Loading accounts...');
      await this.refreshAccountCatalog();

      currentStep = 'account-selection';
      this.setStep(currentStep, 'Selecting an account...');
      const account = resolveInitialAccount(this.usableAccounts(), this.selectionStorage.read().accountId);
      if (!account) {
        this.workspace.clear();
        this.selectionStorage.clearAccount();
        await this.initializeOptionalIntegrations();
        return this.finish({ status: 'empty', message: 'No accounts are available.' });
      }

      await this.removeObsoleteCustomEmissions(account.guid);

      currentStep = 'workspace';
      this.setStep(currentStep, 'Loading account workspace...');
      await this.workspace.selectAccount(account.guid);
      await this.repairAnalysisSelections();

      await this.initializeOptionalIntegrations();
      return this.finish({ status: 'ready' });
    } catch (cause) {
      const state: AppStartupState = {
        status: 'error',
        step: currentStep,
        message: startupErrorMessage(currentStep),
        error: {
          step: currentStep,
          message: startupErrorMessage(currentStep),
          retryable: true,
          cause
        }
      };
      this.writableState.set(state);
      return state;
    }
  }

  private async initializeOptionalIntegrations(): Promise<void> {
    if (this.electron.isElectron) {
      this.setStep('electron-metadata', 'Loading automatic backup metadata...');
      try {
        await this.automaticBackups.initializeMetadata();
      } catch (error) {
        console.warn('Automatic backup metadata could not be loaded.', error);
      }
    }

    this.setStep('automatic-backups', 'Starting automatic backups...');
    try {
      this.automaticBackups.subscribeData();
    } catch (error) {
      console.warn('Automatic backup observation could not be started.', error);
    }
  }

  private async removeObsoleteCustomEmissions(accountGuid: string): Promise<void> {
    const emissions = await this.customEmissions.getAllAccountCustomEmissions(accountGuid);
    const obsolete = emissions.filter(item => item.subregion === 'U.S. Average' && item.id !== undefined);
    await Promise.all(obsolete.map(item => firstValueFrom(this.customEmissions.deleteWithObservable(item.id))));
  }

  private async repairAnalysisSelections(): Promise<void> {
    const snapshot = this.workspaceStore.snapshot();
    if (!snapshot) { return; }
    let changed = false;
    const accountResult = this.analysisSelectionRepair.repairAccount(snapshot.account, [...snapshot.accountAnalyses]);
    if (accountResult.isChanged) {
      await firstValueFrom(this.accounts.updateWithObservable(accountResult.account));
      changed = true;
    }
    for (const facility of snapshot.facilities) {
      const result = this.analysisSelectionRepair.repairFacility(facility, [...snapshot.facilityAnalyses]);
      if (result.isChanged) {
        await firstValueFrom(this.facilities.updateWithObservable(result.facility));
        changed = true;
      }
    }
    if (changed) { await this.workspace.reloadActiveWorkspace(false); }
  }

  private setStep(step: AppStartupStep, message: string): void {
    this.writableState.set({ status: 'initializing', step, message });
  }

  private finish(state: AppStartupState): AppStartupState {
    this.writableState.set(state);
    return state;
  }
}

export function resolveInitialAccount(
  accounts: readonly IdbAccount[],
  storedAccountId: number | undefined
): IdbAccount | undefined {
  return accounts.find(account => account.id === storedAccountId) ?? accounts[0];
}

function sortAccounts(accounts: readonly IdbAccount[]): readonly IdbAccount[] {
  return [...accounts].sort((first, second) => {
    const idResult = (first.id ?? Number.MAX_SAFE_INTEGER) - (second.id ?? Number.MAX_SAFE_INTEGER);
    return idResult || first.guid.localeCompare(second.guid);
  });
}

function startupErrorMessage(step: AppStartupStep): string {
  const messages: Record<AppStartupStep, string> = {
    database: 'VERIFI could not open its application data.',
    migrations: 'VERIFI could not update the stored data safely.',
    'application-metadata': 'VERIFI could not initialize application metadata.',
    'reference-data': 'VERIFI could not load required reference data.',
    'account-catalog': 'VERIFI could not load the account list.',
    'account-selection': 'VERIFI could not resolve the initial account.',
    workspace: 'VERIFI could not load the selected account workspace.',
    'electron-metadata': 'VERIFI could not load automatic backup metadata.',
    'automatic-backups': 'VERIFI could not start automatic backup observation.'
  };
  return messages[step];
}
