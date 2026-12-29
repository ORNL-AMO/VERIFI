import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { Component, computed, effect, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormRecord } from '@angular/forms';
import { AnalysisGroupPredictorVariable, AnalysisTableColumns } from '@data/models/analysis';
import { AnalysisColumnSection } from '@app/v1/shared/analysis-results/column-options/analysis-column-options.component';
import { ANALYSIS_RESULT_COLUMNS, AnalysisResultColumnId } from '@app/v1/shared/analysis-results/columns/analysis-result-columns';
import { SavingsColumnControls, savingsPredictorSelections } from '../savings-columns';

const ADJUSTMENT_COLUMNS = [
  { id: 'adjusted', label: ADJUSTED_BASELINE_USE_LABEL },
  { id: 'baselineAdjustmentForNormalization', label: 'Baseline adjustment for normalization' },
  { id: 'baselineAdjustmentForOther', label: 'Baseline adjustment for other' },
  { id: 'baselineAdjustment', label: 'Baseline adjustment' }
] as const satisfies readonly { id: AnalysisResultColumnId; label: string }[];

const IMPROVEMENT_COLUMNS = [
  { id: 'SEnPI', label: 'SEnPI' },
  { id: 'bankedSavings', label: 'Banked Savings' },
  { id: 'savingsUnbanked', label: 'Unbanked Savings' },
  { id: 'savings', label: 'Savings' },
  { id: 'rollingSavings', label: 'Rolling Savings' },
  { id: 'rolling12MonthImprovement', label: 'Rolling 12-Month Improvement' },
  { id: 'totalSavingsPercentImprovement', label: 'Total Savings % Improvement' },
  { id: 'annualSavingsPercentImprovement', label: 'Annual Savings % Improvement' },
  { id: 'cummulativeSavings', label: 'Cumulative Savings' },
  { id: 'newSavings', label: 'New Savings' }
] as const satisfies readonly { id: AnalysisResultColumnId; label: string }[];

@Component({ selector: 'app-savings-column-options', standalone: false, templateUrl: './savings-column-options.component.html' })
export class SavingsColumnOptionsComponent {
  readonly columns = input.required<SavingsColumnControls>();
  readonly draft = input.required<AnalysisTableColumns>();
  readonly defaults = input.required<AnalysisTableColumns>();
  readonly variables = input<readonly AnalysisGroupPredictorVariable[]>([]);
  readonly showProductionVariables = input(true);
  readonly defaultsLabel = input('Use Default Columns');
  readonly canEdit = input.required<boolean>();
  readonly category = input<'energy' | 'water'>('energy');
  private readonly predictorControls = new FormRecord<FormControl<boolean>>({});
  private readonly predictorOptions = signal<AnalysisColumnSection['options']>([]);
  private readonly choices = computed(() => savingsPredictorSelections(this.variables(), this.draft()));
  readonly sections = computed<readonly AnalysisColumnSection[]>(() => {
    const controls = this.columns().controls, water = this.category() === 'water';
    return [
      { id: 'use', label: water ? 'Consumption Columns' : 'Energy Columns',
        options: [{ id: 'actualEnergy', label: water ? 'Actual Consumption' : 'Actual Use', control: controls.actualEnergy },
          ...ADJUSTMENT_COLUMNS.map(column => ({ ...column, control: controls[column.id] }))] },
      { id: 'improvement', label: 'Incremental Improvement',
        options: IMPROVEMENT_COLUMNS.map(column => ({ ...column, control: controls[column.id] })) },
      ...(this.showProductionVariables() ? [{ id: 'predictors', label: 'Production Variables', options: this.predictorOptions() }] : [])
    ];
  });
  constructor() {
    effect(() => {
      const choices = this.choices(), form = this.predictorControls, ids = new Set(choices.map(item => item.predictor.id));
      for (const id of Object.keys(form.controls)) if (!ids.has(id)) form.removeControl(id, { emitEvent: false });
      this.predictorOptions.set(choices.map(({ predictor, display, usedInAnalysis }) => {
        const id = predictor.id;
        if (form.controls[id]) form.controls[id].setValue(display, { emitEvent: false });
        else form.addControl(id, new FormControl(display, { nonNullable: true }), { emitEvent: false });
        return { id, label: predictor.unit ? predictor.name + ' (' + predictor.unit + ')' : predictor.name, usedInAnalysis, control: form.controls[id] };
      }));
      if (this.canEdit()) form.enable({ emitEvent: false });
      else form.disable({ emitEvent: false });
    });
    this.predictorControls.valueChanges.pipe(takeUntilDestroyed()).subscribe(values => this.updatePredictors(values));
    effect(onCleanup => {
      const form = this.columns();
      const subscription = form.valueChanges.subscribe(() => {
        const controls = form.controls;
        controls.energy.setValue(ANALYSIS_RESULT_COLUMNS.some(column => column.section === 'use' && controls[column.id].value), { emitEvent: false });
        controls.incrementalImprovement.setValue(ANALYSIS_RESULT_COLUMNS.some(column => column.section === 'improvement' && controls[column.id].value), { emitEvent: false });
      });
      onCleanup(() => subscription.unsubscribe());
    });
  }

  setVisibility(visible: boolean, section?: string): void {
    if (!this.canEdit()) return;
    const columns = this.columns();
    for (const group of this.sections()) {
      if (section && group.id !== section) continue;
      if (group.id === 'predictors') {
        this.updatePredictors(Object.fromEntries(this.choices().map(item => [item.predictor.id, visible])), false);
      } else {
        for (const option of group.options) option.control.setValue(visible, { emitEvent: false });
      }
    }
    columns.updateValueAndValidity();
  }

  reset(): void {
    if (!this.canEdit()) return;
    if (!this.showProductionVariables()) {
      const { predictors: _predictors, productionVariables: _production, predictorGroupId: _group, ...columns } = this.defaults();
      this.columns().patchValue(columns);
      return;
    }
    const predictors = this.choices().map(item => ({ ...item, display: item.usedInAnalysis }));
    this.columns().patchValue({ ...this.defaults(), predictors, productionVariables: predictors.some(item => item.display) });
  }

  private updatePredictors(values: Partial<Record<string, boolean>>, emitEvent = true): void {
    const predictors = this.choices().map(item => ({ ...item, display: values[item.predictor.id] ?? item.display }));
    this.columns().patchValue({ predictors, productionVariables: predictors.some(item => item.display) }, { emitEvent });
  }
}
