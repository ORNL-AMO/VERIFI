import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { Component, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Months } from '@shared/form-data/months';
import { getAccountSavingsReportSetup } from '@data/models/idbModels/accountReport';
import { AccountSavingsReportEditor } from '../savings-report-editor.service';
import { ACCOUNT_SAVINGS_CONTENT, ACCOUNT_SAVINGS_CONTENT_PRESETS, AccountSavingsContentPreset,
  accountSavingsContentPresetChanges, matchingAccountSavingsContentPreset } from '../savings-report-content';

@Component({ selector: 'app-account-savings-setup', standalone: false, templateUrl: './savings-setup.component.html', styleUrls: ['./savings-setup.component.css'] })
export class AccountSavingsSetupComponent {
  readonly editor = inject(AccountSavingsReportEditor);
  readonly context = this.editor.context;
  readonly months = Months;
  readonly defaults = getAccountSavingsReportSetup().analysisTableColumns;
  readonly performerCounts = Array.from({ length: 11 }, (_, i) => i);
  get content() { return ACCOUNT_SAVINGS_CONTENT; }
  get presets() { return ACCOUNT_SAVINGS_CONTENT_PRESETS; }
  readonly activePreset = computed(() => matchingAccountSavingsContentPreset(this.editor.draft().settings)?.id ?? 'custom');
  readonly presetControl = new FormControl<AccountSavingsContentPreset['id'] | 'custom'>('custom', { nonNullable: true });
  readonly metrics = [
    { key: 'includePerformanceActual', label: 'Actual use' }, { key: 'includePerformanceAdjusted', label: ADJUSTED_BASELINE_USE_LABEL },
    { key: 'includePerformanceSavings', label: 'Savings (%)' }, { key: 'includePerformanceContribution', label: 'Contribution (%)' }
  ] as const;
  readonly unavailableMonth = computed(() => {
    const month = this.editor.draft().settings.endMonth;
    return month !== null && (!Number.isInteger(month) || month < 0 || month > 11);
  });
  readonly retainedYear = computed(() => this.editor.draft().settings.endYear !== null && !this.editor.years().includes(this.editor.draft().settings.endYear!));
  readonly unavailableYear = computed(() => this.editor.calendarizationState() === 'ready' && this.retainedYear());
  constructor() {
    effect(() => {
      this.presetControl.setValue(this.activePreset(), { emitEvent: false });
      if (this.editor.canEdit()) this.presetControl.enable({ emitEvent: false });
      else this.presetControl.disable({ emitEvent: false });
    });
    this.presetControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(id => {
      const preset = this.presets.find(option => option.id === id);
      if (preset && this.editor.canEdit()) this.editor.form.controls.settings.patchValue(accountSavingsContentPresetChanges(preset));
    });
    effect(() => {
      const draft = this.editor.draft().settings, controls = this.editor.form.controls.settings.controls, canEdit = this.editor.canEdit();
      const enable = (control: FormControl<boolean | number>, enabled: boolean) => {
        if (enabled && control.disabled) control.enable({ emitEvent: false });
        else if (!enabled && control.enabled) control.disable({ emitEvent: false });
      };
      for (const group of this.content) for (const row of group.rows) {
        if (row.table) enable(controls[row.table], canEdit && draft[group.flag]);
        if (row.chart) enable(controls[row.chart], canEdit && draft[group.flag]);
      }
      for (const metric of this.metrics) enable(controls[metric.key], canEdit && draft.includePerformanceResults && draft.includePerformanceResultsTable);
      enable(controls.numberOfTopPerformers, canEdit && draft.includePerformanceResults && draft.includePerformanceResultsGraph);
    });
  }
}
