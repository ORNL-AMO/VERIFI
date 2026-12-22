import { Component, computed, effect, inject } from '@angular/core';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { getYearsWithFullDataAccount } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { matchingPerformanceContentPreset, PERFORMANCE_CONTENT_GROUPS, PERFORMANCE_CONTENT_PRESETS, PerformanceContentPreset, performanceContentKeys, performanceContentPresetChanges } from './performance-content-options';
import { performanceFacilityCount, performancePerformerLimit } from '../performance-performers';

type ContentGroup = (typeof PERFORMANCE_CONTENT_GROUPS)[number];
type ContentRow = ContentGroup['rows'][number];

@Component({ selector: 'app-performance-setup', standalone: false,
  templateUrl: './performance-setup.component.html', styleUrls: ['./performance-setup.component.css'] })
export class PerformanceSetupComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly editor = inject(PerformanceEditor);
  readonly form = this.editor.form.controls.performance;
  readonly performerCount = new FormControl(0, { nonNullable: true });
  readonly counts = computed(() => Array.from({ length: performancePerformerLimit(this.includedFacilityCount()) + 1 }, (_, index) => index));
  // Keep these as live reads when the setup is initialized from a shared lazy bundle.
  get contentGroups(): typeof PERFORMANCE_CONTENT_GROUPS { return PERFORMANCE_CONTENT_GROUPS; }
  get contentPresets(): typeof PERFORMANCE_CONTENT_PRESETS { return PERFORMANCE_CONTENT_PRESETS; }
  private readonly linkedRows = this.contentGroups.flatMap(group => group.rows.filter(row => row.linkedChart));
  readonly combinedCharts: Partial<Record<string, FormControl<boolean>>> = Object.fromEntries(this.linkedRows.map(row =>
    [row.id, new FormControl(false, { nonNullable: true })]));
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly base = toSignal(this.calendarization.calendarizeBase(), { initialValue: IDLE_WORKSPACE_CALENDARIZATION });
  private readonly draft = toSignal(this.editor.form.valueChanges, { initialValue: this.editor.form.getRawValue() });
  private readonly current = computed(() => { this.draft(); this.context.report(); return this.editor.form.getRawValue(); });
  readonly contentPreset = computed(() => matchingPerformanceContentPreset(this.current().performance));
  readonly partialContentRows = computed(() => {
    const settings = this.current().performance;
    return Object.fromEntries(this.linkedRows.map(row => [row.id, settings[row.chart!] !== settings[row.linkedChart!]]));
  });
  readonly partialContentGroups = computed<Record<string, boolean>>(() => {
    const settings = this.current().performance;
    return Object.fromEntries(this.contentGroups.map(group => {
      const selected = group.rows.flatMap(performanceContentKeys)
        .map(key => settings[key]);
      return [group.id, selected.some(Boolean) && !selected.every(Boolean)];
    }));
  });
  constructor() {
    this.performerCount.valueChanges.pipe(takeUntilDestroyed()).subscribe(value => {
      if (this.editor.canEdit() && this.includedFacilityCount() > 0 && this.counts().includes(value)) {
        this.form.controls.numberOfTopPerformers.setValue(value);
      }
    });
    effect(() => {
      const preferred = this.current().performance.numberOfTopPerformers;
      const count = this.includedFacilityCount();
      this.performerCount.setValue(Math.min(preferred, performancePerformerLimit(count)), { emitEvent: false });
      if (this.editor.canEdit() && count > 0) this.performerCount.enable({ emitEvent: false });
      else this.performerCount.disable({ emitEvent: false });
    });
    effect(() => {
      const settings = this.current().performance, enabled = this.editor.canEdit();
      for (const row of this.linkedRows) {
        const control = this.combinedCharts[row.id]!;
        control.setValue(settings[row.chart!] || settings[row.linkedChart!], { emitEvent: false });
        if (enabled) control.enable({ emitEvent: false }); else control.disable({ emitEvent: false });
      }
    });
  }
  setContentGroup(group: ContentGroup): void {
    if (!this.editor.canEdit() || !group.rows.length) return;
    // Clicking a mixed selection includes the entire section.
    const checked = this.partialContentGroups()[group.id] || this.form.controls[group.key].value;
    const changes: ReturnType<typeof performanceContentPresetChanges> = { [group.key]: checked };
    for (const row of group.rows) {
      for (const key of performanceContentKeys(row)) changes[key] = checked;
    }
    this.form.patchValue(changes);
  }
  updateContentRow(group: ContentGroup, row: ContentRow): void {
    if (!this.editor.canEdit()) return;
    if (row.linkedChart) {
      const checked = this.partialContentRows()[row.id] || this.combinedCharts[row.id]!.value;
      this.form.patchValue({ [row.chart!]: checked, [row.linkedChart]: checked });
    }
    this.updateContentGroup(group);
  }
  updateContentGroup(group: ContentGroup): void {
    if (!this.editor.canEdit()) return;
    const settings = this.form.getRawValue();
    this.form.controls[group.key].setValue(group.rows.some(row => performanceContentKeys(row).some(key => settings[key])));
  }
  setContentPreset(preset: PerformanceContentPreset): void {
    if (this.editor.canEdit()) this.form.patchValue(performanceContentPresetChanges(preset));
  }
  readonly analysis = computed(() => {
    const choice = this.context.analysisOptions().find(option => option.value === this.current().analysis)?.selection;
    return choice?.scope === 'facility'
      ? this.context.workspace.facilityAnalyses().find(item => item.guid === choice.analysisGuid && item.facilityId === choice.facilityGuid)
      : this.context.workspace.accountAnalyses().find(item => item.guid === choice?.analysisGuid);
  });
  readonly includedFacilityCount = computed(() => {
    const available = this.context.analysisOptions().some(option => option.value === this.current().analysis && !option.unavailable);
    const workspace = this.context.workspace;
    return available && workspace.isReady() ? performanceFacilityCount(this.analysis(), workspace.account()?.guid,
      workspace.facilities(), workspace.facilityAnalyses()) : 0;
  });
  readonly water = computed(() => this.analysis()?.analysisCategory === 'water');
  private readonly projection = computed(() => {
    const base = this.base(), account = this.context.workspace.account();
    if (base.state !== 'ready' || !account) return undefined;
    return this.calendarization.project(base, { context: { kind: 'account', guid: account.guid },
      energyUnit: account.energyUnit, waterUnit: account.volumeLiquidUnit, energyIsSource: true, includeEmissions: false });
  });
  readonly periodState = computed(() => this.base().state === 'ready' ? this.projection()?.state ?? 'ready' : this.base().state);
  readonly years = computed(() => {
    const account = this.context.workspace.account(), projection = this.projection();
    return account && projection?.state === 'ready' ? getYearsWithFullDataAccount([...projection.meters], account) : [];
  });
  readonly savedYearUnavailable = computed(() => {
    const year = this.current().performance?.reportYear;
    return year != null && this.periodState() === 'ready' && !this.years().includes(year);
  });
  readonly baselineWarning = computed(() => {
    const analysis = this.analysis(), goals = this.context.workspace.account()?.sustainabilityQuestions;
    const enabled = this.water() ? goals?.waterReductionGoal : goals?.energyReductionGoal;
    const baseline = this.water() ? goals?.waterReductionBaselineYear : goals?.energyReductionBaselineYear;
    if (!analysis || !enabled || ![analysis.baselineYear, baseline].every(year =>
      typeof year === 'number' && Number.isInteger(year) && year >= 1800 && year <= 9999)) return undefined;
    return analysis.baselineYear !== baseline
      ? `Analysis baseline year (${analysis.baselineYear}) differs from your corporate ${this.water() ? 'water' : 'energy'} goal baseline year (${baseline}).`
      : undefined;
  });
  readonly fiscal = computed(() => this.context.workspace.account()?.fiscalYear === 'nonCalendarYear');
  retryPeriods(): void { this.calendarization.retry(); }
}
