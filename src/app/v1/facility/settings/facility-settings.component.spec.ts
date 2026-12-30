import { TemplatePortal } from '@angular/cdk/portal';
import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { DataValidationSettingsCommandHandler } from '@data/account-workspace/handlers/data-validation-settings-command-handler.service';
import { SingleFacilitySettingsCommandHandler } from '@data/account-workspace/handlers/single-facility-settings-command-handler.service';
import { applyAccountSettingsChange, applyFacilitySettingsChange } from '@data/account-workspace/facility-settings.models';
import { WorkspacePatch } from '@data/account-workspace/account-workspace.models';
import { applyDataValidationSettings } from '@shared/settings-forms/data-validation-settings';
import { DebugElement, computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterModule } from '@angular/router';
import { vi } from 'vitest';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { LoadingService } from '@app/core-components/loading/loading.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { FacilityCommandHandler } from '@data/account-workspace/handlers/facility-command-handler.service';
import { FacilityClosureCommandHandler, FacilityClosureTarget } from '@data/account-workspace/handlers/facility-closure-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { BackupExportCoordinator } from '@data/backup/backup-export-coordinator.service';
import { BackupImportCoordinator } from '@data/backup/backup-import-coordinator.service';
import { PreparedBackupFile } from '@data/backup/backup-preparation.service';
import { BackupFile } from '@data/models/backup-file';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { DEFAULT_DATA_STALENESS_MONTHS } from '@domain/calculations/status-check-calculations/statusCheckModels';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { V1Routes } from '@app/v1/v1.routes';
import { FacilitySettingsBackupComponent } from './backup/facility-settings-backup.component';
import { ImportFacilityBackupComponent } from './backup/import-facility-backup.component';
import { FacilitySettingsDeleteComponent } from './delete/facility-settings-delete.component';
import { FacilitySettingsComponent } from './facility-settings.component';
import { FacilitySettingsModule } from './facility-settings.module';
import { FacilitySettingsFinancialComponent } from './financial/facility-settings-financial.component';
import { FacilitySettingsGoalsComponent } from './goals/facility-settings-goals.component';
import { PortfolioTransitionSettingsComponent } from './portfolio-transition/portfolio-transition-settings.component';
import { FacilitySettingsProfileComponent } from './profile/facility-settings-profile.component';
import { FacilitySettingsDataValidationComponent } from './data-validation/facility-settings-data-validation.component';
import { FacilitySettingsUnitsComponent } from './units/facility-settings-units.component';

describe('Facility settings routed components', () => {
  let account: ReturnType<typeof signal<IdbAccount | undefined>>;
  let selectedFacility: ReturnType<typeof signal<IdbFacility | undefined>>;
  let facilities: ReturnType<typeof signal<IdbFacility[]>>;
  let facilityMeterData: ReturnType<typeof signal<{ year: number; month: number }[]>>;
  let canWrite: ReturnType<typeof signal<boolean>>;
  let asOfDate: ReturnType<typeof signal<Date>>;
  let commandBoundary: { execute: ReturnType<typeof vi.fn>; recoverCommittedPublication: ReturnType<typeof vi.fn> };
  let publishedPatches: WorkspacePatch[];
  let singleFacilitySettings: { update: ReturnType<typeof vi.fn> };
  let accountHandler: { update: ReturnType<typeof vi.fn> };
  let closureHandler: { update: ReturnType<typeof vi.fn> };
  let facilityHandler: {
    add: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let lifecycle: {
    refreshAccountCatalog: ReturnType<typeof vi.fn>;
    handleMarkedAccountDeletion: ReturnType<typeof vi.fn>;
  };
  let manualBackups: { available: ReturnType<typeof signal<boolean>>; preparing: ReturnType<typeof signal<boolean>>; reminder: ReturnType<typeof signal>; download: ReturnType<typeof vi.fn> };
  let backupExportCoordinator: { exportFacility: ReturnType<typeof vi.fn> };
  let backupImportCoordinator: {
    prepareTextBackup: ReturnType<typeof vi.fn>;
    importNewFacility: ReturnType<typeof vi.fn>;
    replaceFacility: ReturnType<typeof vi.fn>;
  };
  let navigation: {
    isSingleSiteWorkspace: () => boolean;
    singleFacilityContext: () => IdbFacility | undefined;
    changeFacilityScope: ReturnType<typeof vi.fn>;
    accountRoute: ReturnType<typeof vi.fn>;
    openAccount: ReturnType<typeof vi.fn>;
    setFacility: ReturnType<typeof vi.fn>;
    showWelcome: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    account = signal(accountFixture());
    selectedFacility = signal(facilityFixture('facility-a'));
    facilities = signal([selectedFacility()!, facilityFixture('facility-b')]);
    facilityMeterData = signal<{ year: number; month: number }[]>([]);
    canWrite = signal(true);
    asOfDate = signal(new Date(2026, 1, 28));
    publishedPatches = [];
    commandBoundary = {
      execute: vi.fn(async (metadata, operation: () => Promise<unknown>) => {
        const value = await operation();
        if (metadata.publication?.mode === 'patch') publishedPatches.push(metadata.publication.buildPatch(value));
        return { value, change: {} };
      }),
      recoverCommittedPublication: vi.fn(async () => undefined)
    };
    singleFacilitySettings = { update: vi.fn(async (_account, _facility, change) => ({
      account: applyAccountSettingsChange(account()!, change),
      facility: applyFacilitySettingsChange(selectedFacility()!, change)
    })) };
    accountHandler = {
      update: vi.fn(async updated => updated)
    };
    closureHandler = {
      update: vi.fn(async (_target: FacilityClosureTarget, month: string | undefined) => {
        const saved = { ...selectedFacility()! };
        if (month === undefined) delete saved.closureMonth;
        else saved.closureMonth = month;
        selectedFacility.set(saved);
        return saved;
      })
    };
    facilityHandler = {
      add: vi.fn(async (facility: IdbFacility) => ({ facility: { ...facility, id: 3, guid: 'facility-new' } })),
      update: vi.fn(async updated => updated),
      delete: vi.fn(async () => undefined)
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
      exportFacility: vi.fn(async () => facilityBackupFile())
    };
    backupImportCoordinator = {
      prepareTextBackup: vi.fn(() => facilityBackupFile() as PreparedBackupFile),
      importNewFacility: vi.fn(async () => facilityFixture('imported-facility')),
      replaceFacility: vi.fn(async () => facilityFixture('replacement-facility'))
    };
    navigation = {
      isSingleSiteWorkspace: computed(() => account()?.isSingleFacilityCompany === true && facilities().length === 1),
      singleFacilityContext: computed(() => account()?.isSingleFacilityCompany === true && facilities().length === 1 ? facilities()[0] : undefined),
      changeFacilityScope: vi.fn(),
      accountRoute: vi.fn((accountGuid: string) => ['/v1', 'workspace', 'account', accountGuid, 'home', 'overview']),
      openAccount: vi.fn(async () => undefined),
      setFacility: vi.fn(),
      showWelcome: vi.fn()
    };
    router = {
      navigate: vi.fn(async () => true)
    };

    TestBed.configureTestingModule({
      imports: [
        RouterModule.forRoot([]),
        FacilitySettingsModule
      ],
      providers: [
        SettingsFormService,
        {
          provide: AccountWorkspaceStore,
          useValue: {
            account,
            status: () => 'ready',
            selectedFacility,
            facilities,
            facilityMeterData,
            accountAnalyses: signal([]),
            accountReports: signal([]),
            canWrite,
            hasPending: signal(false),
            customEmissions: signal([])
          }
        },
        { provide: WorkspaceCommandBoundary, useValue: commandBoundary },
        { provide: AccountCommandHandler, useValue: accountHandler },
        { provide: FacilityCommandHandler, useValue: facilityHandler },
        { provide: FacilityClosureCommandHandler, useValue: closureHandler },
        { provide: SingleFacilitySettingsCommandHandler, useValue: singleFacilitySettings },
        { provide: DataValidationSettingsCommandHandler, useValue: { updateSingleFacility: vi.fn(async (a, f, change) => ({ account: applyDataValidationSettings(a, change, true), facility: applyDataValidationSettings(f, change) })) } },
        { provide: ApplicationLifecycleService, useValue: lifecycle },
        { provide: ManualBackupDownloadService, useValue: manualBackups },
        { provide: BackupExportCoordinator, useValue: backupExportCoordinator },
        { provide: BackupImportCoordinator, useValue: backupImportCoordinator },
        { provide: WorkspaceNavigationService, useValue: navigation },
        { provide: WorkspaceStatusService, useValue: { asOfDate } },
        { provide: Router, useValue: router },
        {
          provide: LoadingService,
          useValue: {
            clearLoadingMessages: vi.fn(),
            addLoadingMessage: vi.fn(),
            setCurrentLoadingIndex: vi.fn(),
            setContext: vi.fn(),
            setTitle: vi.fn(),
            setLoadingComplete: vi.fn()
          }
        },
        { provide: EGridService, useValue: { subRegionsByZipcode: [{ zip: '37932', subregions: ['SRTV'] }] } }
      ]
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the parent settings shell focused on layout and routed detail outlet', () => {
    const fixture = TestBed.createComponent(FacilitySettingsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Settings');
    expect(fixture.nativeElement.textContent).toContain('Facility A');
    expect(fixture.nativeElement.querySelector('h1').textContent.trim()).toBe('Settings');
    const accountCrumb = fixture.nativeElement.querySelector('header .page-identity__crumb button') as HTMLButtonElement;
    expect(accountCrumb.textContent).toContain('Account A'); accountCrumb.click();
    expect(navigation.changeFacilityScope).toHaveBeenCalledWith({ kind: 'all' });
    expect([...fixture.nativeElement.querySelectorAll('header .page-identity__crumb')].map((item: HTMLElement) => item.textContent.trim())).toEqual(['Account A', 'Facility A']);
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('Facility information');

    selectedFacility.set(undefined);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No facility selected');
  });

  it('keeps facility settings terminology for valid single-facility accounts', () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = TestBed.createComponent(FacilitySettingsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Settings');
    expect(fixture.nativeElement.textContent).not.toContain('Site setup');
  });

  it('defines facility settings details as child routes of the settings shell', () => {
    const facilityRoute = V1Routes[0].children?.find(route => route.path === 'workspace/facility/:facilityGuid');
    const settingsRoute = facilityRoute?.children?.find(route => route.path === 'settings');
    const childPaths = settingsRoute?.children?.map(route => route.path);

    expect(settingsRoute?.component).toBe(FacilitySettingsComponent);
    expect(childPaths).toEqual(['', 'profile', 'units', 'goals', 'financial', 'data-validation', 'staleness', 'backup', 'portfolio', 'delete', '**']);
  });

  it('autosaves facility profile text after a debounce without stealing focus', async () => {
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
    const fixture = createDetail(FacilitySettingsProfileComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');

    input.focus();
    input.value = 'Updated Facility';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(600);
    await saveHasStarted;
    fixture.detectChanges(false);

    expect(fixture.componentInstance.saveState).toBe('saving');
    expect(input.disabled).toBe(false);
    expect(document.activeElement).toBe(input);

    releaseSave!();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges(false);

    expect(facilityHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({ guid: 'facility-a', name: 'Updated Facility' }),
      'account-a'
    );
  });

  it.each([1234.567891234567, '1234.567891234567'])(
    'preserves legacy square feet (%j) across unit changes, saves metric entry and reloads the preference', async storedArea => {
    const squareFeet = Number(storedArea);
    selectedFacility.set({ ...selectedFacility()!, size: storedArea as number, unitsOfMeasure: 'Metric' });
    facilityHandler.update.mockImplementation(async updated => {
      selectedFacility.set(updated);
      return updated;
    });
    const fixture = createDetail(FacilitySettingsProfileComponent);
    const size: HTMLInputElement = fixture.nativeElement.querySelector('[formControlName="size"]');
    const unit: HTMLSelectElement = fixture.nativeElement.querySelector('[formControlName="floorAreaUnit"]');
    expect(unit.value).toBe('ft2');
    expect(size.valueAsNumber).toBe(squareFeet);
    expect(facilityHandler.update).not.toHaveBeenCalled();

    for (const [index, value] of ['m2', 'ft2', 'm2'].entries()) {
      unit.value = value;
      unit.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(fixture.componentInstance.saveState).toBe('saved'));
      expect(facilityHandler.update).toHaveBeenNthCalledWith(index + 1,
        expect.objectContaining({ size: squareFeet, floorAreaUnit: value }), 'account-a');
      expect(size.valueAsNumber).toBeCloseTo(value === 'ft2' ? squareFeet : squareFeet / 10.7639, 8);
    }

    const area = fixture.componentInstance.form.controls.size;
    for (const invalid of [-1, Infinity, Number.MAX_VALUE]) {
      area.setValue(invalid);
      await fixture.componentInstance.saveProfile();
      expect(area.invalid).toBe(true);
    }
    expect(facilityHandler.update).toHaveBeenCalledTimes(3);
    for (const [amount, stored] of [[0, 0], [null, undefined], [100.5, 100.5 * 10.7639]] as const) {
      area.setValue(amount);
      await fixture.componentInstance.saveProfile();
      expect(facilityHandler.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ size: stored, floorAreaUnit: 'm2' }), 'account-a');
    }

    const saved = facilityHandler.update.mock.lastCall![0] as IdbFacility;
    fixture.destroy();
    selectedFacility.set({ ...saved, unitsOfMeasure: 'Imperial' });
    const reopened = createDetail(FacilitySettingsProfileComponent);
    expect(reopened.componentInstance.form.controls.floorAreaUnit.value).toBe('m2');
    expect(reopened.componentInstance.form.controls.size.value).toBe(100.5);
    expect(facilityHandler.update).toHaveBeenCalledTimes(6);
  });

  it('can save an unrelated profile edit when an older record has an unusable floor area', async () => {
    const legacyArea = 'not recorded' as unknown as number;
    selectedFacility.set({ ...selectedFacility()!, size: legacyArea });
    const fixture = createDetail(FacilitySettingsProfileComponent);
    const form = fixture.componentInstance.form;

    expect(form.controls.size.value).toBeNull();
    expect(facilityHandler.update).not.toHaveBeenCalled();
    form.controls.name.setValue('Updated Facility');
    await fixture.componentInstance.saveProfile();
    expect(facilityHandler.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'Updated Facility', size: legacyArea }), 'account-a');

    form.controls.size.setValue(1200);
    form.controls.size.markAsDirty();
    await fixture.componentInstance.saveProfile();
    expect(facilityHandler.update).toHaveBeenLastCalledWith(expect.objectContaining({ size: 1200 }), 'account-a');
  });

  it('preserves the saved area when the browser reports a malformed number as empty', async () => {
    selectedFacility.set({ ...selectedFacility()!, size: 1200 });
    const fixture = createDetail(FacilitySettingsProfileComponent);
    const size: HTMLInputElement = fixture.nativeElement.querySelector('[formControlName="size"]');
    const unit: HTMLSelectElement = fixture.nativeElement.querySelector('[formControlName="floorAreaUnit"]');
    const validity = vi.spyOn(size, 'validity', 'get').mockReturnValue({ ...size.validity, badInput: true });

    size.value = '';
    size.dispatchEvent(new Event('input'));
    await fixture.componentInstance.saveProfile();
    unit.value = 'm2';
    unit.dispatchEvent(new Event('change'));

    expect(fixture.componentInstance.form.controls.size.value).toBeNull();
    expect(fixture.componentInstance.form.controls.size.hasError('badInput')).toBe(true);
    expect(unit.value).toBe('ft2');
    expect(facilityHandler.update).not.toHaveBeenCalled();

    validity.mockRestore();
    size.dispatchEvent(new Event('input'));
    await fixture.componentInstance.saveProfile();
    expect(facilityHandler.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ size: undefined }), 'account-a');
  });

  it.each([
    { action: 'Use company units', component: FacilitySettingsUnitsComponent, changes: { energyUnit: 'MMBtu' } },
    { action: 'Use company goals', component: FacilitySettingsGoalsComponent,
      changes: { sustainabilityQuestions: expect.objectContaining({ energyReductionPercent: 25 }) } },
    { action: 'Use company reporting settings', component: FacilitySettingsFinancialComponent,
      changes: { fiscalYear: 'calendarYear' } }
  ])('copies only the confirmed settings for "$action"', async ({ action, component, changes }) => {
    const facility = {
      ...selectedFacility()!, energyUnit: 'GJ', fiscalYear: 'nonCalendarYear' as const, size: 1500, floorAreaUnit: 'm2' as const,
      sustainabilityQuestions: { ...selectedFacility()!.sustainabilityQuestions, energyReductionPercent: 17 }
    };
    selectedFacility.set(facility);
    const fixture = createDetail<FacilitySettingsUnitsComponent | FacilitySettingsGoalsComponent | FacilitySettingsFinancialComponent>(component);
    const trigger = buttonByText(fixture, action);
    trigger.focus();
    trigger.click();

    const modal = TestBed.inject(ModalPortalService);
    const portal = modal.activePortal() as TemplatePortal;
    expect(portal).toBeInstanceOf(TemplatePortal);
    const view = portal.viewContainerRef.createEmbeddedView(portal.templateRef);
    view.detectChanges();
    const dialog = view.rootNodes.find(node => node.nodeName === 'APP-CONFIRMATION-DIALOG') as HTMLElement;
    expect(dialog.querySelector('h2')!.textContent).toBe(`${action}?`);
    expect(dialog.textContent).toContain('one-time update');
    const cancel = [...dialog.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Cancel')!;
    cancel.click();
    expect(modal.activePortal()).toBeNull();
    expect(facilityHandler.update).not.toHaveBeenCalled();
    view.destroy();

    trigger.click();
    await fixture.componentInstance.confirmAccountSettingsUpdate();
    expect(facilityHandler.update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        energyUnit: facility.energyUnit, fiscalYear: facility.fiscalYear, size: facility.size, floorAreaUnit: facility.floorAreaUnit,
        sustainabilityQuestions: expect.objectContaining({ energyReductionPercent: 17 }),
        ...changes
      }),
      'account-a'
    );
  });

  it('shows validation without saving a blank facility name', async () => {
    vi.useFakeTimers();
    const fixture = createDetail(FacilitySettingsProfileComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');

    input.value = ' ';
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(600);
    fixture.detectChanges();

    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Name is required');
  });

  it('disables facility detail forms from canWrite state', () => {
    const fixture = createDetail(FacilitySettingsProfileComponent);

    canWrite.set(false);
    fixture.detectChanges(false);

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="name"]');
    expect(input.disabled).toBe(true);
  });

  it('mirrors matching profile fields to the account for single-facility accounts', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(FacilitySettingsProfileComponent);
    fixture.componentInstance.form.patchValue({
      name: 'Updated Site',
      city: 'Oak Ridge',
      state: 'TN',
      zip: '37830',
      address: '2 Main St',
      size: 45000,
      classification: 'Manufacturing'
    });

    await fixture.componentInstance.saveProfile();

    expect(commandBoundary.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKind: 'account',
        publication: expect.objectContaining({ mode: 'patch' })
      }),
      expect.any(Function)
    );
    expect(singleFacilitySettings.update).toHaveBeenCalledExactlyOnceWith(
      { id: account()!.id, guid: 'account-a' },
      { id: selectedFacility()!.id, guid: 'facility-a', accountId: 'account-a' },
      { group: 'profile', values: expect.objectContaining({
        name: 'Updated Site', city: 'Oak Ridge', state: 'TN', zip: '37830', address: '2 Main St', size: 45000, classification: 'Manufacturing'
      }) },
      'account-a'
    );
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
    expect(commandBoundary.execute).toHaveBeenCalledTimes(1);
    expect(publishedPatches).toEqual([{
      account: expect.objectContaining({ name: 'Updated Site', size: 0 }),
      collections: [{ collection: 'facilities', upsert: [expect.objectContaining({ name: 'Updated Site', size: 45000, classification: 'Manufacturing' })] }]
    }]);
    expect(lifecycle.refreshAccountCatalog).toHaveBeenCalledTimes(1);
  });

  it('copies account units only after confirmation', async () => {
    selectedFacility.set({
      ...facilityFixture('facility-a'),
      unitsOfMeasure: 'Metric',
      energyUnit: 'GJ',
      eGridSubregion: 'US Average'
    });
    const fixture = createDetail(FacilitySettingsUnitsComponent);

    fixture.componentInstance.openAccountUpdateConfirm();
    fixture.detectChanges(false);

    expect(fixture.componentInstance.showAccountUpdateConfirm).toBe(true);
    expect(facilityHandler.update).not.toHaveBeenCalled();

    await fixture.componentInstance.confirmAccountSettingsUpdate();

    expect(facilityHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({
        energyUnit: 'MMBtu',
        volumeLiquidUnit: 'gal',
        volumeGasUnit: 'SCF',
        massUnit: 'lb',
        electricityUnit: 'kWh',
        eGridSubregion: 'SRTV'
      }),
      'account-a'
    );
  });

  it('mirrors matching unit fields to the account for single-facility accounts', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(FacilitySettingsUnitsComponent);
    fixture.componentInstance.form.patchValue({
      unitsOfMeasure: 'Metric',
      energyUnit: 'GJ',
      electricityUnit: 'kWh',
      volumeLiquidUnit: 'L',
      volumeGasUnit: 'm3',
      massUnit: 'kg',
      energyIsSource: false
    });

    await fixture.componentInstance.saveUnits();

    expect(singleFacilitySettings.update).toHaveBeenCalledExactlyOnceWith(
      { id: account()!.id, guid: 'account-a' },
      { id: selectedFacility()!.id, guid: 'facility-a', accountId: 'account-a' },
      { group: 'units', values: expect.objectContaining({
        unitsOfMeasure: 'Custom',
        energyUnit: 'GJ',
        volumeLiquidUnit: 'L',
        volumeGasUnit: 'm3',
        massUnit: 'kg',
        energyIsSource: false
      }) },
      'account-a'
    );
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
  });

  it('keeps greenhouse goals account-owned but shows facility goals when account emissions are enabled', () => {
    account.set({ ...accountFixture(), displayEmissions: true });
    const fixture = createDetail(FacilitySettingsGoalsComponent);

    expect(fixture.componentInstance.form.controls['displayEmissions']).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('Greenhouse gas reduction goal');
  });

  it('copies account goals only after confirmation and preserves failed local edits', async () => {
    selectedFacility.set({
      ...facilityFixture('facility-a'),
      sustainabilityQuestions: {
        ...accountFixture().sustainabilityQuestions,
        energyReductionPercent: 10
      }
    });
    const fixture = createDetail(FacilitySettingsGoalsComponent);

    fixture.componentInstance.openAccountUpdateConfirm();
    expect(facilityHandler.update).not.toHaveBeenCalled();

    await fixture.componentInstance.confirmAccountSettingsUpdate();

    expect(facilityHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({
        sustainabilityQuestions: expect.objectContaining({ energyReductionPercent: 25 })
      }),
      'account-a'
    );

    commandBoundary.execute.mockRejectedValueOnce(new Error('persist failed'));
    fixture.componentInstance.form.controls['energyReductionPercent'].setValue(40);

    await fixture.componentInstance.saveGoals();

    expect(fixture.componentInstance.form.controls['energyReductionPercent'].value).toBe(40);
    expect(fixture.componentInstance.saveState).toBe('error');
  });

  it('saves an explicit water goal toggle without a separate Settings action', async () => {
    const record = selectedFacility()!;
    selectedFacility.set({ ...record, sustainabilityQuestions: { ...record.sustainabilityQuestions, waterReductionGoal: true } });
    const fixture = createDetail(FacilitySettingsGoalsComponent);
    const toggle = fixture.nativeElement.querySelector('input[formControlName="waterReductionGoal"]') as HTMLInputElement;

    toggle.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(toggle.checked).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('Keep water goal off');
    expect(facilityHandler.update).toHaveBeenCalledWith(expect.objectContaining({
      guid: record.guid,
      sustainabilityQuestions: expect.objectContaining({
        energyReductionGoal: record.sustainabilityQuestions.energyReductionGoal,
        waterReductionGoal: false, waterGoalOffConfirmed: true
      })
    }), 'account-a');
  });

  it('mirrors matching goal fields to the account for single-facility accounts', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(FacilitySettingsGoalsComponent);
    fixture.componentInstance.form.controls['energyReductionPercent'].setValue(40);

    await fixture.componentInstance.saveGoals();

    expect(singleFacilitySettings.update).toHaveBeenCalledExactlyOnceWith(
      { id: account()!.id, guid: 'account-a' },
      { id: selectedFacility()!.id, guid: 'facility-a', accountId: 'account-a' },
      { group: 'goals', values: { sustainabilityQuestions: expect.objectContaining({ energyReductionPercent: 40 }), isNewFacility: false } },
      'account-a'
    );
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
  });

  it('mirrors matching financial fields to the account for single-facility accounts', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    fixture.componentInstance.form.patchValue({
      fiscalYear: 'nonCalendarYear',
      fiscalYearMonth: 6,
      fiscalYearCalendarEnd: false
    });

    await fixture.componentInstance.saveFinancial();

    expect(commandBoundary.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKind: 'account',
        publication: expect.objectContaining({ mode: 'patch' })
      }),
      expect.any(Function)
    );
    expect(singleFacilitySettings.update).toHaveBeenCalledExactlyOnceWith(
      { id: account()!.id, guid: 'account-a' },
      { id: selectedFacility()!.id, guid: 'facility-a', accountId: 'account-a' },
      { group: 'financial', values: { fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6, fiscalYearCalendarEnd: false } },
      'account-a'
    );
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
    expect(lifecycle.refreshAccountCatalog).toHaveBeenCalled();
  });

  it('validates, saves, corrects and clears a facility closing month without changing company reporting settings', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    const component = fixture.componentInstance;
    const modal = TestBed.inject(ModalPortalService);
    const month = component.closureForm.controls.month;

    buttonByText(fixture, 'Close this facility').click();
    fixture.detectChanges();
    expect(modal.activePortal()).toBeNull();
    expect(buttonByText(fixture, 'Save closing month').disabled).toBe(true);
    await component.saveClosure();
    expect(closureHandler.update).not.toHaveBeenCalled();
    month.setValue('2025-13');
    await component.saveClosure();
    expect(closureHandler.update).not.toHaveBeenCalled();

    month.setValue('2025-06');
    await component.saveClosure();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('June 2025');
    expect(fixture.nativeElement.textContent).toContain('Closing month saved.');
    expect(modal.activePortal()).toBeNull();
    expect(closureHandler.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ guid: 'facility-a' }), '2025-06', 'account-a');
    expect(publishedPatches[0]).toEqual({ collections: [{ collection: 'facilities', upsert: [expect.objectContaining({ closureMonth: '2025-06' })] }] });

    buttonByText(fixture, 'Change closing month').click();
    expect(month.value).toBe('2025-06');
    month.setValue('2025-07');
    closureHandler.update.mockRejectedValueOnce(new Error('Transaction aborted'));
    await component.saveClosure();
    fixture.detectChanges();
    expect(component.closureSaveError()).toContain('could not be saved');
    expect(month.value).toBe('2025-07');
    expect(fixture.nativeElement.querySelector('.facility-closure [role="alert"]').textContent).toContain('could not be saved');
    expect(modal.activePortal()).toBeNull();
    await component.saveClosure();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('July 2025');

    buttonByText(fixture, 'Clear closing month').click();
    fixture.detectChanges();
    buttonByText(fixture, 'Cancel').click();
    fixture.detectChanges();
    expect(selectedFacility()!.closureMonth).toBe('2025-07');
    buttonByText(fixture, 'Clear closing month').click();
    await component.saveClosure();
    fixture.detectChanges();
    expect(buttonByText(fixture, 'Close this facility')).toBeTruthy();
    expect(selectedFacility()).not.toHaveProperty('closureMonth');
    expect(singleFacilitySettings.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
    expect(lifecycle.refreshAccountCatalog).not.toHaveBeenCalled();
  });

  it('shows the latest utility bill month separately from the closing month', () => {
    selectedFacility.set({ ...selectedFacility()!, closureMonth: '2026-02' });
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    const closure = fixture.nativeElement.querySelector('.facility-closure') as HTMLElement;
    expect(closure.textContent).toContain('No utility readings yet');

    facilityMeterData.set([{ year: 2026, month: 3 }, { year: 2026, month: 2 }, { year: 2026, month: 13 }]);
    fixture.detectChanges();

    expect(closure.querySelector('dl')?.textContent).toMatch(/Last reporting month\s*February 2026.*Latest data entered\s*March 2026/s);
  });

  it('updates a scheduled closure when the workspace date reaches its closing month', () => {
    selectedFacility.set({ ...selectedFacility()!, closureMonth: '2026-03' });
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    const status = fixture.nativeElement.querySelector('.facility-closure .v1-chip') as HTMLElement;
    expect(status.textContent?.trim()).toBe('Closure scheduled');

    asOfDate.set(new Date(2026, 2, 1));
    fixture.detectChanges();

    expect(status.textContent?.trim()).toBe('Closed');
  });

  it.each([false, true])('recovers a closing month refresh without repeating the write (already committed: %s)', async committed => {
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    const component = fixture.componentInstance;
    buttonByText(fixture, 'Close this facility').click();
    component.closureForm.controls.month.setValue('2025-06');
    closureHandler.update.mockRejectedValueOnce(new WorkspaceWriteError(
      committed ? 'persistence-failed' : 'stale-workspace', 'Injected failure', undefined, committed
    ));
    commandBoundary.recoverCommittedPublication.mockImplementationOnce(async () => {
      selectedFacility.set({ ...selectedFacility()!, closureMonth: committed ? '2025-06' : '2025-07' });
    });

    await component.saveClosure();
    expect(component.closureRefreshReason()).toBe(committed ? 'committed' : 'stale');
    await component.saveClosure();
    fixture.detectChanges();

    expect(commandBoundary.recoverCommittedPublication).toHaveBeenCalledExactlyOnceWith('account-a', !committed);
    expect(closureHandler.update).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(ModalPortalService).activePortal()).toBeNull();
    expect(fixture.nativeElement.textContent).toContain(committed ? 'June 2025' : 'July 2025');
  });

  it('returns focus to Clear closing month after refreshing a conflicting clear', async () => {
    selectedFacility.set({ ...selectedFacility()!, closureMonth: '2026-02' });
    const fixture = createDetail(FacilitySettingsFinancialComponent);
    buttonByText(fixture, 'Clear closing month').click();
    closureHandler.update.mockRejectedValueOnce(new WorkspaceWriteError('stale-workspace', 'Conflicting change'));
    commandBoundary.recoverCommittedPublication.mockImplementationOnce(async () => {
      selectedFacility.set({ ...selectedFacility()!, closureMonth: '2026-03' });
    });

    await fixture.componentInstance.saveClosure();
    await fixture.componentInstance.saveClosure();
    fixture.detectChanges();

    expect(document.activeElement).toBe(buttonByText(fixture, 'Clear closing month'));
    expect(fixture.nativeElement.textContent).toContain('March 2026');
    expect(closureHandler.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    { group: 'profile', field: 'name', value: 'Unsaved site', create: () => {
      const fixture = createDetail(FacilitySettingsProfileComponent);
      return { fixture, save: () => fixture.componentInstance.saveProfile() };
    } },
    { group: 'units', field: 'energyUnit', value: 'GJ', create: () => {
      const fixture = createDetail(FacilitySettingsUnitsComponent);
      return { fixture, save: () => fixture.componentInstance.saveUnits() };
    } },
    { group: 'goals', field: 'energyReductionPercent', value: 40, create: () => {
      const fixture = createDetail(FacilitySettingsGoalsComponent);
      return { fixture, save: () => fixture.componentInstance.saveGoals() };
    } },
    { group: 'financial', field: 'fiscalYearMonth', value: 6, create: () => {
      const fixture = createDetail(FacilitySettingsFinancialComponent);
      return { fixture, save: () => fixture.componentInstance.saveFinancial() };
    } }
  ])('retains a failed mirrored $group draft through hydration and publishes only its successful retry', async editor => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const { fixture, save } = editor.create();
    const form = fixture.componentInstance.form;
    form.controls[editor.field].setValue(editor.value);
    singleFacilitySettings.update.mockRejectedValueOnce(new Error('Transaction aborted'));

    await save();
    selectedFacility.set(structuredClone(selectedFacility()));
    fixture.detectChanges(false);

    expect(fixture.componentInstance.form).toBe(form);
    expect(form.controls[editor.field].value).toBe(editor.value);
    expect(fixture.componentInstance.saveState).toBe('error');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    expect(publishedPatches).toEqual([]);
    expect(lifecycle.refreshAccountCatalog).not.toHaveBeenCalled();

    await save();

    expect(singleFacilitySettings.update).toHaveBeenCalledTimes(2);
    expect(publishedPatches).toHaveLength(1);
    expect(publishedPatches[0].account).toBeDefined();
    expect(publishedPatches[0].collections).toEqual([{ collection: 'facilities', upsert: [expect.objectContaining({ guid: 'facility-a' })] }]);
    expect(lifecycle.refreshAccountCatalog).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
  });

  it('honors facility staleness inheritance and copies current account values', async () => {
    account.set({ ...accountFixture(), dataStalenessSettings: { enabled: false, thresholdMonths: 12 } });
    selectedFacility.set({ ...facilityFixture('facility-a'), dataStalenessSettings: { enabled: true, thresholdMonths: 3, useAccountSettings: false } });
    const fixture = createDetail(FacilitySettingsDataValidationComponent);
    fixture.componentInstance.editor.stalenessForm.controls.useAccountSettings.setValue(true);
    await fixture.componentInstance.editor.save('staleness');
    expect(facilityHandler.update).toHaveBeenCalledWith(expect.objectContaining({
      dataStalenessSettings: { enabled: false, thresholdMonths: 12, useAccountSettings: true }
    }), 'account-a');
    expect(fixture.componentInstance.editor.stalenessForm.controls.enabled.disabled).toBe(true);
  });

  it('mirrors staleness through the atomic single-facility command', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    const fixture = createDetail(FacilitySettingsDataValidationComponent);
    fixture.componentInstance.editor.stalenessForm.patchValue({ useAccountSettings: false, enabled: false, thresholdMonths: 12 });
    await fixture.componentInstance.editor.save('staleness');
    expect(TestBed.inject(DataValidationSettingsCommandHandler).updateSingleFacility).toHaveBeenCalledWith(
      account(), selectedFacility(), { group: 'staleness', settings: { enabled: false, thresholdMonths: 12, useAccountSettings: false } }, 'account-a'
    );
    expect(accountHandler.update).not.toHaveBeenCalled();
    expect(facilityHandler.update).not.toHaveBeenCalled();
  });

  it('confirms before exporting a facility backup and opens the v1 import panel', async () => {
    const fixture = createDetail(FacilitySettingsBackupComponent);

    buttonByText(fixture, 'Download facility JSON').click();
    fixture.detectChanges(false);

    expect(manualBackups.download).not.toHaveBeenCalled();

    await fixture.componentInstance.confirmBackupDownload();

    expect(manualBackups.download).toHaveBeenCalledWith({ scope: 'facility', accountGuid: 'account-a', facilityGuid: 'facility-a', format: 'json' });

    buttonByText(fixture, 'Import backup').click();
    const panel = mountImportPanel(fixture);

    expect(panel.nativeElement.querySelector('[role="dialog"] h2').textContent).toBe('Import Facility Backup');
  });

  it('hides ownership breadcrumbs and copy controls without reconciling different stored settings', () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    selectedFacility.set({ ...selectedFacility()!, energyUnit: 'GJ', fiscalYear: 'nonCalendarYear', sustainabilityQuestions: { ...selectedFacility()!.sustainabilityQuestions, energyReductionPercent: 17 } });
    facilities.set([selectedFacility()!]);
    const savedAccount = structuredClone(account()), savedFacility = structuredClone(selectedFacility());
    const shell = createDetail(FacilitySettingsComponent);
    expect(shell.nativeElement.querySelector('.page-identity__crumb')).toBeNull();
    const profile = createDetail(FacilitySettingsProfileComponent);
    const units = createDetail(FacilitySettingsUnitsComponent);
    const goals = createDetail(FacilitySettingsGoalsComponent);
    const financial = createDetail(FacilitySettingsFinancialComponent);
    for (const fixture of [profile, units, goals, financial]) expect(fixture.nativeElement.textContent).not.toContain('Use company');
    expect(units.componentInstance.form.controls['energyUnit'].value).toBe('GJ');
    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(singleFacilitySettings.update).not.toHaveBeenCalled();
    expect(account()).toEqual(savedAccount); expect(selectedFacility()).toEqual(savedFacility);
  });

  it('passes explicit facility context to secondary backup and restore tools despite remembered selection', async () => {
    const sole = { ...facilityFixture('sole'), name: 'Sole facility' };
    const fixture = TestBed.createComponent(FacilitySettingsBackupComponent);
    fixture.componentRef.setInput('facilityContext', sole); fixture.componentRef.setInput('embedded', true); fixture.detectChanges();
    fixture.componentInstance.openBackupConfirm();
    expect(fixture.componentInstance.backupRequest).toEqual({ scope: 'facility', accountGuid: 'account-a', facilityGuid: 'sole', format: 'json' });
    fixture.componentInstance.cancelBackupConfirm(); fixture.componentInstance.openImportPanel();
    const restore = mountImportPanel(fixture).componentInstance as ImportFacilityBackupComponent;
    await restore.setImportFile(fileList(JSON.stringify(facilityBackupFile())));
    await restore.importBackupFile();
    expect(backupImportCoordinator.replaceFacility).toHaveBeenCalledWith(expect.anything(), account(), sole);
  });

  it('requires a facility name before converting a single-facility account', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(PortfolioTransitionSettingsComponent);

    buttonByText(fixture, 'Add facility and convert').click();
    fixture.detectChanges(false);

    expect(fixture.nativeElement.textContent).toContain('Name is required');
    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(facilityHandler.add).not.toHaveBeenCalled();
    expect(accountHandler.update).not.toHaveBeenCalled();
  });

  it('adds a facility and clears single-facility mode through one reload command', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    const fixture = createDetail(PortfolioTransitionSettingsComponent);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[formControlName="facilityName"]');
    input.value = '  Second Site  ';
    input.dispatchEvent(new Event('input'));

    buttonByText(fixture, 'Add facility and convert').click();
    fixture.detectChanges(false);

    expect(fixture.componentInstance.showConfirm).toBe(true);
    await fixture.componentInstance.confirmConversion();
    fixture.detectChanges(false);

    expect(commandBoundary.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKind: 'account',
        changeKind: 'update',
        entityGuid: 'account-a',
        publication: { mode: 'reload' }
      }),
      expect.any(Function)
    );
    expect(facilityHandler.add).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Second Site', accountId: 'account-a' }),
      'account-a',
      [],
      []
    );
    expect(accountHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({ guid: 'account-a', isSingleFacilityCompany: false }),
      'account-a'
    );
    expect(lifecycle.refreshAccountCatalog).toHaveBeenCalled();
    expect(fixture.componentInstance.completedFacility).toEqual(expect.objectContaining({ guid: 'facility-new' }));
  });

  it('keeps the new facility name visible when conversion fails', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!]);
    commandBoundary.execute.mockRejectedValueOnce(new Error('persist failed'));
    const fixture = createDetail(PortfolioTransitionSettingsComponent);
    fixture.componentInstance.form.controls.facilityName.setValue('Unsaved Site');

    await fixture.componentInstance.confirmConversion();
    fixture.detectChanges(false);

    expect(fixture.componentInstance.form.controls.facilityName.value).toBe('Unsaved Site');
    expect(fixture.componentInstance.saveState).toBe('error');
    expect(fixture.nativeElement.textContent).toContain('Changes could not be saved');
  });

  it('repairs single-facility accounts that already have multiple facilities without adding another facility', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    facilities.set([selectedFacility()!, facilityFixture('facility-b')]);
    const fixture = createDetail(PortfolioTransitionSettingsComponent);

    expect(fixture.nativeElement.textContent).toContain('Finish portfolio conversion');
    await fixture.componentInstance.confirmConversion();

    expect(facilityHandler.add).not.toHaveBeenCalled();
    expect(accountHandler.update).toHaveBeenCalledWith(
      expect.objectContaining({ guid: 'account-a', isSingleFacilityCompany: false }),
      'account-a'
    );
  });

  it('imports facility backups as replace or new from the v1 import panel', async () => {
    const fixture = TestBed.createComponent(ImportFacilityBackupComponent);
    fixture.detectChanges();

    fixture.componentInstance.isImporting.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Importing backup and updating the workspace');
    fixture.componentInstance.isImporting.set(false);

    await fixture.componentInstance.setImportFile(fileList(JSON.stringify(facilityBackupFile())));
    await fixture.componentInstance.importBackupFile();

    expect(backupImportCoordinator.replaceFacility).toHaveBeenCalledWith(
      expect.objectContaining({ backupFileType: 'Facility' }),
      account()!,
      selectedFacility()!
    );

    fixture.detectChanges();
    fixture.nativeElement.querySelector('input[type="radio"][value="new"]').click();
    await fixture.componentInstance.importBackupFile();

    expect(backupImportCoordinator.importNewFacility).toHaveBeenCalledWith(
      expect.objectContaining({ backupFileType: 'Facility' }),
      'account-a'
    );
  });

  it('rejects account backups in the facility import panel', async () => {
    const fixture = TestBed.createComponent(ImportFacilityBackupComponent);
    fixture.detectChanges();
    backupImportCoordinator.prepareTextBackup.mockReturnValueOnce({ ...facilityBackupFile(), backupFileType: 'Account' });

    await fixture.componentInstance.setImportFile(fileList('{}'));
    fixture.detectChanges(false);

    expect(fixture.componentInstance.backupFileError()).toContain('account backup');
    expect(backupImportCoordinator.replaceFacility).not.toHaveBeenCalled();
  });

  it('confirms before deleting a portfolio facility and navigates to a remaining facility', async () => {
    const fixture = createDetail(FacilitySettingsDeleteComponent);

    buttonByText(fixture, 'Delete facility').click();
    fixture.detectChanges(false);

    expect(facilityHandler.delete).not.toHaveBeenCalled();

    await fixture.componentInstance.confirmDelete();

    expect(facilityHandler.delete).toHaveBeenCalledWith(
      selectedFacility()!,
      'account-a',
      expect.any(Function)
    );
    expect(navigation.setFacility).toHaveBeenCalledWith('facility-b');
  });

  it('uses account deletion behavior for single-facility accounts', async () => {
    account.set({ ...accountFixture(), isSingleFacilityCompany: true });
    lifecycle.handleMarkedAccountDeletion.mockImplementationOnce(async () => {
      account.set(undefined);
      return [];
    });
    const fixture = createDetail(FacilitySettingsDeleteComponent);

    await fixture.componentInstance.confirmDelete();

    expect(accountHandler.update).toHaveBeenCalledWith(expect.objectContaining({ deleteAccount: true }), 'account-a');
    expect(facilityHandler.delete).not.toHaveBeenCalled();
    expect(navigation.showWelcome).toHaveBeenCalled();
  });
});

function mountImportPanel(fixture: ComponentFixture<FacilitySettingsBackupComponent>): DebugElement {
  const modal = TestBed.inject(ModalPortalService);
  const portal = modal.activePortal();
  expect(portal).toBeInstanceOf(TemplatePortal);
  expect(modal.workspaceBlocked()).toBe(true);
  const template = portal as TemplatePortal;
  template.viewContainerRef.createEmbeddedView(template.templateRef);
  fixture.detectChanges(false);
  return fixture.debugElement.query(By.directive(ImportFacilityBackupComponent));
}

function createDetail<T>(component: new (...args: any[]) => T): ComponentFixture<T> {
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return fixture;
}

function buttonByText<T>(fixture: ComponentFixture<T>, text: string): HTMLButtonElement {
  return Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'))
    .find(button => button.textContent?.includes(text))!;
}

function fileList(text: string): FileList {
  const file = { name: 'facility-backup.json', text: vi.fn(async () => text) };
  return [file] as unknown as FileList;
}

function accountFixture(): IdbAccount {
  return {
    id: 1,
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
    eGridSubregion: 'SRTV',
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
      thresholdMonths: DEFAULT_DATA_STALENESS_MONTHS
    }
  } as IdbAccount;
}

function facilityFixture(guid: string): IdbFacility {
  return {
    ...accountFixture(),
    id: guid === 'facility-a' ? 2 : 3,
    guid,
    accountId: 'account-a',
    name: guid === 'facility-a' ? 'Facility A' : 'Facility B',
    size: 10000,
    classification: 'Manufacturing',
    isNewFacility: false,
    dataStalenessSettings: {
      enabled: true,
      thresholdMonths: DEFAULT_DATA_STALENESS_MONTHS,
      useAccountSettings: false
    }
  } as IdbFacility;
}

function facilityBackupFile(): BackupFile {
  return {
    origin: 'VERIFI',
    backupFileType: 'Facility',
    dataVersion: 2,
    dataBackupId: 'backup-id',
    timeStamp: new Date('2026-08-26T12:00:00.000Z'),
    account: undefined as unknown as BackupFile['account'],
    facilities: [],
    facility: facilityFixture('facility-backup'),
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
