import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { getEmissionsReportSetup, IdbAccountReport } from '@data/models/idbModels/accountReport';
import { BetterClimateReportSetup } from '@data/models/overview-report';
import { emissionsSettingsChanges, rebaseEmissionsSelections } from '@data/account-workspace/emissions-report-setup.models';
import { ReportAutosaveController } from '@app/v1/reports/shared/editing/report-autosave-controller';
import { resolveEmissionsSelection, validEmissionsPeriod, validEmissionsYear } from '@domain/reports/emissions/emissions-report-selection';
import { AccountReportActionsService } from '../../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { ReportEditor } from '@app/v1/reports/shared/workbench/report-runtime.models';

function reportDraft(report?: IdbAccountReport) {
  return { name: report?.name ?? '', baselineYear: report?.baselineYear ?? null, reportYear: report?.reportYear ?? null,
    settings: structuredClone({ ...getEmissionsReportSetup(), ...report?.betterClimateReportSetup }) };
}
type EmissionsDraft = ReturnType<typeof reportDraft>;

@Injectable()
export class EmissionsReportEditor implements ReportEditor {
  readonly context = inject(AccountReportWorkbenchContext);
  private readonly actions = inject(AccountReportActionsService);
  private readonly destroy = inject(DestroyRef);
  private hydrated = reportDraft();
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    baselineYear: new FormControl<number | null>(null), reportYear: new FormControl<number | null>(null),
    settings: new FormGroup({
      emissionsDisplay: new FormControl<'market' | 'location'>('location', { nonNullable: true }),
      selectMeterData: new FormControl(false, { nonNullable: true }),
      includedFacilityGroups: new FormControl<BetterClimateReportSetup['includedFacilityGroups']>([], { nonNullable: true }),
      includePortfolioInformation: new FormControl(true, { nonNullable: true }),
      includeAbsoluteEmissions: new FormControl(true, { nonNullable: true }),
      includeGHGEmissionsReductions: new FormControl(true, { nonNullable: true }),
      includePortfolioEnergyUse: new FormControl(true, { nonNullable: true }),
      includeStationaryEnergyUse: new FormControl(true, { nonNullable: true }),
      includeVehicleEnergyUse: new FormControl(true, { nonNullable: true }),
      includeFacilitySummaries: new FormControl(true, { nonNullable: true }),
      includeCalculationsForGraphs: new FormControl(false, { nonNullable: true }),
      includeEmissionsInTables: new FormControl(true, { nonNullable: true }),
      includePercentReductionsInTables: new FormControl(true, { nonNullable: true }),
      includePercentContributionsInTables: new FormControl(true, { nonNullable: true }),
      skipIntermediateYears: new FormControl(false, { nonNullable: true }),
      numberOfTopPerformers: new FormControl(5, { nonNullable: true })
    })
  });
  readonly name = this.form.controls.name;
  private read(): EmissionsDraft {
    const value = this.form.getRawValue();
    return { ...value, settings: { ...this.hydrated.settings, ...value.settings } };
  }
  private readonly controller = new ReportAutosaveController<EmissionsDraft>({
    key: this.context.key,
    saved: computed(() => { const report = this.context.report(); return report ? reportDraft(report) : undefined; }),
    canWrite: this.context.workspace.canWrite, hasPending: this.context.workspace.hasPending, changes: this.form.valueChanges,
    read: () => this.read(), normalize: draft => ({ ...draft, name: draft.name.trim() }),
    valid: draft => !!draft.name.trim() && [draft.baselineYear, draft.reportYear].every(year => year === null || validEmissionsYear(year)),
    hydrate: draft => { this.hydrated = draft ?? reportDraft(); this.form.reset(this.hydrated, { emitEvent: false }); },
    setEnabled: enabled => enabled ? this.form.enable({ emitEvent: false }) : this.form.disable({ emitEvent: false }),
    persist: async draft => {
      const report = this.context.report()!, key = this.context.key(), before = this.read();
      const settingsChanges = emissionsSettingsChanges(this.hydrated.settings, draft.settings);
      const saved = await this.actions.updateSetup(report.guid, {
        ...(draft.name !== this.hydrated.name ? { name: draft.name } : {}),
        ...(draft.baselineYear !== this.hydrated.baselineYear ? { baselineYear: draft.baselineYear } : {}),
        ...(draft.reportYear !== this.hydrated.reportYear ? { reportYear: draft.reportYear } : {}),
        ...(Object.keys(settingsChanges).length ? { betterClimate: settingsChanges } : {})
      });
      if (this.destroy.destroyed || key !== this.context.key() || !this.context.report()) return draft;
      const committed = reportDraft(saved), current = this.read();
      // Rebase only unchanged controls; a save acknowledgement cannot replace newer typing or toggles.
      const settings = { ...current.settings };
      for (const field of Object.keys(settings) as (keyof typeof settings)[]) {
        if (field === 'includedFacilityGroups') continue;
        if (JSON.stringify(current.settings[field]) === JSON.stringify(before.settings[field])) {
          Object.assign(settings, { [field]: committed.settings[field] });
        }
      }
      settings.includedFacilityGroups = rebaseEmissionsSelections(before.settings, current.settings, committed.settings);
      this.form.reset({
        name: current.name === before.name ? committed.name : current.name,
        baselineYear: current.baselineYear === before.baselineYear ? committed.baselineYear : current.baselineYear,
        reportYear: current.reportYear === before.reportYear ? committed.reportYear : current.reportYear,
        settings
      }, { emitEvent: false });
      this.hydrated = committed;
      return committed;
    }
  });
  readonly state = this.controller.state;
  readonly error = this.controller.error;
  readonly saving = this.controller.saving;
  readonly isDirty = this.controller.isDirty;
  readonly needsProtection = this.controller.needsProtection;
  readonly canEdit = this.controller.canEdit;
  private readonly changes = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  readonly draft = computed(() => { this.changes(); this.context.report(); this.state(); return this.read(); });
  readonly selection = computed(() => {
    const workspace = this.context.workspace;
    return resolveEmissionsSelection(workspace.account()?.guid ?? '', this.draft().settings,
      workspace.facilities(), workspace.meterGroups(), workspace.meters());
  });
  readonly setupValid = computed(() => {
    const draft = this.draft();
    return !!this.context.report() && !!draft.name.trim() && validEmissionsPeriod(draft.baselineYear, draft.reportYear)
      && !!this.selection().meters.length && !['invalid', 'error'].includes(this.state());
  });
  toggleFacility(facilityId: string, groupId?: string): void {
    if (!this.canEdit()) return;
    const control = this.form.controls.settings.controls.includedFacilityGroups;
    const selections = structuredClone(control.value);
    let facility = selections.find(item => item.facilityId === facilityId);
    if (!facility) { facility = { facilityId, include: false, groups: [] }; selections.push(facility); }
    if (groupId) {
      const group = facility.groups.find(item => item.groupId === groupId);
      if (group) group.include = !group.include;
      else facility.groups.push({ groupId, include: true });
    } else facility.include = !facility.include;
    control.setValue(selections);
  }
  flush(): Promise<boolean> { return this.controller.flush(); }
  retry(): void { this.controller.retry(); }
  discard(): void { this.controller.discard(); }
  pauseAutosave(): void { this.controller.pauseAutosave(); }
  resumeAutosave(): void { this.controller.resumeAutosave(); }
  beginDeletion(): Promise<boolean> { return this.controller.beginDeletion(); }
  cancelDeletion(): void { this.controller.cancelDeletion(); }
  completeDeletion(): void { this.controller.completeDeletion(); }
}
