import { singleFacilityPresentation } from '@app/v1/shared/navigation/single-facility-presentation';
import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ValueChangeEvent } from '@angular/forms';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { FacilityCommandHandler } from '@data/account-workspace/handlers/facility-command-handler.service';
import { DataValidationSettingsCommandHandler } from '@data/account-workspace/handlers/data-validation-settings-command-handler.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { AccountAndFacility } from '@data/models/idbModels/accountAndFacility';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { DataStalenessMonths } from '@app/v1/status/status.settings';
import { applyDataValidationSettings, DataValidationSettingsChange, DataValidationSettingsGroup, effectiveExpectedRangeSettings, effectiveStalenessSettings, effectiveWeatherGapSettings, isWeatherGapThreshold, normalizeStalenessSettings } from '@shared/settings-forms/data-validation-settings';
import { DEFAULT_WEATHER_GAP_HOURS } from '@domain/calculations/weather/weather-gap-warnings';
import { SettingsSaveState } from './settings-detail.base';

interface SettingsRefresh {
  readonly accountGuid: string;
  workspace: boolean;
  readonly catalog: boolean;
}

/** Component-scoped editor: hydrate quietly, retain failed drafts, and serialize group edits. */
@Injectable()
export class DataValidationSettingsEditor {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly boundary = inject(WorkspaceCommandBoundary);
  private readonly accountHandler = inject(AccountCommandHandler);
  private readonly facilityHandler = inject(FacilityCommandHandler);
  private readonly compoundHandler = inject(DataValidationSettingsCommandHandler);
  private readonly lifecycle = inject(ApplicationLifecycleService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsavedChanges = inject(UnsavedChangesService);
  private readonly facilityContext = signal(false);
  private scopeKey = '';
  private readonly dirty = new Set<DataValidationSettingsGroup>();
  private readonly queued = new Map<DataValidationSettingsGroup, DataValidationSettingsChange>();
  private readonly saved = new Map<DataValidationSettingsGroup, string>();
  private refreshRequired?: SettingsRefresh;
  private weatherGapThresholdPending = false;
  private submittedWeatherGapThreshold?: number;
  private draining?: Promise<void>;
  private destroyed = false;

  readonly singleFacilityPresentation = computed(() => !!singleFacilityPresentation(this.workspace.account(), this.workspace.facilities(), this.workspace.status() === 'ready'));
  readonly account = this.workspace.account;
  readonly facility = this.workspace.selectedFacility;
  readonly canWrite = this.workspace.canWrite;
  readonly saveState = signal<SettingsSaveState>('idle');
  readonly saveError = signal('');
  readonly weatherGapThresholdError = signal(false);
  readonly stalenessForm = new FormGroup({
    enabled: new FormControl(true, { nonNullable: true }),
    thresholdMonths: new FormControl<DataStalenessMonths>(3, { nonNullable: true }),
    useAccountSettings: new FormControl(true, { nonNullable: true })
  });
  readonly expectedRangeForm = new FormGroup({
    enabled: new FormControl(true, { nonNullable: true }),
    useAccountSettings: new FormControl(true, { nonNullable: true })
  });
  readonly weatherGapForm = new FormGroup({
    enabled: new FormControl(true, { nonNullable: true }),
    thresholdHours: new FormControl<number | null>(DEFAULT_WEATHER_GAP_HOURS, {
      validators: control => isWeatherGapThreshold(control.value) ? null : { invalidHours: true }
    }),
    useAccountSettings: new FormControl(true, { nonNullable: true })
  });
  readonly stalenessDiffer = computed(() => {
    const account = this.account();
    const facility = this.facility();
    if (!account || !facility || (facility.dataStalenessSettings?.useAccountSettings ?? true)) return false;
    return JSON.stringify(normalizeStalenessSettings(account.dataStalenessSettings))
      !== JSON.stringify(normalizeStalenessSettings(facility.dataStalenessSettings));
  });
  readonly expectedRangeDiffer = computed(() => {
    const account = this.account();
    const facility = this.facility();
    return !!account && !!facility && facility.expectedRangeSettings?.useAccountSettings === false
      && effectiveExpectedRangeSettings(account).enabled !== effectiveExpectedRangeSettings(account, facility).enabled;
  });
  constructor() {
    effect(() => {
      const account = this.account();
      const facility = this.facilityContext() ? this.facility() : undefined;
      const writable = this.canWrite();
      const key = account && (!this.facilityContext() || facility) ? `${account.guid}:${facility?.guid ?? ''}` : '';
      if (key !== this.scopeKey) {
        this.scopeKey = key;
        this.dirty.clear();
        this.queued.clear();
        this.saved.clear();
        this.refreshRequired = undefined;
        this.submittedWeatherGapThreshold = undefined;
        this.weatherGapThresholdPending = false;
        this.weatherGapThresholdError.set(false);
        this.saveState.set('idle');
        this.saveError.set('');
      }
      if (account && key) this.hydrate(account, facility);
      this.applyAvailability(writable && !!key);
    });
    this.stalenessForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => { void this.save('staleness'); });
    this.expectedRangeForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => { void this.save('expectedRange'); });
    this.weatherGapForm.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (!(event instanceof ValueChangeEvent)) return;
      if (event.source === this.weatherGapForm.controls.thresholdHours) {
        this.weatherGapThresholdPending = true;
        this.weatherGapThresholdError.set(false);
      } else {
        void this.save('weatherGap');
      }
    });
    const unregister = this.unsavedChanges.register(
      () => this.hasUnsavedChanges(),
      () => this.discard(),
      () => this.isNavigationBlocked()
    );
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!this.hasUnsavedChanges() && !this.isNavigationBlocked()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', beforeUnload);
    this.destroyRef.onDestroy(() => {
      unregister();
      this.destroyed = true;
      this.queued.clear();
      if (typeof window !== 'undefined') window.removeEventListener('beforeunload', beforeUnload);
    });
  }

  initialize(facilityContext: boolean): void {
    this.facilityContext.set(facilityContext);
  }

  hasUnsavedChanges(): boolean { return this.dirty.size > 0 || this.weatherGapThresholdPending; }

  isNavigationBlocked(): boolean { return !!this.draining || this.queued.size > 0; }

  discard(): void {
    if (this.isNavigationBlocked()) return;
    this.dirty.clear();
    this.queued.clear();
    this.weatherGapThresholdPending = false;
    this.weatherGapThresholdError.set(false);
    const account = this.account();
    if (account) this.hydrate(account, this.facilityContext() ? this.facility() : undefined);
    this.settleSaveState();
    this.applyAvailability(this.canWrite());
  }

  useAccountSettings(group: DataValidationSettingsGroup): void {
    const account = this.account();
    if (!account || !this.canWrite()) return;
    if (group === 'staleness') {
      this.stalenessForm.patchValue({ ...normalizeStalenessSettings(account.dataStalenessSettings), useAccountSettings: true });
    } else if (group === 'expectedRange') {
      this.expectedRangeForm.patchValue({ ...effectiveExpectedRangeSettings(account), useAccountSettings: true });
    } else {
      this.weatherGapForm.patchValue({ ...effectiveWeatherGapSettings(account), useAccountSettings: true });
    }
  }

  commitWeatherGapThreshold(): void {
    if (this.weatherGapThresholdPending) void this.save('weatherGap');
  }

  save(group: DataValidationSettingsGroup): Promise<void> {
    if (!this.canWrite() || !this.scopeKey || this.destroyed) return Promise.resolve();
    if (this.facilityContext() && !this.singleFacilityPresentation()) {
      const form = this.form(group);
      if (form.controls.useAccountSettings.value) {
        const account = this.account()!;
        if (group === 'staleness') this.stalenessForm.patchValue(normalizeStalenessSettings(account.dataStalenessSettings), { emitEvent: false });
        else if (group === 'expectedRange') this.expectedRangeForm.patchValue(effectiveExpectedRangeSettings(account), { emitEvent: false });
        else this.weatherGapForm.patchValue(effectiveWeatherGapSettings(account), { emitEvent: false });
      }
    }
    if (group === 'weatherGap' && !this.weatherGapForm.controls.enabled.value
      && !isWeatherGapThreshold(this.weatherGapForm.controls.thresholdHours.value)) {
      this.weatherGapForm.controls.thresholdHours.setValue(
        this.submittedWeatherGapThreshold ?? this.currentWeatherGapSettings().thresholdHours, { emitEvent: false });
    }
    this.applyAvailability(true);
    if (group === 'weatherGap') {
      this.weatherGapThresholdPending = false;
      this.weatherGapThresholdError.set(this.weatherGapForm.invalid);
      if (this.weatherGapForm.invalid) {
        this.dirty.add(group);
        this.queued.delete(group);
        if (!this.draining) this.settleSaveState();
        return this.draining ?? Promise.resolve();
      }
    }
    const change = this.change(group);
    if (this.dirty.has(group) || this.signature(change) !== this.saved.get(group)) {
      this.dirty.add(group);
      this.queued.set(group, change);
      if (change.group === 'weatherGap') this.submittedWeatherGapThreshold = change.settings.thresholdHours;
    }
    return this.startDrain();
  }

  async retry(): Promise<void> {
    if ((!this.canWrite() && !this.refreshRequired) || !this.scopeKey || this.destroyed) return;
    for (const group of this.dirty) {
      if (group !== 'weatherGap' || (!this.weatherGapThresholdPending && !this.weatherGapForm.invalid)) {
        this.queued.set(group, this.change(group));
      }
    }
    await this.startDrain();
  }

  private startDrain(): Promise<void> {
    if (!this.draining && (this.queued.size || this.refreshRequired)) {
      // Start on a microtask so synchronous form changes coalesce before persistence.
      this.draining = Promise.resolve().then(() => this.drain()).finally(() => { this.draining = undefined; });
    }
    return this.draining ?? Promise.resolve();
  }

  private form(group: DataValidationSettingsGroup) {
    return group === 'staleness' ? this.stalenessForm : group === 'expectedRange' ? this.expectedRangeForm : this.weatherGapForm;
  }

  private currentWeatherGapSettings() {
    return effectiveWeatherGapSettings(this.account(), this.facilityContext() ? this.facility() : undefined);
  }

  private change(group: DataValidationSettingsGroup): DataValidationSettingsChange {
    if (group === 'staleness') return { group, settings: this.stalenessForm.getRawValue() };
    if (group === 'weatherGap') {
      const settings = this.weatherGapForm.getRawValue();
      return { group, settings: { ...settings, thresholdHours: settings.thresholdHours ?? this.currentWeatherGapSettings().thresholdHours } };
    }
    return { group, settings: this.expectedRangeForm.getRawValue() };
  }

  private signature(change: DataValidationSettingsChange): string {
    return JSON.stringify(this.facilityContext() ? change : { group: change.group, settings: { ...change.settings, useAccountSettings: undefined } });
  }

  private hydrate(account: AccountAndFacility, facility?: AccountAndFacility): void {
    const inheritedStaleness = facility?.dataStalenessSettings?.useAccountSettings ?? true;
    if (!this.dirty.has('staleness')) {
      this.stalenessForm.patchValue({
        ...(this.singleFacilityPresentation() && facility ? effectiveStalenessSettings(account, facility)
          : normalizeStalenessSettings(facility && !inheritedStaleness ? facility.dataStalenessSettings : account.dataStalenessSettings)),
        useAccountSettings: inheritedStaleness
      }, { emitEvent: false });
      this.saved.set('staleness', this.signature(this.change('staleness')));
    }
    if (!this.dirty.has('expectedRange')) {
      this.expectedRangeForm.patchValue({
        ...effectiveExpectedRangeSettings(account, facility),
        useAccountSettings: facility?.expectedRangeSettings?.useAccountSettings ?? true
      }, { emitEvent: false });
      this.saved.set('expectedRange', this.signature(this.change('expectedRange')));
    }
    if (!this.dirty.has('weatherGap') && !this.weatherGapThresholdPending) {
      this.submittedWeatherGapThreshold = undefined;
      this.weatherGapForm.patchValue({
        ...effectiveWeatherGapSettings(account, facility),
        useAccountSettings: facility?.weatherGapSettings?.useAccountSettings ?? true
      }, { emitEvent: false });
      this.saved.set('weatherGap', this.signature(this.change('weatherGap')));
    }
  }

  private settleSaveState(): void {
    if (this.destroyed) return;
    const failed = [...this.dirty].some(group => group !== 'weatherGap' || (!this.weatherGapThresholdPending && !this.weatherGapForm.invalid));
    this.saveState.set(this.refreshRequired || failed ? 'error' : this.dirty.size ? 'idle' : 'saved');
    this.saveError.set(this.refreshRequired ? 'Settings were saved, but could not be refreshed. Please retry.'
      : failed ? 'Changes could not be saved. Your edits are retained. Please retry.' : '');
  }

  private async drain(): Promise<void> {
    while ((this.queued.size || this.refreshRequired) && !this.destroyed) {
      const refresh = this.refreshRequired;
      if (refresh) {
        this.saveState.set('saving');
        this.saveError.set('');
        try {
          if (refresh.workspace) {
            await this.boundary.recoverCommittedPublication(refresh.accountGuid);
            refresh.workspace = false;
          }
          if (this.destroyed || this.refreshRequired !== refresh) continue;
          if (refresh.catalog) await this.lifecycle.refreshAccountCatalog();
          if (this.destroyed || this.refreshRequired !== refresh) continue;
          this.refreshRequired = undefined;
          for (const group of this.dirty) this.acknowledge(group);
        } catch {
          if (this.refreshRequired !== refresh) continue;
          this.queued.clear();
          break;
        }
      }
      const next = this.queued.entries().next().value;
      if (!next || this.destroyed) break;
      const [group, change] = next;
      this.queued.delete(group);
      if (this.signature(change) === this.saved.get(group)) {
        this.acknowledge(group);
        continue;
      }
      const key = this.scopeKey;
      const account = this.account();
      const facility = this.facilityContext() ? this.facility() : undefined;
      if (!account || !this.canWrite() || (this.facilityContext() && !facility)) {
        this.saveState.set('error');
        this.saveError.set('Settings are temporarily unavailable. Your edits are retained. Please retry.');
        return;
      }
      this.saveState.set('saving');
      this.saveError.set('');
      const refreshCatalog = !facility || !!account.isSingleFacilityCompany;
      let committed = false;
      let published = false;
      try {
        const label = group === 'staleness' ? 'Saving data staleness settings'
          : group === 'expectedRange' ? 'Saving expected-range settings' : 'Saving weather gap settings';
        await this.boundary.execute({
          entityKind: facility && !account.isSingleFacilityCompany ? 'facility' : 'account',
          entityGuid: facility && !account.isSingleFacilityCompany ? facility.guid : account.guid,
          changeKind: 'update', label,
          notification: { suppressSuccessToast: true },
          publication: { mode: 'reload' }
        }, async () => {
          // Another command may have committed while this edit waited in the boundary queue.
          const currentAccount = this.account();
          const currentFacility = facility ? this.facility() : undefined;
          if (currentAccount?.guid !== account.guid || (facility && currentFacility?.guid !== facility.guid)) {
            throw new WorkspaceWriteError('stale-workspace', 'The settings context changed before saving.');
          }
          const value = currentFacility && currentAccount.isSingleFacilityCompany
            ? await this.compoundHandler.updateSingleFacility(currentAccount, currentFacility, change, account.guid)
            : currentFacility
              ? await this.facilityHandler.update(applyDataValidationSettings(structuredClone(currentFacility), change), account.guid)
              : await this.accountHandler.update(applyDataValidationSettings(structuredClone(currentAccount), change, true), account.guid);
          committed = true;
          if (key === this.scopeKey && !this.destroyed) this.saved.set(group, this.signature(change));
          return value;
        });
        published = true;
        if (refreshCatalog) await this.lifecycle.refreshAccountCatalog();
        if (key === this.scopeKey && !this.destroyed) this.acknowledge(group);
      } catch {
        if (committed && key === this.scopeKey && !this.destroyed) {
          this.refreshRequired = { accountGuid: account.guid, workspace: !published, catalog: refreshCatalog };
          if (!this.queued.size) break;
        }
      }
    }
    this.settleSaveState();
  }

  private acknowledge(group: DataValidationSettingsGroup): void {
    if (!this.queued.has(group) && (group !== 'weatherGap' || !this.weatherGapForm.invalid)
      && this.signature(this.change(group)) === this.saved.get(group)) this.dirty.delete(group);
  }

  private applyAvailability(writable: boolean): void {
    for (const form of [this.stalenessForm, this.expectedRangeForm, this.weatherGapForm]) {
      if (writable) form.enable({ emitEvent: false });
      else form.disable({ emitEvent: false });
      if (writable && this.facilityContext() && !this.singleFacilityPresentation() && form.controls.useAccountSettings.value) {
        form.controls.enabled.disable({ emitEvent: false });
      }
    }
    if (!writable || !this.stalenessForm.controls.enabled.value
      || (this.facilityContext() && !this.singleFacilityPresentation() && this.stalenessForm.controls.useAccountSettings.value)) {
      this.stalenessForm.controls.thresholdMonths.disable({ emitEvent: false });
    }
    if (!writable || !this.weatherGapForm.controls.enabled.value
      || (this.facilityContext() && !this.singleFacilityPresentation() && this.weatherGapForm.controls.useAccountSettings.value)) {
      this.weatherGapForm.controls.thresholdHours.disable({ emitEvent: false });
    }
  }
}
