import { Injectable, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { PerformanceReportSetup } from '@data/models/overview-report';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { AccountReportSetupChanges } from '@data/account-workspace/account-report-setup.models';
import { accountAnalysisReportMeterInputs, performanceReportYearRange } from '@domain/reports/analysis-report-inputs';
import { ReportAutosaveController } from '@app/v1/reports/shared/editing/report-autosave-controller';
import { AccountReportActionsService } from '../../account-report-actions.service';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { performanceFacilityIds } from '../performance-performers';

export interface PerformanceDraft extends Required<Omit<PerformanceReportSetup, 'analysisItemId'>> { reportYear: number | null; }
interface PerformanceReportDraft { name: string; analysis: string | null; performance: PerformanceDraft; }
export function performanceDraft(report?: IdbAccountReport): PerformanceDraft {
  const setup = report?.performanceReportSetup;
  const facilityGraphs = (setup?.includeFacilitySavingsChart ?? setup?.includeSavings ?? true)
    || (setup?.includeFacilityContributionChart ?? setup?.includeContribution ?? true);
  const groupGraphs = (setup?.includeGroupSavingsChart ?? setup?.includeSavings ?? true)
    || (setup?.includeGroupContributionChart ?? setup?.includeContribution ?? true);
  return { reportYear: report?.reportYear ?? null,
    includeOverview: setup?.includeOverview ?? true,
    includeOverviewMetrics: setup?.includeOverviewMetrics ?? true,
    includeOverviewContributions: setup?.includeOverviewContributions
      ?? ((setup?.includeOverviewWaterfall ?? true) || (setup?.includeOverviewRankedChart ?? true)),
    includeOverviewWaterfall: setup?.includeOverviewWaterfall ?? true,
    includeOverviewRankedChart: setup?.includeOverviewRankedChart ?? true,
    includeUtilityTable: setup?.includeUtilityTable ?? true,
    includeUtilityActualTable: setup?.includeUtilityActualTable ?? ((setup?.includeUtilityTable ?? true) && (setup?.includeActual ?? false)),
    includeUtilityAdjustedTable: setup?.includeUtilityAdjustedTable ?? ((setup?.includeUtilityTable ?? true) && (setup?.includeAdjusted ?? true)),
    includeUtilitySavingsTable: setup?.includeUtilitySavingsTable ?? ((setup?.includeUtilityTable ?? true) && (setup?.includeSavings ?? true)),
    includeUtilityContributionTable: setup?.includeUtilityContributionTable ?? ((setup?.includeUtilityTable ?? true) && (setup?.includeContribution ?? true)),
    includeUtilitySavingsChart: setup?.includeUtilitySavingsChart ?? setup?.includeSavings ?? true,
    includeUtilityContributionChart: setup?.includeUtilityContributionChart ?? setup?.includeContribution ?? true,
    includeFacilityTable: setup?.includeFacilityTable ?? true,
    includeFacilityActualTable: setup?.includeFacilityActualTable ?? setup?.includeFacilityTable ?? true,
    includeFacilityAdjustedTable: setup?.includeFacilityAdjustedTable ?? setup?.includeFacilityTable ?? true,
    includeFacilitySavingsChart: setup?.includeFacilitySavingsChart ?? setup?.includeSavings ?? true,
    includeFacilityContributionChart: setup?.includeFacilityContributionChart ?? setup?.includeContribution ?? true,
    includeFacilityRankings: setup?.includeFacilityRankings ?? setup?.includeTopPerformersTable ?? true,
    includeFacilityHeatmap: setup?.includeFacilityHeatmap ?? facilityGraphs,
    includeFacilitySavingsHeatmap: setup?.includeFacilitySavingsHeatmap ?? setup?.includeFacilityHeatmap ?? facilityGraphs,
    includeFacilityContributionHeatmap: setup?.includeFacilityContributionHeatmap ?? setup?.includeFacilityHeatmap ?? facilityGraphs,
    includeFacilityFocusedTrend: setup?.includeFacilityFocusedTrend ?? facilityGraphs,
    includeGroupTable: setup?.includeGroupTable ?? true,
    includeGroupActualTable: setup?.includeGroupActualTable ?? ((setup?.includeGroupTable ?? true) && (setup?.includeActual ?? false)),
    includeGroupAdjustedTable: setup?.includeGroupAdjustedTable ?? ((setup?.includeGroupTable ?? true) && (setup?.includeAdjusted ?? true)),
    includeGroupSavingsTable: setup?.includeGroupSavingsTable ?? ((setup?.includeGroupTable ?? true) && (setup?.includeSavings ?? true)),
    includeGroupContributionTable: setup?.includeGroupContributionTable ?? ((setup?.includeGroupTable ?? true) && (setup?.includeContribution ?? true)),
    includeGroupSavingsChart: setup?.includeGroupSavingsChart ?? setup?.includeSavings ?? true,
    includeGroupContributionChart: setup?.includeGroupContributionChart ?? setup?.includeContribution ?? true,
    includeGroupRankings: setup?.includeGroupRankings ?? setup?.includeTopPerformersTable ?? true,
    includeGroupBreakdown: setup?.includeGroupBreakdown ?? groupGraphs,
    includeGroupRankedChart: setup?.includeGroupRankedChart ?? groupGraphs,
    includeFacilityPerformanceDetails: setup?.includeFacilityPerformanceDetails ?? true,
    includeUtilityPerformanceDetails: setup?.includeUtilityPerformanceDetails ?? true,
    includeGroupPerformanceDetails: setup?.includeGroupPerformanceDetails ?? false,
    groupPerformanceByYear: setup?.groupPerformanceByYear ?? false,
    includeTopPerformersTable: setup?.includeTopPerformersTable ?? true,
    numberOfTopPerformers: setup?.numberOfTopPerformers ?? 5,
    includeActual: setup?.includeActual ?? false, includeAdjusted: setup?.includeAdjusted ?? true,
    includeContribution: setup?.includeContribution ?? true, includeSavings: setup?.includeSavings ?? true };
}

@Injectable()
export class PerformanceEditor {
  private readonly context = inject(AccountReportWorkbenchContext);
  private readonly actions = inject(AccountReportActionsService);
  private hydrated: PerformanceReportDraft = { name: '', analysis: null, performance: performanceDraft() };
  private readonly draftRevision = signal(0);
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    analysis: new FormControl<string | null>(null),
    performance: new FormGroup({
      reportYear: new FormControl<number | null>(null),
      includeOverview: new FormControl(true, { nonNullable: true }),
      includeOverviewMetrics: new FormControl(true, { nonNullable: true }),
      includeOverviewContributions: new FormControl(true, { nonNullable: true }),
      includeOverviewWaterfall: new FormControl(true, { nonNullable: true }),
      includeOverviewRankedChart: new FormControl(true, { nonNullable: true }),
      includeUtilityTable: new FormControl(true, { nonNullable: true }),
      includeUtilityActualTable: new FormControl(false, { nonNullable: true }),
      includeUtilityAdjustedTable: new FormControl(true, { nonNullable: true }),
      includeUtilitySavingsTable: new FormControl(true, { nonNullable: true }),
      includeUtilityContributionTable: new FormControl(true, { nonNullable: true }),
      includeUtilitySavingsChart: new FormControl(true, { nonNullable: true }),
      includeUtilityContributionChart: new FormControl(true, { nonNullable: true }),
      includeFacilityTable: new FormControl(true, { nonNullable: true }),
      includeFacilityActualTable: new FormControl(true, { nonNullable: true }),
      includeFacilityAdjustedTable: new FormControl(true, { nonNullable: true }),
      includeFacilitySavingsChart: new FormControl(true, { nonNullable: true }),
      includeFacilityContributionChart: new FormControl(true, { nonNullable: true }),
      includeFacilityRankings: new FormControl(true, { nonNullable: true }),
      includeFacilityHeatmap: new FormControl(true, { nonNullable: true }),
      includeFacilitySavingsHeatmap: new FormControl(true, { nonNullable: true }),
      includeFacilityContributionHeatmap: new FormControl(true, { nonNullable: true }),
      includeFacilityFocusedTrend: new FormControl(true, { nonNullable: true }),
      includeGroupTable: new FormControl(true, { nonNullable: true }),
      includeGroupActualTable: new FormControl(false, { nonNullable: true }),
      includeGroupAdjustedTable: new FormControl(true, { nonNullable: true }),
      includeGroupSavingsTable: new FormControl(true, { nonNullable: true }),
      includeGroupContributionTable: new FormControl(true, { nonNullable: true }),
      includeGroupSavingsChart: new FormControl(true, { nonNullable: true }),
      includeGroupContributionChart: new FormControl(true, { nonNullable: true }),
      includeGroupRankings: new FormControl(true, { nonNullable: true }),
      includeGroupBreakdown: new FormControl(true, { nonNullable: true }),
      includeGroupRankedChart: new FormControl(true, { nonNullable: true }),
      includeFacilityPerformanceDetails: new FormControl(true, { nonNullable: true }),
      includeUtilityPerformanceDetails: new FormControl(true, { nonNullable: true }),
      includeGroupPerformanceDetails: new FormControl(false, { nonNullable: true }),
      groupPerformanceByYear: new FormControl(false, { nonNullable: true }),
      includeTopPerformersTable: new FormControl(true, { nonNullable: true }),
      numberOfTopPerformers: new FormControl(5, { nonNullable: true }),
      includeActual: new FormControl(false, { nonNullable: true }),
      includeAdjusted: new FormControl(true, { nonNullable: true }),
      includeContribution: new FormControl(true, { nonNullable: true }),
      includeSavings: new FormControl(true, { nonNullable: true })
    })
  });
  readonly name = this.form.controls.name;
  readonly controller = new ReportAutosaveController<PerformanceReportDraft>({
    key: this.context.key,
    saved: computed(() => { const report = this.context.report(); return report ? { name: report.name, analysis: this.context.savedAnalysisValue(), performance: performanceDraft(report) } : undefined; }),
    canWrite: this.context.workspace.canWrite, hasPending: this.context.workspace.hasPending, changes: this.form.valueChanges,
    read: () => ({ name: this.form.controls.name.value, analysis: this.form.controls.analysis.value,
      performance: this.form.controls.performance.getRawValue() }),
    normalize: draft => ({ ...draft, name: draft.name.trim() }),
    valid: draft => !!draft.name.trim() && validPerformanceDraft(draft.performance),
    hydrate: draft => {
      this.hydrated = draft ?? { name: '', analysis: null, performance: performanceDraft() };
      this.form.reset(this.hydrated, { emitEvent: false });
      this.draftRevision.update(revision => revision + 1);
    },
    setEnabled: enabled => enabled ? this.form.enable({ emitEvent: false }) : this.form.disable({ emitEvent: false }),
    persist: async (draft, _saved, force) => {
      const key = this.context.key();
      const submittedRawName = this.form.controls.name.value;
      // Only explicit field edits become commands; an unrelated committed refresh must not rewrite a saved link.
      const changes: { name?: string; analysis?: AccountReportSetupChanges['analysis']; reportYear?: number | null; performance?: AccountReportSetupChanges['performance'] } = {};
      if (draft.name !== this.hydrated.name) changes.name = draft.name;
      if (force || draft.analysis !== this.hydrated.analysis) {
        const option = this.context.analysisOptions().find(item => item.value === draft.analysis);
        if (draft.analysis && (!option || option.unavailable)) throw new Error('The selected analysis is no longer available. Choose another analysis or discard your changes.');
        changes.analysis = option?.selection ?? null;
      }
      const options: AccountReportSetupChanges['performance'] = {};
      for (const [field, value] of Object.entries(draft.performance)) {
        if (value === this.hydrated.performance[field]) continue;
        if (field === 'reportYear') changes.reportYear = value as number | null;
        else options[field] = value;
      }
      if (Object.keys(options).length) changes.performance = options;
      const saved = await this.actions.updateSetup(this.context.guid(), changes);
      if (key !== this.context.key()) return draft;
      let analysis = draft.analysis;
      // Refresh untouched controls without replacing newer input typed during this save.
      if (changes.analysis === undefined && this.form.controls.analysis.value === draft.analysis) {
        analysis = this.context.savedAnalysisValue();
        this.form.controls.analysis.setValue(analysis, { emitEvent: false });
        this.hydrated = { ...this.hydrated, analysis };
      }
      if (changes.name === undefined && this.form.controls.name.value === submittedRawName) {
        this.form.controls.name.setValue(saved.name, { emitEvent: false });
      }
      // Advance submitted fields even if newer raw edits are waiting behind this save.
      const committedPerformance = performanceDraft(saved);
      for (const [field, value] of Object.entries(committedPerformance)) {
        const control = this.form.controls.performance.controls[field];
        if (control.value === draft.performance[field]) control.setValue(value, { emitEvent: false });
      }
      this.hydrated = { name: saved.name,
        analysis: changes.analysis !== undefined ? draft.analysis : this.hydrated.analysis,
        performance: committedPerformance };
      this.draftRevision.update(revision => revision + 1);
      return { name: saved.name, analysis, performance: committedPerformance };
    }
  });
  readonly state = this.controller.state;
  readonly error = this.controller.error;
  readonly saving = this.controller.saving;
  readonly isDirty = this.controller.isDirty;
  readonly needsProtection = this.controller.needsProtection;
  readonly canEdit = this.controller.canEdit;
  private readonly draftChanges = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  readonly draft = computed(() => {
    this.draftChanges();
    // Hydration and save reconciliation update controls without triggering autosave.
    this.draftRevision();
    return this.form.getRawValue();
  });
  readonly analysis = computed(() => {
    const token = this.draft().analysis;
    const choice = this.context.analysisOptions().find(option => option.value === token && !option.unavailable)?.selection;
    if (!choice) return undefined;
    const workspace = this.context.workspace;
    return choice.scope === 'facility'
      ? workspace.facilityAnalyses().find(item => item.guid === choice.analysisGuid && item.facilityId === choice.facilityGuid)
      : workspace.accountAnalyses().find(item => item.guid === choice.analysisGuid);
  });
  readonly facilityIds = computed(() => {
    const workspace = this.context.workspace;
    return performanceFacilityIds(this.analysis(), workspace.account()?.guid, workspace.facilities(), workspace.facilityAnalyses());
  });
  private readonly meterInputs = computed(() => {
    const workspace = this.context.workspace;
    const account = workspace.account(), facilityIds = this.facilityIds();
    if (!account || !facilityIds.size) return undefined;
    return accountAnalysisReportMeterInputs({ meters: workspace.meters(), meterData: workspace.meterData() }, account.guid, facilityIds);
  });
  readonly meterIds = computed(() => new Set(this.meterInputs()?.meters.map(meter => meter.guid)));
  readonly yearRange = computed(() => {
    const analysis = this.analysis(), meterInputs = this.meterInputs();
    return analysis && meterInputs ? performanceReportYearRange(analysis.baselineYear, meterInputs.meterData) : undefined;
  });
  readonly setupValid = computed(() => {
    const state = this.state(), report = this.context.report(), draft = this.draft();
    if (!report || !draft.name.trim() || state === 'invalid' || state === 'error') return false;
    if (this.context.findings().some(item => item.code === 'report.configuration.invalid' || item.code === 'report.dates.invalid')) return false;
    const range = this.yearRange(), year = draft.performance.reportYear;
    return !!range && !this.context.needsPairRefresh() && validPerformanceDraft(draft.performance)
      && year !== null && year >= range.start && year <= range.end;
  });
  flush(): Promise<boolean> { return this.controller.flush(); }
  retry(): void { this.controller.retry(); }
  discard(): void { this.controller.discard(); }
  pauseAutosave(): void { this.controller.pauseAutosave(); }
  resumeAutosave(): void { this.controller.resumeAutosave(); }
  beginDeletion(): Promise<boolean> { return this.controller.beginDeletion(); }
  cancelDeletion(): void { this.controller.cancelDeletion(); }
  completeDeletion(): void { this.controller.completeDeletion(); }
  refreshLink(): void { if (this.context.needsPairRefresh() && !this.needsProtection()) this.controller.refresh(); }
}

function validPerformanceDraft(draft: PerformanceDraft): boolean {
  return (draft.reportYear === null || (Number.isInteger(draft.reportYear) && draft.reportYear >= 1800 && draft.reportYear <= 9999))
    && Number.isInteger(draft.numberOfTopPerformers) && draft.numberOfTopPerformers >= 0 && draft.numberOfTopPerformers <= 10;
}
