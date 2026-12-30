import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { vi } from 'vitest';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { MeterCommandHandler } from '@data/account-workspace/handlers/meter-command-handler.service';
import { ToastNotificationsService } from '@shared/notifications/toast-notifications.service';
import { ElectronService } from '@platform/electron/electron.service';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { FacilityMetersWorkspaceService } from '../../facility-meters-workspace.service';
import { account, facility, meter, reading } from '../../facility-meters.testing';
import { MeterReadingColumnDraft, buildColumnDraft } from './meter-workbench-readings.models';
import { MeterReadingBillSlideoutComponent } from './meter-reading-bill-slideout/meter-reading-bill-slideout.component';
import { MeterReadingsConfirmationModalComponent } from './meter-readings-confirmation-modal/meter-readings-confirmation-modal.component';
import { MeterReadingsColumnsSlideoutComponent } from './meter-readings-columns-slideout/meter-readings-columns-slideout.component';
import { MeterReadingsStatusComponent } from './meter-readings-status/meter-readings-status.component';
import { MeterReadingsTableComponent } from './meter-readings-table/meter-readings-table.component';
import { MeterWorkbenchReadingsComponent } from './meter-workbench-readings.component';
import { meterReadingContext } from './meter-reading-editing';
import { readMeterReading } from './meter-reading-form.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { presentFinding } from '@app/v1/status/status.catalog';
import { makeFinding, StatusItem } from '@app/v1/status/status.models';

describe('MeterWorkbenchReadingsComponent', () => {
  const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });

  it('renders readings table actions without legacy navigation buttons', () => {
    const fixture = setup();

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Choose Columns');
    expect(text).toContain('Add New Bill');
    expect(text).toContain('Delete Selected');
    expect(text).not.toContain('bills tracked');
    expect(text).not.toContain('Import Data');
    expect(text).not.toContain('Meter Settings');
    expect(text).not.toContain('Data Quality Report');
    expect(fixture.nativeElement.querySelector('.meter-readings-table__action-row')).not.toBeNull();
  });

  it('shows the empty state with add bill only', () => {
    const fixture = setup({ readings: [] });

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No bills found');
    expect(text).toContain('Add New Bill');
    expect(text).not.toContain('Import');
  });

  it.each(['evaluating', 'error'] as const)('keeps raw readings and repair actions available while status is %s', statusState => {
    const fixture = setup({ statusState });

    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent;
    expect(text).toContain(statusState === 'error' ? 'Meter status could not be evaluated' : 'Checking meter data');
    expect(text).toContain('Choose Columns');
    expect(text).toContain('Add New Bill');
    expect(fixture.nativeElement.querySelector('app-meter-readings-table')).not.toBeNull();
  });

  it('hides the readings table only for a known blocking meter configuration finding', () => {
    const meterValue = meter({ id: 2, guid: 'meter-a', name: 'Electric Main', source: 'Electricity' });
    const finding = presentFinding(makeFinding(
      'meter.configuration.invalid',
      'error',
      'configuration',
      {
        kind: 'meter', guid: meterValue.guid, name: meterValue.name,
        accountGuid: meterValue.accountId, facilityGuid: meterValue.facilityId
      },
      { fields: ['energyUnit'] }
    ));
    const fixture = setup({ meterValue, statusFindings: [finding] });

    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Review these meter settings');
    expect(fixture.nativeElement.querySelector('app-meter-readings-table')).toBeNull();
  });

  it('opens column and bill slideouts from workbench actions', () => {
    const fixture = setup();
    fixture.detectChanges();

    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    buttons.find(button => button.textContent?.includes('Choose Columns'))?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-meter-readings-columns-slideout')).not.toBeNull();

    buttons.find(button => button.textContent?.includes('Add New Bill'))?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-meter-reading-bill-slideout')).not.toBeNull();
  });

  it('disables mutating actions while the workspace is read only', () => {
    const fixture = setup({ canWrite: false });

    fixture.detectChanges();

    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    expect(buttons.find(button => button.textContent?.includes('Choose Columns'))?.disabled).toBe(true);
    expect(buttons.find(button => button.textContent?.includes('Add New Bill'))?.disabled).toBe(true);
    expect(buttons.find(button => button.textContent?.includes('Delete Selected'))?.disabled).toBe(true);
  });

  it('persists column choices through the command boundary', async () => {
    const { fixture, meterHandler, commandBoundary } = setupHarness({
      meterValue: meter({
        id: 2,
        guid: 'meter-a',
        name: 'Electric Main',
        source: 'Electricity',
        charges: [{
          guid: 'charge-a',
          name: 'Demand Charge',
          chargeType: 'demand',
          displayUsageInTable: false,
          displayChargeInTable: false
        }]
      })
    });
    const component = fixture.componentInstance;
    const draft: MeterReadingColumnDraft = buildColumnDraft(component.account(), component.facility(), component.meter());
    draft.electricityFilters.generalInformationFilters.totalCost = false;
    draft.charges = [{
      ...draft.charges[0],
      displayUsageInTable: true,
      displayChargeInTable: true
    }];

    await component.applyColumns(draft);

    const commandOptions = commandBoundary.execute.mock.calls[0][0];
    expect(commandOptions.publication).toEqual({ mode: 'reload' });
    expect(meterHandler.updateMeterWithFacility).toHaveBeenCalledWith(
      expect.objectContaining({
        guid: 'meter-a',
        charges: [expect.objectContaining({ displayUsageInTable: true, displayChargeInTable: true })]
      }),
      expect.objectContaining({
        tableElectricityFilters: expect.objectContaining({
          generalInformationFilters: expect.objectContaining({ totalCost: false })
        })
      }),
      'account-a'
    );
    expect(component.columnsOpen()).toBe(false);
  });

  it('adds a bill through the shared bill panel and publishes a meter-data patch', async () => {
    const { fixture, meterHandler, commandBoundary } = setupHarness();
    const component = fixture.componentInstance;
    const newReading = reading({ guid: 'reading-new', meterId: 'meter-a', month: 2, totalEnergyUse: 25 });

    component.openAddBill();
    await component.saveBill({ reading: newReading, addAnother: false });

    expect(meterHandler.addMeterData).toHaveBeenCalledWith(
      expect.not.objectContaining({ id: expect.any(Number) }),
      'account-a'
    );
    expect(commandBoundary.execute.mock.calls[0][0].publication.mode).toBe('patch');
    expect(component.billPanel()).toBeUndefined();
  });

  it('observes child draft signals for unload protection and releases protection after reversion or teardown', async () => {
    const current = reading({ guid: 'reading-a', meterId: 'meter-a', totalCost: 20 });
    const { fixture } = setupHarness({ readings: [current] });
    fixture.detectChanges();
    await fixture.componentInstance.openEditBill(current); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(MeterReadingBillSlideoutComponent)).componentInstance as MeterReadingBillSlideoutComponent;
    const unload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
    TestBed.tick(); expect(unload()).toBe(false);
    editor.form!.controls.totalCost.setValue(99);
    expect(fixture.componentInstance.dirty()).toBe(true);
    TestBed.tick(); expect(unload()).toBe(true);
    editor.form!.controls.totalCost.setValue(20);
    expect(fixture.componentInstance.dirty()).toBe(false);
    TestBed.tick(); expect(unload()).toBe(false);
    fixture.componentInstance.saving.set(true); fixture.detectChanges(); TestBed.tick();
    expect(unload()).toBe(true);
    fixture.destroy(); TestBed.tick(); expect(unload()).toBe(false);
  });

  it('blocks adding a bill on an existing reading date', async () => {
    const existingReading = reading({ guid: 'reading-a', meterId: 'meter-a', month: 1, day: 1 });
    const { fixture, meterHandler, commandBoundary } = setupHarness({ readings: [existingReading] });
    const component = fixture.componentInstance;

    component.openAddBill();
    await component.saveBill({
      reading: reading({ guid: 'reading-new', meterId: 'meter-a', month: 1, day: 1 }),
      addAnother: false
    });

    expect(component.actionError()).toBe('A reading already exists for this date.');
    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(meterHandler.addMeterData).not.toHaveBeenCalled();
  });

  it('keeps unload protection when a refreshed bill disappears after an edit back to its opening value', async () => {
    const current = reading({ guid: 'reading-a', meterId: 'meter-a', totalCost: 20 });
    const { fixture, selectedMeterData } = setupHarness({ readings: [current] });
    fixture.detectChanges();
    await fixture.componentInstance.openEditBill(current); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(MeterReadingBillSlideoutComponent)).componentInstance as MeterReadingBillSlideoutComponent;
    selectedMeterData.set([{ ...current, totalCost: 30 }]); fixture.detectChanges();
    editor.form!.controls.totalCost.setValue(20);
    selectedMeterData.set([]); fixture.detectChanges(); TestBed.tick();

    expect(editor.missingReading).toBe(true);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    const unload = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fixture.destroy();
  });

  it.each(['edit', 'add'] as const)('rechecks existing charge types before a queued %s write', async mode => {
    const meterValue = meter({ guid: 'meter-a', charges: [{ guid: 'charge-a', name: 'Energy charge', chargeType: 'consumption',
      displayUsageInTable: true, displayChargeInTable: true }] });
    const current = reading({ guid: 'reading-a', meterId: meterValue.guid,
      charges: [{ chargeGuid: 'charge-a', chargeUsage: 10, chargeAmount: 20 }] });
    const { fixture, commandBoundary, meterHandler, meterRecords } = setupHarness({ meterValue, readings: mode === 'edit' ? [current] : [] });
    const component = fixture.componentInstance;
    if (mode === 'edit') await component.openEditBill(current);
    else await component.openAddBill();
    const submitted = { ...component.billPanel()!.reading, charges: [{ chargeGuid: 'charge-a', chargeUsage: 99, chargeAmount: 20 }] };
    let release!: () => void;
    const queued = new Promise<void>(resolve => { release = resolve; });
    commandBoundary.execute.mockImplementationOnce(async (_metadata, action) => {
      await queued; return { value: await action() };
    });
    const saving = component.saveBill({ reading: submitted, baseline: readMeterReading(meterValue, component.billPanel()!.reading),
      context: meterReadingContext(meterValue), addAnother: false });
    expect(commandBoundary.execute).toHaveBeenCalledOnce();
    meterRecords.set([{ ...meterValue, charges: [{ ...meterValue.charges![0], chargeType: 'demand' }] }]);
    release(); await saving;

    expect(meterHandler.updateMeterData).not.toHaveBeenCalled();
    expect(meterHandler.addMeterData).not.toHaveBeenCalled();
    expect(component.billPanel()).toBeDefined();
    expect(component.actionError()).toContain('Meter setup changed');
  });

  it('allows queued saves after harmless charge definition additions and reordering', async () => {
    const meterValue = meter({ guid: 'meter-a', charges: [{ guid: 'charge-a', name: 'Energy charge', chargeType: 'consumption',
      displayUsageInTable: true, displayChargeInTable: true }] });
    const current = reading({ guid: 'reading-a', meterId: meterValue.guid,
      charges: [{ chargeGuid: 'charge-a', chargeUsage: 10, chargeAmount: 20 }] });
    const { fixture, commandBoundary, meterHandler, meterRecords } = setupHarness({ meterValue, readings: [current] });
    const component = fixture.componentInstance;
    await component.openEditBill(current);
    let release!: () => void;
    const queued = new Promise<void>(resolve => { release = resolve; });
    commandBoundary.execute.mockImplementationOnce(async (_metadata, action) => {
      await queued; return { value: await action() };
    });
    const saving = component.saveBill({ reading: { ...current, charges: [{ ...current.charges![0], chargeUsage: 99 }] },
      baseline: readMeterReading(meterValue, current), context: meterReadingContext(meterValue), addAnother: false });
    meterRecords.set([{ ...meterValue, charges: [
      { guid: 'charge-new', name: 'New charge', chargeType: 'other', displayUsageInTable: false, displayChargeInTable: true },
      { ...meterValue.charges![0], name: 'Renamed charge' }
    ] }]);
    release(); await saving;

    expect(meterHandler.updateMeterData).toHaveBeenCalledWith(expect.objectContaining({
      charges: expect.arrayContaining([expect.objectContaining({ chargeGuid: 'charge-a', chargeUsage: 99 })])
    }), 'account-a');
    expect(component.billPanel()).toBeUndefined();
    expect(component.actionError()).toBeUndefined();
  });

  it.each(['edit', 'add'] as const)('rejects a retained charge without a current definition in an %s bill', async mode => {
    const meterValue = meter({ guid: 'meter-a', charges: [] });
    const current = reading({ guid: 'reading-a', meterId: meterValue.guid, charges: [] });
    const { fixture, meterHandler } = setupHarness({ meterValue, readings: mode === 'edit' ? [current] : [] });
    const component = fixture.componentInstance;
    if (mode === 'edit') await component.openEditBill(current);
    else await component.openAddBill();
    const original = component.billPanel()!.reading;
    await component.saveBill({ reading: { ...original, totalCost: 99,
      charges: [{ chargeGuid: 'removed-charge', chargeUsage: 34, chargeAmount: 88 }] },
      baseline: readMeterReading(meterValue, original), context: meterReadingContext(meterValue), addAnother: false });

    expect(meterHandler.updateMeterData).not.toHaveBeenCalled();
    expect(meterHandler.addMeterData).not.toHaveBeenCalled();
    expect(component.billPanel()).toBeDefined();
    expect(component.actionError()).toContain('charge');
  });

  it('blocks editing a bill onto another reading date while allowing the current reading date', async () => {
    const firstReading = reading({ guid: 'reading-a', meterId: 'meter-a', month: 1, day: 1 });
    const secondReading = reading({ guid: 'reading-b', meterId: 'meter-a', month: 2, day: 1 });
    const { fixture, meterHandler, commandBoundary } = setupHarness({ readings: [firstReading, secondReading] });
    const component = fixture.componentInstance;

    component.openEditBill(firstReading);
    await component.saveBill({
      reading: reading({ guid: 'reading-a', meterId: 'meter-a', month: 1, day: 1, totalEnergyUse: 15 }),
      addAnother: false
    });
    expect(meterHandler.updateMeterData).toHaveBeenCalledWith(expect.objectContaining({ totalEnergyUse: 15 }), 'account-a');

    commandBoundary.execute.mockClear();
    meterHandler.updateMeterData.mockClear();
    component.openEditBill(firstReading);
    await component.saveBill({
      reading: reading({ guid: 'reading-a', meterId: 'meter-a', month: 2, day: 1 }),
      addAnother: false
    });

    expect(component.actionError()).toBe('A reading already exists for this date.');
    expect(commandBoundary.execute).not.toHaveBeenCalled();
    expect(meterHandler.updateMeterData).not.toHaveBeenCalled();
  });

  it('deletes a reading through a patch action', async () => {
    const deletedReading = reading({ guid: 'reading-a', id: 3, meterId: 'meter-a' });
    const { fixture, meterHandler, modalPortal } = setupHarness({ readings: [deletedReading] });
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component.requestDelete(deletedReading);
    expect(modalPortal.show).toHaveBeenCalledOnce();

    await component.confirmDelete();

    expect(meterHandler.deleteMeterData).toHaveBeenCalledWith(3);
    expect(component.confirmation()).toBeUndefined();
    expect(modalPortal.hide).toHaveBeenCalledOnce();
  });

  it('bulk deletes the readings emitted by the table', async () => {
    const firstReading = reading({ guid: 'reading-a', id: 3, meterId: 'meter-a' });
    const secondReading = reading({ guid: 'reading-b', id: 4, meterId: 'meter-a' });
    const { fixture, meterHandler, modalPortal } = setupHarness({ readings: [firstReading, secondReading] });
    const component = fixture.componentInstance;
    fixture.detectChanges();

    component.requestBulkDelete([firstReading, secondReading]);
    expect(modalPortal.show).toHaveBeenCalledOnce();

    await component.confirmBulkDelete();

    expect(meterHandler.deleteMeterData).toHaveBeenCalledWith(3);
    expect(meterHandler.deleteMeterData).toHaveBeenCalledWith(4);
    expect(component.confirmation()).toBeUndefined();
    expect(modalPortal.hide).toHaveBeenCalledOnce();
  });

  it('fills missing months with zero readings through the command boundary', async () => {
    const { fixture, meterHandler } = setupHarness({
      readings: [
        reading({ guid: 'reading-a', meterId: 'meter-a', month: 2, year: 2026 }),
        reading({ guid: 'reading-b', meterId: 'meter-a', month: 4, year: 2026 })
      ],
      meterValue: meter({ id: 2, guid: 'meter-a', name: 'Electric Main', source: 'Electricity', meterReadingDataApplication: 'fullMonth' })
    });
    const component = fixture.componentInstance;

    component.requestFillMissing();
    expect(component.confirmation()).toEqual({ kind: 'fill-missing', months: [
      { month: 3, year: 2026, key: '2026-03', label: monthFormatter.format(new Date(2026, 2, 1)) }
    ] });
    await component.confirmFillMissing();

    expect(meterHandler.addMeterData).toHaveBeenCalledWith(
      expect.objectContaining({
        month: 3,
        year: 2026,
        totalEnergyUse: 0,
        totalVolume: 0,
        totalCost: 0
      }),
      'account-a'
    );
    expect(component.confirmation()).toBeUndefined();
  });

  it('limits automatic gap fills at a closed facility to its internal reporting gaps', async () => {
    const { fixture, meterHandler } = setupHarness({
      readings: [
        reading({ guid: 'february', month: 2 }), reading({ guid: 'april', month: 4 }), reading({ guid: 'october', month: 10 })
      ],
      facilityValue: facility({ closureMonth: '2026-06' }),
      meterValue: meter({ meterReadingDataApplication: 'fullMonth' })
    });
    const component = fixture.componentInstance;

    component.requestFillMissing();
    await component.confirmFillMissing();

    expect(meterHandler.addMeterData.mock.calls).toEqual([3, 5, 6].map(month =>
      [expect.objectContaining({ year: 2026, month }), 'account-a']));
  });

  it('previews gaps chronologically across years without including existing months', () => {
    const fixture = setup({
      readings: [
        reading({ guid: 'reading-b', month: 3, year: 2026 }),
        reading({ guid: 'reading-a', month: 11, year: 2025 }),
        reading({ guid: 'reading-c', month: 2, year: 2026 })
      ],
      meterValue: meter({ meterReadingDataApplication: 'fullMonth' })
    });

    fixture.componentInstance.requestFillMissing();

    expect(fixture.componentInstance.confirmation()).toEqual({ kind: 'fill-missing', months: [
      { month: 12, year: 2025, key: '2025-12', label: monthFormatter.format(new Date(2025, 11, 1)) },
      { month: 1, year: 2026, key: '2026-01', label: monthFormatter.format(new Date(2026, 0, 1)) }
    ] });
  });

  it('does not duplicate a month added while the fill confirmation is open', async () => {
    const { fixture, meterHandler, selectedMeterData } = setupHarness({
      readings: [reading({ month: 2, year: 2026 }), reading({ guid: 'reading-b', month: 4, year: 2026 })],
      meterValue: meter({ meterReadingDataApplication: 'fullMonth' })
    });
    const component = fixture.componentInstance;
    component.requestFillMissing();
    selectedMeterData.set([
      ...component.selectedMeterData(), reading({ guid: 'reading-c', month: 3, year: 2026 })
    ]);

    await component.confirmFillMissing();

    expect(meterHandler.addMeterData).not.toHaveBeenCalled();
    expect(component.confirmation()).toBeUndefined();
  });

  it('opens settings with the meter reading settings fragment from status alerts', () => {
    const { fixture, router } = setupHarness();
    fixture.detectChanges();

    fixture.componentInstance.openSettings();

    expect(router.navigate).toHaveBeenCalledWith([
      '/v1',
      'workspace',
      'facility',
      'facility-a',
      'data',
      'meters',
      'meter-a',
      'settings'
    ], { fragment: 'meter-reading-settings' });
  });

  it('focuses the stable readings region after discarding the only warning', async () => {
    const meterValue = meter({ id: 2, guid: 'meter-a', name: 'Electric Main', source: 'Electricity' });
    const finding = presentFinding(makeFinding(
      'meter.currency.stale',
      'warning',
      'currency',
      {
        kind: 'meter', guid: meterValue.guid, name: meterValue.name,
        accountGuid: meterValue.accountId, facilityGuid: meterValue.facilityId
      }
    ));
    const { fixture, status, statusFindings } = setupHarness({ meterValue, statusFindings: [finding] });
    status.discardWarning.mockImplementation(async () => {
      statusFindings.set([]);
      return true;
    });
    fixture.detectChanges();
    const discardButton = fixture.nativeElement.querySelector('[aria-label^="Discard"]') as HTMLButtonElement;
    discardButton.focus();

    await fixture.componentInstance.discardWarning(finding);
    fixture.detectChanges();
    await fixture.whenStable();

    const readingsRegion = fixture.nativeElement.querySelector('.meter-readings');
    expect(fixture.nativeElement.querySelector('app-meter-readings-status')).toBeNull();
    expect(document.activeElement).toBe(readingsRegion);
  });

  it('leaves the warning and focus in place when discard persistence fails', async () => {
    const meterValue = meter({ id: 2, guid: 'meter-a', name: 'Electric Main', source: 'Electricity' });
    const finding = presentFinding(makeFinding(
      'meter.currency.stale',
      'warning',
      'currency',
      {
        kind: 'meter', guid: meterValue.guid, name: meterValue.name,
        accountGuid: meterValue.accountId, facilityGuid: meterValue.facilityId
      }
    ));
    const { fixture, status } = setupHarness({ meterValue, statusFindings: [finding] });
    status.discardWarning.mockResolvedValue(false);
    fixture.detectChanges();
    const discardButton = fixture.nativeElement.querySelector('[aria-label^="Discard"]') as HTMLButtonElement;
    discardButton.focus();

    await fixture.componentInstance.discardWarning(finding);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-meter-readings-status')).not.toBeNull();
    expect(document.activeElement).toBe(discardButton);
  });
});

function setup(options: SetupOptions = {}): ComponentFixture<MeterWorkbenchReadingsComponent> {
  return setupHarness(options).fixture;
}

interface SetupOptions {
  readonly readings?: ReturnType<typeof reading>[];
  readonly canWrite?: boolean;
  readonly hasPending?: boolean;
  readonly facilityValue?: ReturnType<typeof facility>;
  readonly meterValue?: ReturnType<typeof meter>;
  readonly statusState?: 'idle' | 'evaluating' | 'ready' | 'error';
  readonly statusFindings?: readonly StatusItem[];
}

function setupHarness(options: SetupOptions = {}) {
  const accountValue = account({ displayEmissions: false });
  const facilityValue = options.facilityValue ?? facility({ id: 1 });
  const meterValue = options.meterValue ?? meter({ id: 2, guid: 'meter-a', name: 'Electric Main', source: 'Electricity' });
  const readings = options.readings ?? [
    reading({ guid: 'reading-a', meterId: 'meter-a', month: 1, totalEnergyUse: 10 })
  ];
  const selectedMeterData = signal(readings);
  const meterRecords = signal([meterValue]);
  const commandBoundary = {
    execute: vi.fn(async (
      metadata: { publication?: { mode?: string; buildPatch?: (value: unknown) => unknown } },
      action: () => Promise<unknown>
    ) => {
      const value = await action();
      if (metadata.publication?.mode === 'patch') {
        metadata.publication.buildPatch?.(value);
      }
      return { value };
    })
  };
  const meterHandler = {
    addMeterData: vi.fn(async item => ({ ...item, id: 7 })),
    updateMeterData: vi.fn(async item => item),
    deleteMeterData: vi.fn(async id => id),
    updateMeterWithFacility: vi.fn(async item => item)
  };
  const modalPortal = {
    show: vi.fn(),
    hide: vi.fn()
  };
  const router = { navigate: vi.fn() };
  const statusFindings = signal<readonly StatusItem[]>(options.statusFindings ?? []);
  const status = {
    state: signal(options.statusState ?? 'ready'),
    meterFindings: vi.fn(() => statusFindings()),
    calendarizedMeters: signal([]),
    warningActionError: signal(undefined),
    canManageWarnings: signal(true),
    discardWarning: vi.fn()
  };

  TestBed.configureTestingModule({
    declarations: [MeterWorkbenchReadingsComponent],
    imports: [
      CommonModule,
      IconComponent,
      MeterReadingBillSlideoutComponent,
      MeterReadingsConfirmationModalComponent,
      MeterReadingsColumnsSlideoutComponent,
      MeterReadingsStatusComponent,
      MeterReadingsTableComponent
    ],
    providers: [
      {
        provide: FacilityMetersWorkspaceService,
        useValue: {
          account: signal(accountValue),
          facility: signal(facilityValue),
          selectedMeter: signal(meterValue),
          selectedMeterGuid: () => meterValue.guid,
          selectedMeterData,
          canWrite: signal(options.canWrite ?? true),
          hasPending: signal(options.hasPending ?? false)
        }
      },
      {
        provide: AccountWorkspaceStore,
        useValue: {
          account: signal(accountValue),
          selectedFacility: signal(facilityValue),
          meterData: signal(readings),
          meters: meterRecords,
          customFuels: signal([]),
          customGWPs: signal([])
        }
      },
      {
        provide: WorkspaceCommandBoundary,
        useValue: commandBoundary
      },
      {
        provide: MeterCommandHandler,
        useValue: meterHandler
      },
      { provide: ToastNotificationsService, useValue: { showToast: vi.fn() } },
      {
        provide: ElectronService,
        useValue: {
          isElectron: false,
          checkKeyExists: vi.fn(),
          openFileLocation: vi.fn(),
          savedUtilityFilePath: {}
        }
      },
      { provide: EGridService, useValue: { co2Emissions: [] } },
      { provide: CopyTableService, useValue: { copyTable: vi.fn() } },
      { provide: ModalPortalService, useValue: modalPortal },
      { provide: Router, useValue: router },
      {
        provide: WorkspaceStatusService,
        useValue: status
      },
      {
        provide: WorkspaceNavigationService,
        useValue: {
          facilityMeterRoute: (facilityGuid: string, meterGuid: string, tab: string) => [
            '/v1',
            'workspace',
            'facility',
            facilityGuid,
            'data',
            'meters',
            meterGuid,
            tab
          ]
        }
      }
    ]
  });

  return {
    fixture: TestBed.createComponent(MeterWorkbenchReadingsComponent),
    selectedMeterData,
    meterRecords,
    commandBoundary,
    meterHandler,
    modalPortal,
    router,
    status,
    statusFindings
  };
}
