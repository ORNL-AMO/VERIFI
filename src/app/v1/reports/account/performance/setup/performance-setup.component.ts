import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { getYearsWithFullDataAccount } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { matchingPerformanceContentPreset, PERFORMANCE_CONTENT_GROUPS, PERFORMANCE_CONTENT_PRESETS, PerformanceContentPreset, performanceContentPresetChanges } from './performance-content-options';

type ContentGroup = (typeof PERFORMANCE_CONTENT_GROUPS)[number];

@Component({ selector: 'app-performance-setup', standalone: false,
  templateUrl: './performance-setup.component.html', styleUrls: ['./performance-setup.component.css'] })
export class PerformanceSetupComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly editor = inject(PerformanceEditor);
  readonly form = this.editor.form.controls.performance;
  readonly counts = Array.from({ length: 11 }, (_, index) => index);
  readonly contentGroups = PERFORMANCE_CONTENT_GROUPS;
  readonly contentPresets = PERFORMANCE_CONTENT_PRESETS;
  readonly metrics = [
    { key: 'includeActual', label: 'Actual' }, { key: 'includeAdjusted', label: 'Adjusted' },
    { key: 'includeSavings', label: 'Savings' }, { key: 'includeContribution', label: 'Contribution' }
  ] as const;
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly base = toSignal(this.calendarization.calendarizeBase(), { initialValue: IDLE_WORKSPACE_CALENDARIZATION });
  private readonly draft = toSignal(this.editor.form.valueChanges, { initialValue: this.editor.form.getRawValue() });
  private readonly current = computed(() => { this.draft(); this.context.report(); return this.editor.form.getRawValue(); });
  readonly contentPreset = computed(() => matchingPerformanceContentPreset(this.current().performance));
  readonly partialContentGroups = computed<Record<string, boolean>>(() => {
    const settings = this.current().performance;
    return Object.fromEntries(this.contentGroups.map(group => {
      const selected = group.rows.flatMap(row => [row.table, row.chart].filter(key => key !== undefined))
        .map(key => settings[key]);
      return [group.id, selected.some(Boolean) && !selected.every(Boolean)];
    }));
  });
  setContentGroup(group: ContentGroup): void {
    if (!this.editor.canEdit() || !group.rows.length) return;
    // Clicking a mixed selection includes the entire section.
    const checked = this.partialContentGroups()[group.id] || this.form.controls[group.key].value;
    const changes: ReturnType<typeof performanceContentPresetChanges> = { [group.key]: checked };
    for (const row of group.rows) {
      if (row.table) changes[row.table] = checked;
      if (row.chart) changes[row.chart] = checked;
    }
    this.form.patchValue(changes);
  }
  updateContentGroup(group: ContentGroup): void {
    if (!this.editor.canEdit()) return;
    const settings = this.form.getRawValue();
    this.form.controls[group.key].setValue(group.rows.some(row =>
      (row.table && settings[row.table]) || (row.chart && settings[row.chart])));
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
    return enabled && analysis?.baselineYear !== baseline;
  });
  readonly fiscal = computed(() => this.context.workspace.account()?.fiscalYear === 'nonCalendarYear');
  retryPeriods(): void { this.calendarization.retry(); }
}
