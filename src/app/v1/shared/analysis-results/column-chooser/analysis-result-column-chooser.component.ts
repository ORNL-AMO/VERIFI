import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { AnalysisGroupPredictorVariable, AnalysisTableColumns } from '@data/models/analysis';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { AnalysisColumnPickerComponent } from '../column-picker/analysis-column-picker.component';
import { AnalysisColumnSection } from '../column-options/analysis-column-options.component';
import { AnalysisResultTablePeriod, AnalysisResultTableProfile, AnalysisResultsDisplayService, DEFAULT_ANALYSIS_TABLE_COLUMNS } from '../display/analysis-results-display.service';
import { AnalysisResultColumn, AnalysisResultColumnId, analysisResultColumnsForPeriod } from '../columns/analysis-result-columns';

interface AnalysisResultColumnOption {
  readonly id: AnalysisResultColumnId;
  readonly label: string;
  readonly section: AnalysisResultColumn['section'];
}

@Component({
  selector: 'app-analysis-result-column-chooser', standalone: true,
  imports: [IconComponent, AnalysisColumnPickerComponent],
  templateUrl: './analysis-result-column-chooser.component.html'
})
export class AnalysisResultColumnChooserComponent {
  readonly period = input<AnalysisResultTablePeriod>('annual');
  readonly hasBanking = input(false);
  readonly showModeled = input(true);
  readonly predictorScopeId = input('');
  readonly predictorVariables = input<readonly AnalysisGroupPredictorVariable[]>([]);
  readonly profile = input<AnalysisResultTableProfile>();
  readonly category = input<'energy' | 'water'>();
  readonly open = signal(false);
  readonly annualOptions = computed(() => this.optionsForPeriod('annual'));
  readonly monthlyOptions = computed(() => this.optionsForPeriod('monthly').filter(option => this.showModeled() || option.id !== 'modeledEnergy'));
  readonly viewOptions = computed(() => this.period() === 'annual' ? this.annualOptions() : this.monthlyOptions());
  private readonly display = inject(AnalysisResultsDisplayService);
  private readonly controls = new Map<keyof AnalysisTableColumns, FormControl<boolean>>();
  private readonly predictorControls = new Map<string, FormControl<boolean>>();
  private editingConfiguration?: string;
  private resetPredictors = false;
  private readonly predictors = computed(() => this.profile()?.predictors ?? this.predictorVariables());
  private readonly tableConfiguration = computed(() => {
    const profile = this.profile();
    if (!profile) return undefined;
    return JSON.stringify({
      table: profile.id,
      scope: profile.predictorScopeId,
      metrics: this.viewOptions().map(({ id }) => id),
      defaultMetrics: profile.defaultMetrics,
      predictors: profile.predictors.map(({ id }) => [id, profile.defaultPredictors.has(id)])
    });
  });
  private readonly closeOnConfigurationChange = effect(() => {
    if (this.open() && !this.isEditingCurrentTable()) this.closeSlideout();
  });
  readonly pickerSections = computed<readonly AnalysisColumnSection[]>(() => {
    const options = this.viewOptions().map(option => ({ ...option, control: this.control(option.id) }));
    const profile = this.profile();
    const predictors = this.predictors().map(predictor => ({ id: predictor.id, label: predictor.name,
      usedInAnalysis: this.isDefaultPredictor(predictor), control: this.predictorControl(predictor.id) }));
    return [
      ...(profile ? [
        { id: 'use', label: this.category() === 'water' ? 'Consumption' : 'Energy', options: options.filter(option => option.section === 'use') },
        { id: 'improvement', label: 'Improvement', options: options.filter(option => option.section === 'improvement') }
      ] : [{ id: 'results', label: this.period() === 'annual' ? 'Annual table' : 'Monthly table', options }]),
      ...(predictors.length ? [{ id: 'predictors', label: 'Production variables',
        hint: predictors.some(predictor => predictor.usedInAnalysis) ? 'Variables used in the analysis are selected by default.' : undefined,
        options: predictors }] : [])
    ];
  });

  openSlideout(): void {
    const profile = this.profile();
    if (!profile) this.syncPredictors();
    const columns = profile ? this.display.tableColumns(profile) : this.display.columns(this.period());
    for (const option of this.viewOptions()) this.control(option.id).setValue(columns[option.id] === true, { emitEvent: false });
    for (const control of this.predictorControls.values()) control.markAsPristine();
    for (const predictor of columns.predictors) {
      this.predictorControl(predictor.predictor.id).setValue(predictor.display, { emitEvent: false });
    }
    this.editingConfiguration = this.tableConfiguration();
    this.resetPredictors = false;
    this.open.set(true);
  }
  closeSlideout(): void { this.open.set(false); }
  apply(): void {
    if (!this.isEditingCurrentTable()) {
      this.closeSlideout();
      return;
    }
    const columns = Object.fromEntries(this.viewOptions().map(option => [option.id, this.control(option.id).value]));
    const profile = this.profile();
    if (profile) {
      const changes: Record<string, boolean | null> = {};
      for (const { id } of profile.predictors) {
        const control = this.predictorControl(id);
        if (control.dirty) changes[id] = control.value;
        else if (this.resetPredictors) changes[id] = null;
      }
      this.display.applyTableColumns(profile, columns, changes);
    } else {
      this.display.setColumns(this.period(), columns);
      const scopeId = this.predictorScopeId();
      if (scopeId) {
        const predictors = Object.fromEntries(this.predictors().map(predictor => [predictor.id, this.predictorControl(predictor.id).value]));
        this.display.setPredictorVisibility(this.period(), scopeId, predictors);
      }
    }
    this.closeSlideout();
  }
  showAll(): void { this.setAll(true); }
  hideAll(): void { this.setAll(false); }
  useDefaults(): void {
    const profile = this.profile();
    this.resetPredictors = true;
    for (const option of this.viewOptions()) {
      const value = profile ? profile.defaultMetrics.includes(option.id) : DEFAULT_ANALYSIS_TABLE_COLUMNS[option.id] === true;
      this.control(option.id).setValue(value, { emitEvent: false });
    }
    for (const predictor of this.predictors()) {
      const control = this.predictorControl(predictor.id);
      control.setValue(this.isDefaultPredictor(predictor), { emitEvent: false });
      control.markAsPristine();
    }
  }
  control(column: keyof AnalysisTableColumns): FormControl<boolean> {
    let control = this.controls.get(column);
    if (!control) { control = new FormControl(false, { nonNullable: true }); this.controls.set(column, control); }
    return control;
  }
  predictorControl(predictorId: string): FormControl<boolean> {
    let control = this.predictorControls.get(predictorId);
    if (!control) { control = new FormControl(false, { nonNullable: true }); this.predictorControls.set(predictorId, control); }
    return control;
  }
  private optionsForPeriod(period: AnalysisResultTablePeriod): readonly AnalysisResultColumnOption[] {
    return analysisResultColumnsForPeriod(period, this.hasBanking()).map(column => ({
      id: column.id, label: column.selectionLabel ?? column.label, section: column.section
    }));
  }
  private isDefaultPredictor(predictor: AnalysisGroupPredictorVariable): boolean {
    return this.profile()?.defaultPredictors.has(predictor.id) ?? predictor.productionInAnalysis;
  }
  private isEditingCurrentTable(): boolean {
    return this.editingConfiguration === this.tableConfiguration();
  }
  private setAll(visible: boolean): void {
    for (const option of this.viewOptions()) this.control(option.id).setValue(visible, { emitEvent: false });
    for (const predictor of this.predictors()) {
      const control = this.predictorControl(predictor.id);
      control.setValue(visible, { emitEvent: false });
      control.markAsDirty();
    }
  }
  private syncPredictors(): void {
    const scopeId = this.predictorScopeId();
    if (scopeId) this.display.syncPredictors(this.period(), scopeId, this.predictorVariables());
  }
}
