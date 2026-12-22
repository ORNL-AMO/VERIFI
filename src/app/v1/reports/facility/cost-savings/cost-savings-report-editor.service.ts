import { costSavingsAnalysisEligible, costSavingsRatesComplete, validCostSavingsRate } from '@domain/reports/cost-savings-report';
import { costSavingsSettingsChanges } from './cost-savings-report-settings';
import { DestroyRef, Injectable, computed, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { FacilityReportSetupChanges } from '@data/account-workspace/facility-report-setup.models';
import { savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { getAllYearsWithData } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { ReportAutosaveController } from '@app/v1/reports/shared/editing/report-autosave-controller';
import { ReportEditor } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { FacilityReportActionsService } from '../facility-report-actions.service';
import { FacilityReportWorkbenchContext } from '../workbench/facility-report-workbench-context.service';
import { costSavingsDraft, CostSavingsDraft, costSavingsSettingsDraft, costSavingsSettingsForm } from './cost-savings-report-settings';
import { rebaseReportFields } from '@app/v1/reports/shared/editing/report-draft-fields';

@Injectable()
export class CostSavingsReportEditor implements ReportEditor {
  private readonly context = inject(FacilityReportWorkbenchContext);
  private readonly actions = inject(FacilityReportActionsService);
  private readonly destroy = inject(DestroyRef);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly calendar = toSignal(this.calendarization.calendarizeBase(), { initialValue: IDLE_WORKSPACE_CALENDARIZATION });
  private hydrated = costSavingsDraft();

  readonly name = new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] });
  readonly form = new FormGroup({ name: this.name, analysis: new FormControl<string | null>(null), settings: costSavingsSettingsForm() });
  private readonly controller = new ReportAutosaveController<CostSavingsDraft>({
    key: this.context.key,
    saved: computed(() => {
      const report = this.context.report();
      return report ? costSavingsDraft(report) : undefined;
    }),
    canWrite: this.context.workspace.canWrite,
    hasPending: this.context.workspace.hasPending,
    changes: this.form.valueChanges,
    read: () => this.read(),
    normalize: draft => ({ ...draft, name: draft.name.trim() }),
    valid: draft => !!draft.name.trim() && (draft.settings.endMonth === null || validSavingsEndMonth(draft.settings.endMonth))
      && (draft.settings.endYear === null || validSavingsEndYear(draft.settings.endYear))
      && Object.values(draft.settings.unitCostTable).every(cells => Object.values(cells).every(rate => rate === null || validCostSavingsRate(rate))),
    hydrate: draft => {
      this.hydrated = draft ?? costSavingsDraft();
      this.form.reset(this.hydrated, { emitEvent: false });
    },
    setEnabled: enabled => {
      if (enabled && this.form.disabled) this.form.enable({ emitEvent: false });
      else if (!enabled && this.form.enabled) this.form.disable({ emitEvent: false });
    },
    persist: draft => this.persist(draft)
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
    const guid = this.draft().analysis, facility = this.context.facility();
    return this.context.workspace.facilityAnalyses().find(item => item.guid === guid && item.facilityId === facility?.guid
      && item.accountId === facility?.accountId && costSavingsAnalysisEligible(item));
  });
  readonly calendarizationState = computed(() => this.calendar().state);
  readonly historyYears = computed(() => {
    const base = this.calendar(), facility = this.context.facility();
    return facility && base.state === 'ready' && base.accountGuid === facility.accountId
      ? getAllYearsWithData([...base.meters], facility) : [];
  });
  readonly years = computed(() => {
    const baseline = this.selectedAnalysis()?.baselineYear;
    return this.historyYears().filter(year => !Number.isInteger(baseline) || year >= baseline);
  });
  readonly periodBeforeBaseline = computed(() => {
    const facility = this.context.facility(), analysis = this.selectedAnalysis();
    return !!facility && !!analysis && savingsPeriodEndsBeforeBaseline(facility, analysis, this.draft().settings);
  });
  readonly setupValid = computed(() => {
    const draft = this.draft(), analysis = this.selectedAnalysis();
    return !!draft.name.trim() && !['invalid', 'error'].includes(this.state()) && !!analysis && Number.isInteger(analysis.baselineYear)
      && validSavingsEndMonth(draft.settings.endMonth) && this.years().includes(draft.settings.endYear) && !this.periodBeforeBaseline()
      && costSavingsRatesComplete(analysis, draft.settings);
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

  private read(): CostSavingsDraft {
    const { name, analysis, settings } = this.form.getRawValue();
    return { name, analysis, settings: costSavingsSettingsDraft(settings) };
  }

  private async persist(draft: CostSavingsDraft): Promise<CostSavingsDraft> {
    const report = this.context.report(), key = this.context.key(), before = this.read();
    if (!report) throw new Error('The report is no longer available.');
    const settings = costSavingsSettingsChanges(draft.settings, this.hydrated.settings, report.costSavingsReportSettings);
    const changes: FacilityReportSetupChanges = {
      ...(draft.name !== this.hydrated.name ? { name: draft.name } : {}),
      ...(draft.analysis !== this.hydrated.analysis ? { analysisItemId: draft.analysis } : {}),
      ...(Object.keys(settings).length ? { costSavingsReportSettings: settings } : {})
    };
    const saved = await this.actions.updateSetup(report.facilityId, report.guid, changes);
    if (this.destroy.destroyed || key !== this.context.key()) return draft;
    const committed = costSavingsDraft(saved), current = this.read();
    const settingsDraft = rebaseReportFields(current.settings, before.settings, committed.settings);
    for (const field of ['unitCostTable', 'calendarizedMetersActualCost'] as const) {
      if (current.analysis !== before.analysis) { settingsDraft[field] = current.settings[field]; continue; }
      const merged = structuredClone(committed.settings[field] ?? {});
      for (const [year, cells] of Object.entries(current.settings[field] ?? {})) {
        for (const [group, value] of Object.entries(cells)) {
          if (value !== before.settings[field]?.[year]?.[group]) { merged[year] ??= {}; merged[year][group] = value; }
        }
      }
      settingsDraft[field] = merged;
    }
    this.form.patchValue({
      name: current.name === before.name ? committed.name : current.name,
      analysis: current.analysis === before.analysis ? committed.analysis : current.analysis,
      settings: settingsDraft
    }, { emitEvent: false });
    this.hydrated = committed;
    return committed;
  }
}
