import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { AccountReportSetupChanges } from '@data/account-workspace/account-report-setup.models';
import { savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { getAllYearsWithDataAccount } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { ReportAutosaveController } from '@app/v1/reports/shared/editing/report-autosave-controller';
import { AccountAnalysisEditor } from '../workbench/editing/account-report-editor.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { AccountReportActionsService } from '../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../workbench/account-report-workbench-context.service';
import { savingsDraft, SavingsDraft, savingsSettingsForm, savingsSettingsDraft } from './savings-report-settings';
import { changedReportFields, rebaseReportFields } from '@app/v1/reports/shared/editing/report-draft-fields';

@Injectable()
export class AccountSavingsReportEditor implements AccountAnalysisEditor {
  readonly context = inject(AccountReportWorkbenchContext);
  private readonly actions = inject(AccountReportActionsService);
  private readonly destroy = inject(DestroyRef);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly calendar = toSignal(this.calendarization.calendarizeBase(), { initialValue: IDLE_WORKSPACE_CALENDARIZATION });
  private hydrated = savingsDraft();

  readonly name = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] });
  readonly form = new FormGroup({ name: this.name, analysis: new FormControl<string | null>(null), settings: savingsSettingsForm() });
  private readonly controller = new ReportAutosaveController<SavingsDraft>({
    key: this.context.key,
    saved: computed(() => {
      const report = this.context.report();
      return report ? savingsDraft(report, this.context.savedAnalysisValue()) : undefined;
    }),
    canWrite: this.context.workspace.canWrite,
    hasPending: this.context.workspace.hasPending,
    changes: this.form.valueChanges,
    read: () => this.read(),
    normalize: draft => ({ ...draft, name: draft.name.trim() }),
    valid: draft => !!draft.name.trim() && (draft.settings.endMonth === null || validSavingsEndMonth(draft.settings.endMonth))
      && (draft.settings.endYear === null || validSavingsEndYear(draft.settings.endYear))
      && Number.isInteger(draft.settings.numberOfTopPerformers) && draft.settings.numberOfTopPerformers >= 0 && draft.settings.numberOfTopPerformers <= 10,
    hydrate: draft => {
      this.hydrated = draft ?? savingsDraft();
      this.form.reset(this.hydrated, { emitEvent: false });
    },
    setEnabled: enabled => {
      if (enabled && this.form.disabled) this.form.enable({ emitEvent: false });
      else if (!enabled && this.form.enabled) this.form.disable({ emitEvent: false });
    },
    persist: (draft, _saved, force) => this.persist(draft, force)
  });
  readonly state = this.controller.state;
  readonly error = this.controller.error;
  readonly saving = this.controller.saving;
  readonly isDirty = this.controller.isDirty;
  readonly needsProtection = this.controller.needsProtection;
  readonly canEdit = this.controller.canEdit;
  private readonly changes = toSignal(this.form.valueChanges);
  readonly draft = computed(() => {
    this.changes();
    this.context.report();
    this.state();
    return this.read();
  });
  readonly selectedAnalysis = computed(() => {
    const choice = this.context.analysisOptions().find(item => item.value === this.draft().analysis && !item.unavailable)?.selection;
    return choice?.scope === 'facility'
      ? this.context.workspace.facilityAnalyses().find(item => item.guid === choice.analysisGuid && item.facilityId === choice.facilityGuid)
      : this.context.workspace.accountAnalyses().find(item => item.guid === choice?.analysisGuid);
  });
  readonly calendarizationState = computed(() => this.calendar().state);
  readonly historyYears = computed(() => {
    const base = this.calendar(), account = this.context.workspace.account(), analysis = this.selectedAnalysis();
    const facilityIds = analysis && new Set('groups' in analysis ? [analysis.facilityId]
      : analysis.facilityAnalysisItems.filter(link => link.analysisItemId && link.analysisItemId !== 'skip').map(link => link.facilityId));
    const meters = facilityIds ? base.meters.filter(row => facilityIds.has(row.meter.facilityId)) : base.meters;
    return account && base.state === 'ready' && base.accountGuid === account.guid
      && base.inputFingerprint === this.calendarization.currentInputFingerprint()
      ? getAllYearsWithDataAccount([...meters], account) : [];
  });
  readonly years = computed(() => {
    const baseline = this.selectedAnalysis()?.baselineYear;
    return this.historyYears().filter(year => !Number.isInteger(baseline) || year > baseline);
  });
  readonly periodBeforeBaseline = computed(() => {
    const facility = this.context.workspace.account(), analysis = this.selectedAnalysis();
    return !!facility && !!analysis && savingsPeriodEndsBeforeBaseline(facility, analysis, this.draft().settings);
  });
  readonly setupValid = computed(() => {
    const draft = this.draft(), analysis = this.selectedAnalysis();
    return !!draft.name.trim() && !['invalid', 'error'].includes(this.state()) && !!analysis && Number.isInteger(analysis.baselineYear)
      && !this.context.needsPairRefresh() && validSavingsEndMonth(draft.settings.endMonth) && this.years().includes(draft.settings.endYear) && !this.periodBeforeBaseline();
  });

  retryCalendarization(): void { this.calendarization.retry(); }
  flush(): Promise<boolean> { return this.controller.flush(); }
  retry(): void { this.controller.retry(); }
  discard(): void { this.controller.discard(); }
  pauseAutosave(): void { this.controller.pauseAutosave(); }
  resumeAutosave(): void { this.controller.resumeAutosave(); }
  beginDeletion(): Promise<boolean> { return this.controller.beginDeletion(); }
  cancelDeletion(): void { this.controller.cancelDeletion(); }
  completeDeletion(): void { this.controller.completeDeletion(); }

  private read(): SavingsDraft {
    const { name, analysis, settings } = this.form.getRawValue();
    return { name, analysis, settings: savingsSettingsDraft(settings) };
  }

  refreshLink(): void { if (this.context.needsPairRefresh() && !this.needsProtection()) this.controller.refresh(); }

  private async persist(draft: SavingsDraft, force: boolean): Promise<SavingsDraft> {
    const report = this.context.report(), key = this.context.key(), before = this.read();
    if (!report) throw new Error('The report is no longer available.');
    const { endMonth, endYear, ...settings } = draft.settings;
    const { endMonth: _month, endYear: _year, ...previous } = this.hydrated.settings;
    const savings = changedReportFields(settings, previous);
    const select = force || draft.analysis !== this.hydrated.analysis;
    const option = this.context.analysisOptions().find(item => item.value === draft.analysis);
    if (select && draft.analysis && (!option || option.unavailable)) throw new Error('The selected analysis is no longer available. Choose another analysis or discard your changes.');
    const changes: AccountReportSetupChanges = {
      ...(draft.name !== this.hydrated.name ? { name: draft.name } : {}),
      ...(select ? { analysis: option?.selection ?? null } : {}),
      ...(endMonth !== this.hydrated.settings.endMonth ? { endMonth } : {}),
      ...(endYear !== this.hydrated.settings.endYear ? { endYear } : {}),
      ...(Object.keys(savings).length ? { savings } : {})
    };
    const saved = await this.actions.updateSetup(report.guid, changes);
    if (this.destroy.destroyed || key !== this.context.key()) return draft;
    const committed = savingsDraft(saved, this.context.savedAnalysisValue()), current = this.read();
    this.form.patchValue({
      name: current.name === before.name ? committed.name : current.name,
      analysis: current.analysis === before.analysis ? committed.analysis : current.analysis,
      settings: rebaseReportFields(current.settings, before.settings, committed.settings)
    }, { emitEvent: false });
    this.hydrated = committed;
    return committed;
  }
}
