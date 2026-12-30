import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { CdkDrag, CdkDropList } from '@angular/cdk/drag-drop';
import { By } from '@angular/platform-browser';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, RouterModule } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { vi } from 'vitest';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { FacilityCommandHandler } from '@data/account-workspace/handlers/facility-command-handler.service';
import { SingleFacilitySettingsCommandHandler } from '@data/account-workspace/handlers/single-facility-settings-command-handler.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { BackupExportCoordinator } from '@data/backup/backup-export-coordinator.service';
import { BackupImportCoordinator } from '@data/backup/backup-import-coordinator.service';
import { BackupFile } from '@data/models/backup-file';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { AutomaticBackupsService } from '@platform/electron/automatic-backups.service';
import { ElectronBackupFileGateway } from '@platform/electron/electron-backup-file.gateway';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { AccountSettingsComponent } from './account-settings.component';
import { AccountSettingsModule } from './account-settings.module';
import { AccountSettingsBackupComponent } from './backup/account-settings-backup.component';
import { AccountSettingsDeleteComponent } from './delete/account-settings-delete.component';
import { AccountSettingsFinancialComponent } from './financial/account-settings-financial.component';
import { AccountSettingsGoalsComponent } from './goals/account-settings-goals.component';
import { AccountSettingsPortfolioComponent } from './portfolio/account-settings-portfolio.component';
import { AccountSettingsProfileComponent } from './profile/account-settings-profile.component';
import { AccountSettingsUnitsComponent } from './units/account-settings-units.component';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { V1Routes } from '@app/v1/v1.routes';

describe('Account settings routed components', () => {
  let account: ReturnType<typeof signal<IdbAccount | undefined>>;
  let facilities: ReturnType<typeof signal<IdbFacility[]>>;
  let canWrite: ReturnType<typeof signal<boolean>>;
  let hasPending: ReturnType<typeof signal<boolean>>;
  let commandBoundary: { execute: ReturnType<typeof vi.fn> };
  let accountHandler: { update: ReturnType<typeof vi.fn> };
  let facilityHandler: {
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let lifecycle: {
    refreshAccountCatalog: ReturnType<typeof vi.fn>;
    handleMarkedAccountDeletion: ReturnType<typeof vi.fn>;
  };
  let manualBackups: { available: ReturnType<typeof signal<boolean>>; preparing: ReturnType<typeof signal<boolean>>; reminder: ReturnType<typeof signal>; download: ReturnType<typeof vi.fn> };
  let backupExportCoordinator: {
    exportActiveAccount: ReturnType<typeof vi.fn>;
    buildActiveAccountBackup: ReturnType<typeof vi.fn>;
  };
  let backupGateway: {
    isAvailable: boolean;
    chooseSavePath: ReturnType<typeof vi.fn>;
    write: ReturnType<typeof vi.fn>;
  };
  let automaticBackups: {
    status: BehaviorSubject<string>;
    saving: BehaviorSubject<boolean>;
    addOrUpdateFile: ReturnType<typeof vi.fn>;
    inspectCurrentAccountFile: ReturnType<typeof vi.fn>;
  };
  let navigation: {
    isSingleSiteWorkspace: () => boolean;
    singleFacilityContext: () => IdbFacility | undefined;
    changeFacilityScope: ReturnType<typeof vi.fn>;
    openAccount: ReturnType<typeof vi.fn>;
    showWelcome: ReturnType<typeof vi.fn>;
    facilitySettingsRoute: (facilityGuid: string) => string[];
  };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    account = signal(accountFixture());
    facilities = signal([facilityFixture('facility-a'), facilityFixture('facility-b')]);
    canWrite = signal(true);
    hasPending = signal(false);
    commandBoundary = {
      execute: vi.fn(async (_metadata, operation: () => Promise<unknown>) => ({ value: await operation(), change: {} }))
    };
    accountHandler = {
      update: vi.fn(async updated => updated)
    };
    facilityHandler = {
      update: vi.fn(async updated => updated),
      delete: vi.fn(async () => ({ facilityId: 1 }))
    };
    lifecycle = {
      refreshAccountCatalog: vi.fn(async () => undefined),
      handleMarkedAccountDeletion: vi.fn(async () => [])
    };
    manualBackups = {
      available: signal(true), preparing: signal(false),
      reminder: signal({ tone: 'recommended', label: 'No backup recorded', detail: 'Backup recommended.' }),
      download: vi.fn(async () => undefined)
    };
    backupExportCoordinator = {
      exportActiveAccount: vi.fn(async () => backupFile()),
      buildActiveAccountBackup: vi.fn(() => backupFile())
    };
    backupGateway = {
      isAvailable: false,
      chooseSavePath: vi.fn(async () => '/tmp/account-backup.json'),
      write: vi.fn(async () => undefined)
    };
    automaticBackups = {
      status: new BehaviorSubject('disabled'),
      saving: new BehaviorSubject(false),
      addOrUpdateFile: vi.fn(async () => undefined),
      inspectCurrentAccountFile: vi.fn(async () => undefined)
    };
    navigation = {
      isSingleSiteWorkspace: computed(() => account()?.isSingleFacilityCompany === true && facilities().length === 1),
      singleFacilityContext: computed(() => account()?.isSingleFacilityCompany === true && facilities().length === 1 ? facilities()[0] : undefined),
      changeFacilityScope: vi.fn(),
      openAccount: vi.fn(async () => undefined),
      showWelcome: vi.fn(),
      facilitySettingsRoute: facilityGuid => ['/v1', 'workspace', 'facility', facilityGuid, 'settings', 'profile']
    };

    TestBed.configureTestingModule({
      imports: [
        RouterModule.forRoot([]),
        AccountSettingsModule
      ],
      providers: [
        SettingsFormService,
        {
          provide: AccountWorkspaceStore,
          useValue: {
            account,
            status: () => 'ready',
            facilities,
            canWrite,
            hasPending,
            accountAnalyses: signal([]),
            accountReports: signal([]),
            customEmissions: signal([])
          }
        },
        { provide: WorkspaceCommandBoundary, useValue: commandBoundary },
        { provide: AccountCommandHandler, useValue: accountHandler },
        { provide: FacilityCommandHandler, useValue: facilityHandler },
        { provide: SingleFacilitySettingsCommandHandler, useValue: { update: vi.fn() } },
        { provide: ApplicationLifecycleService, useValue: lifecycle },
        { provide: ManualBackupDownloadService, useValue: manualBackups },
        { provide: BackupExportCoordinator, useValue: backupExportCoordinator },
        { provide: ElectronBackupFileGateway, useValue: backupGateway },
        { provide: AutomaticBackupsService, useValue: automaticBackups },
        { provide: WorkspaceNavigationService, useValue: navigation },
        { provide: BackupImportCoordinator, useValue: { prepareTextBackup: vi.fn(), importNewAccount: vi.fn() } },
        { provide: EGridService, useValue: { subRegionsByZipcode: [{ zip: '37932', subregions: ['SRTV'] }] } }
      ]
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('presents complete backup first and embeds facility-only tools with an explicit owner', () => {
    account.set({ ...account()!, isSingleFacilityCompany: true }); facilities.set([facilities()[0]]);
    const fixture = createDetail(AccountSettingsBackupComponent);
    expect(fixture.nativeElement.textContent).toContain('Complete backup');
    expect(fixture.nativeElement.querySelector('details summary').textContent).toContain('Facility-only tools');
    fixture.componentInstance.openBackupConfirm('json');
    expect(fixture.componentInstance.backupRequest).toEqual({ scope: 'account', accountGuid: 'account-a', format: 'json' });
    expect(fixture.componentInstance.backupName).toBe(facilities()[0].name);
    expect(commandBoundary.execute).not.toHaveBeenCalled();
  });

  it('keeps the parent settings shell focused on layout and routed detail outlet', () => {
    const fixture = TestBed.createComponent(AccountSettingsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Account A');
    expect(fixture.nativeElement.querySelector('h1').textContent.trim()).toBe('Settings');
    const accountCrumb = fixture.nativeElement.querySelector('header .page-identity__crumb button') as HTMLButtonElement;
    expect(accountCrumb.textContent).toContain('Account A'); accountCrumb.click();
    expect(navigation.changeFacilityScope).toHaveBeenCalledWith({ kind: 'all' });
    expect(fixture.nativeElement.querySelectorAll('header .page-identity__crumb')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Company information');

    account.set(undefined);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No account loaded');
  });

  it('defines account settings details as child routes of the settings shell', () => {
    const accountRoute = V1Routes[0].children?.find(route => route.path === 'workspace/account/:accountGuid');
    const settingsRoute = accountRoute?.children?.find(route => route.path === 'settings');
    const childPaths = settingsRoute?.children?.map(route => route.path);

    expect(settingsRoute?.component).toBe(AccountSettingsComponent);
    expect(childPaths).toEqual(['', 'profile', 'units', 'goals', 'financial', 'data-validation', 'staleness', 'backup', 'portfolio', 'delete', '**']);
  });

  it('autosaves profile text locally after a debounce', async () => {
    vi.useFakeTimers();
    const fixture = createDetail(AccountSettingsProfileComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');
    input.value = 'Updated Account';
    input.dispatchEvent(new Event('input'));

    expect(commandBoundary.execute).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);

    expect(accountHandler.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'Updated Account' }), 'account-a');
    expect(fixture.componentInstance.saveState).toBe('saved');
  });

  it('keeps profile text inputs enabled while autosave is saving', async () => {
    vi.useFakeTimers();
    let releaseSave: () => void;
    const saveHasStarted = new Promise<void>(resolveStarted => {
      commandBoundary.execute.mockImplementationOnce(async (_metadata, operation: () => Promise<unknown>) => {
        resolveStarted();
        await new Promise<void>(resolve => {
          releaseSave = resolve;
        });
        return { value: await operation(), change: {} };
      });
    });
    const fixture = createDetail(AccountSettingsProfileComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');
    input.focus();
    input.value = 'Edited While Saving';
    input.dispatchEvent(new Event('input'));

    await vi.advanceTimersByTimeAsync(600);
    await saveHasStarted;
    fixture.detectChanges(false);

    expect(fixture.componentInstance.saveState).toBe('saving');
    expect(input.disabled).toBe(false);
    expect(document.activeElement).toBe(input);

    releaseSave!();
    await vi.advanceTimersByTimeAsync(0);
  });

  it('shows profile validation locally instead of saving a blank account name', async () => {
    vi.useFakeTimers();
    const fixture = createDetail(AccountSettingsProfileComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');
    input.value = ' ';
    input.dispatchEvent(new Event('input'));

    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();

    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Name is required');
  });

  it('keeps local profile form edits visible when persistence fails', async () => {
    const fixture = createDetail(AccountSettingsProfileComponent);
    commandBoundary.execute.mockRejectedValueOnce(new Error('persist failed'));
    fixture.componentInstance.form.controls['name'].setValue('Unsaved Account');

    await fixture.componentInstance.saveProfile();
    fixture.detectChanges(false);

    expect(fixture.componentInstance.form.controls['name'].value).toBe('Unsaved Account');
    expect(fixture.componentInstance.saveState).toBe('error');
    expect(fixture.componentInstance.saveError).toContain('Changes could not be saved');
  });

  it('disables detail forms from canWrite state', () => {
    const fixture = createDetail(AccountSettingsProfileComponent);

    canWrite.set(false);
    fixture.detectChanges(false);

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');
    expect(input.disabled).toBe(true);
  });

  it('shows assess other impacts in goals instead of units', () => {
    const unitsFixture = createDetail(AccountSettingsUnitsComponent);
    const goalsFixture = createDetail(AccountSettingsGoalsComponent);

    expect(unitsFixture.nativeElement.textContent).not.toContain('Assess other impacts of operations');
    expect(goalsFixture.nativeElement.textContent).toContain('Assess other impacts of operations');
    expect(goalsFixture.componentInstance.form.controls['displayEmissions'].value).toBe(false);
  });

  it('updates facilities from the routed financial settings component', async () => {
    const fixture = createDetail(AccountSettingsFinancialComponent);
    fixture.componentInstance.form.patchValue({
      fiscalYear: 'nonCalendarYear',
      fiscalYearMonth: 6,
      fiscalYearCalendarEnd: false
    });

    await fixture.componentInstance.saveFinancial();

    expect(accountHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: false }),
      'account-a'
    );
    expect(facilityHandler.update).toHaveBeenCalledTimes(2);
    expect(commandBoundary.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        publication: expect.objectContaining({ mode: 'patch' })
      }),
      expect.any(Function)
    );
  });

  it('owns backup confirmation and import panel in the routed backup component', async () => {
    const fixture = createDetail(AccountSettingsBackupComponent);

    buttonByText(fixture, 'Download JSON').click();
    fixture.detectChanges(false);

    expect(manualBackups.download).not.toHaveBeenCalled();

    await fixture.componentInstance.confirmBackupDownload();
    fixture.detectChanges(false);

    expect(manualBackups.download).toHaveBeenCalledWith({ scope: 'account', accountGuid: 'account-a', format: 'json' });

    buttonByText(fixture, 'Download ZIP').click();
    fixture.detectChanges(false);
    expect(fixture.componentInstance.backupRequest?.format).toBe('zip');
    await fixture.componentInstance.confirmBackupDownload();
    expect(manualBackups.download).toHaveBeenLastCalledWith({ scope: 'account', accountGuid: 'account-a', format: 'zip' });

    buttonByText(fixture, 'Import backup').click();
    fixture.detectChanges(false);

    expect(fixture.nativeElement.textContent).toContain('Import Account Backup');
  });

  it('keeps automatic backup visible in web and enabled when the desktop gateway is available', () => {
    let fixture = createDetail(AccountSettingsBackupComponent);

    expect(fixture.nativeElement.textContent).toContain('Automatic account backup');
    expect(fixture.nativeElement.textContent).toContain('Available in the desktop application');
    expect(buttonByText(fixture, 'Select backup file').disabled).toBe(true);

    fixture.destroy();
    backupGateway.isAvailable = true;
    fixture = createDetail(AccountSettingsBackupComponent);

    expect(buttonByText(fixture, 'Select backup file').disabled).toBe(false);
  });

  it('closes a created Facility drawer before opening Settings from Portfolio settings', async () => {
    const fixture = createDetail(AccountSettingsPortfolioComponent);
    const parent = fixture.componentInstance;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(async () => {
      expect(parent.isCreateFacilityDrawerOpen).toBe(false);
      return true;
    });
    parent.openCreateFacilityDrawer();
    await parent.openCreatedFacility(facilityFixture('facility-new'));
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/v1', 'workspace', 'facility', 'facility-new', 'settings', 'profile']);
    expect(parent.saveError).toBe('');
  });

  it.each(['cancelled', 'rejected'] as const)('keeps a committed Facility visible when its Settings navigation is %s', async outcome => {
    const fixture = createDetail(AccountSettingsPortfolioComponent);
    const parent = fixture.componentInstance;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    if (outcome === 'cancelled') navigate.mockResolvedValue(false);
    else navigate.mockRejectedValue(new Error('Router failed'));
    parent.openCreateFacilityDrawer();
    await parent.openCreatedFacility(facilityFixture('facility-new'));
    expect(parent.isCreateFacilityDrawerOpen).toBe(false);
    expect(parent.saveError).toContain('Facility added.');
    expect(commandBoundary.execute).not.toHaveBeenCalled();
  });

  it('ignores a Facility creation result after Portfolio settings is destroyed', async () => {
    const fixture = createDetail(AccountSettingsPortfolioComponent);
    const parent = fixture.componentInstance;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    parent.openCreateFacilityDrawer(); fixture.destroy();
    await parent.openCreatedFacility(facilityFixture('facility-new'));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('applies company settings to selected portfolio facilities only', async () => {
    facilities.update(items => items.map(facility => ({ ...facility, size: 1200, floorAreaUnit: 'm2' })));
    const fixture = createDetail(AccountSettingsPortfolioComponent);

    fixture.componentInstance.toggleFacility('facility-b', true);
    await fixture.componentInstance.confirmApplyAccountSettings();
    fixture.detectChanges(false);

    expect(facilityHandler.update).toHaveBeenCalledTimes(1);
    expect(facilityHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({
        guid: 'facility-b', name: 'facility-b', energyUnit: 'MMBtu', size: 1200, floorAreaUnit: 'm2',
        dataStalenessSettings: expect.objectContaining({ useAccountSettings: true }),
        expectedRangeSettings: expect.objectContaining({ useAccountSettings: true }),
        weatherGapSettings: expect.objectContaining({ useAccountSettings: true })
      }),
      'account-a'
    );
    expect(commandBoundary.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKind: 'facility',
        changeKind: 'bulk',
        publication: expect.objectContaining({ mode: 'patch' })
      }),
      expect.any(Function)
    );
    expect(fixture.componentInstance.saveState).toBe('saved');
  });

  it('deletes selected portfolio facilities after confirmation', async () => {
    const fixture = createDetail(AccountSettingsPortfolioComponent);

    fixture.componentInstance.toggleFacility('facility-a', true);
    fixture.componentInstance.toggleFacility('facility-b', true);
    await fixture.componentInstance.confirmDeleteFacilities();
    fixture.detectChanges(false);

    expect(facilityHandler.delete).toHaveBeenCalledTimes(2);
    expect(facilityHandler.delete).toHaveBeenCalledWith(facilities()[0], 'account-a');
    expect(facilityHandler.delete).toHaveBeenCalledWith(facilities()[1], 'account-a');
    expect(fixture.componentInstance.selectedCount).toBe(0);
  });

  it('disables portfolio ordering while writes are unavailable and for a single facility', () => {
    canWrite.set(false);
    const fixture = createDetail(AccountSettingsPortfolioComponent);
    expectOrderingDisabled(fixture, true);
    canWrite.set(true); fixture.detectChanges();
    expectOrderingDisabled(fixture, false);
    canWrite.set(false); fixture.detectChanges();
    expectOrderingDisabled(fixture, true);
    canWrite.set(true);
    facilities.set([facilities()[0]]); fixture.detectChanges();
    expectOrderingDisabled(fixture, true);
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(commandBoundary.execute).not.toHaveBeenCalled();
  });

  it('keeps both ordering controls usable for successive moves during an order save', async () => {
    let finish!: () => void;
    let first = true;
    accountHandler.update.mockImplementation(async updated => {
      if (first) {
        first = false;
        await new Promise<void>(resolve => { finish = resolve; });
      }
      account.set(updated);
      return updated;
    });
    const fixture = createDetail(AccountSettingsPortfolioComponent);
    const component = fixture.componentInstance;
    component.orderControls.controls['facility-b'].setValue(1);
    hasPending.set(true); fixture.detectChanges();
    expect(component.facilityOrderService.saving()).toBe(true);
    expectOrderingDisabled(fixture, false);
    component.orderControls.controls['facility-a'].setValue(1); fixture.detectChanges();
    expect(component.facilities().map(item => item.guid)).toEqual(['facility-a', 'facility-b']);
    expect(accountHandler.update).toHaveBeenCalledTimes(1);
    finish();
    expect(await TestBed.inject(UnsavedChangesService).flushPendingChanges()).toBe(true);
    hasPending.set(false); fixture.detectChanges();
    expect(accountHandler.update).toHaveBeenCalledTimes(2);
    expect(account()?.portfolioFacilityOrder).toEqual(['facility-a', 'facility-b']);
    expectOrderingDisabled(fixture, false);
  });

  it('disables portfolio write actions when workspace writes are unavailable or pending', () => {
    const fixture = createDetail(AccountSettingsPortfolioComponent);

    canWrite.set(false);
    fixture.detectChanges(false);

    expect(buttonByText(fixture, 'Add facility').disabled).toBe(true);
    expect(buttonByText(fixture, 'Apply company settings to selected facilities').disabled).toBe(true);
    expect(buttonByText(fixture, 'Delete selected').disabled).toBe(true);
    expect(buttonByText(fixture, 'Add facility').classList.contains('v1-btn--action')).toBe(true);

    canWrite.set(true);
    hasPending.set(true);
    fixture.detectChanges(false);

    expect(buttonByText(fixture, 'Add facility').disabled).toBe(true);
  });

  it('confirms before deleting an account from the routed delete component', async () => {
    const fixture = createDetail(AccountSettingsDeleteComponent);

    buttonByText(fixture, 'Delete account').click();
    fixture.detectChanges(false);

    expect(accountHandler.update).not.toHaveBeenCalled();

    lifecycle.handleMarkedAccountDeletion.mockImplementationOnce(async () => {
      account.set(undefined);
      return [];
    });
    await fixture.componentInstance.confirmDeleteAccount();
    fixture.detectChanges(false);

    expect(accountHandler.update).toHaveBeenCalledWith(expect.objectContaining({ deleteAccount: true }), 'account-a');
    expect(lifecycle.handleMarkedAccountDeletion).toHaveBeenCalledWith('account-a');
    expect(navigation.showWelcome).toHaveBeenCalled();
  });
});

function createDetail<T>(component: new (...args: any[]) => T): ComponentFixture<T> {
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return fixture;
}

function expectOrderingDisabled(fixture: ComponentFixture<AccountSettingsPortfolioComponent>, disabled: boolean): void {
  const host = fixture.nativeElement as HTMLElement;
  const controls = [...host.querySelectorAll<HTMLSelectElement | HTMLButtonElement>('.v1-portfolio-settings__order select, .v1-portfolio-settings__drag')];
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) expect(control.disabled).toBe(disabled);
  expect(fixture.debugElement.query(By.directive(CdkDropList)).injector.get(CdkDropList).disabled).toBe(disabled);
  for (const drag of fixture.debugElement.queryAll(By.directive(CdkDrag))) expect(drag.injector.get(CdkDrag).disabled).toBe(disabled);
}

function buttonByText<T>(fixture: ComponentFixture<T>, text: string): HTMLButtonElement {
  return Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find(button => button.textContent?.includes(text))!;
}

function accountFixture(): IdbAccount {
  return {
    guid: 'account-a',
    name: 'Account A',
    country: 'US',
    city: 'Knoxville',
    state: 'TN',
    zip: '37932',
    address: '1 Main St',
    naics1: '31',
    naics2: undefined,
    naics3: undefined,
    size: 0,
    notes: '',
    color: undefined,
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    unitsOfMeasure: 'Imperial',
    energyUnit: 'MMBtu',
    electricityUnit: 'kWh',
    volumeLiquidUnit: 'gal',
    volumeGasUnit: 'SCF',
    massUnit: 'lb',
    energyIsSource: true,
    fiscalYear: 'calendarYear',
    fiscalYearMonth: 0,
    fiscalYearCalendarEnd: true,
    archiveOption: 'skip',
    assessmentReportVersion: 'AR6',
    displayEmissions: false,
    sustainabilityQuestions: {
      energyReductionGoal: true,
      energyReductionPercent: 25,
      energyReductionBaselineYear: 2020,
      energyReductionTargetYear: 2030,
      energyIsAbsolute: false,
      greenhouseReductionGoal: false,
      greenhouseReductionPercent: 0,
      greenhouseReductionBaselineYear: 2020,
      greenhouseReductionTargetYear: 2030,
      greenhouseIsAbsolute: true,
      waterReductionGoal: false,
      waterReductionPercent: 0,
      waterReductionBaselineYear: 2020,
      waterReductionTargetYear: 2030,
      waterIsAbsolute: false
    },
    dataStalenessSettings: {
      enabled: true,
      thresholdMonths: 3
    }
  } as IdbAccount;
}

function facilityFixture(guid: string): IdbFacility {
  return {
    guid,
    accountId: 'account-a',
    name: guid,
    fiscalYear: 'calendarYear',
    fiscalYearMonth: 0,
    fiscalYearCalendarEnd: true
  } as IdbFacility;
}

function backupFile(): BackupFile {
  return {
    origin: 'VERIFI',
    backupFileType: 'Account',
    dataVersion: 2,
    dataBackupId: 'backup-id',
    timeStamp: new Date('2026-08-26T12:00:00.000Z'),
    account: accountFixture(),
    facilities: [],
    facility: undefined as unknown as BackupFile['facility'],
    meters: [],
    meterData: [],
    groups: [],
    accountReports: [],
    accountAnalysisItems: [],
    facilityAnalysisItems: [],
    predictorData: [],
    predictorDataV2: [],
    predictors: [],
    customEmissionsItems: [],
    customFuels: [],
    customGWPs: [],
    facilityReports: [],
    facilityEnergyUseGroups: [],
    facilityEnergyUseEquipment: []
  };
}
