import { Component, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import { getSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { validSavingsEndMonth } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { Months } from '@shared/form-data/months';
import { AnalysisInventoryWorkspaceService } from '@app/v1/analysis/inventory/analysis-inventory-workspace.service';
import { AnalysisInventoryResultsService } from '@app/v1/analysis/inventory/analysis-inventory-results.service';
import { analysisOutcomeDisplay } from '@app/v1/shared/analysis-results/analysis-outcome-summary';
import { reportAnalysisSelectionCard } from '@app/v1/reports/shared/analysis-selection/report-analysis-selection.models';
import { REPORT_ANALYSIS_ORIGIN_QUERY } from '@app/v1/reports/shared/analysis-inspection/report-analysis-origin';
import { ReportAnalysisInspectionController } from '@app/v1/reports/shared/analysis-inspection/report-analysis-inspection-controller';
import { savingsPredictorSelections } from '@app/v1/reports/shared/savings/savings-columns';
import { FacilitySavingsReportService } from '../savings-report.service';
import { savingsPredictors } from '@app/v1/reports/shared/savings/savings-predictors';
import { matchingSavingsContentPreset, SAVINGS_CONTENT, SAVINGS_CONTENT_PRESETS, SavingsContentPreset, savingsContentPresetChanges } from '../savings-report-content';

@Component({ selector: 'app-savings-setup', standalone: false, templateUrl: './savings-setup.component.html', styleUrls: ['./savings-setup.component.css'],
  providers: [AnalysisInventoryResultsService] })
export class SavingsSetupComponent {
  readonly report = inject(FacilitySavingsReportService);
  readonly editor = this.report.editor;
  readonly context = this.report.context;
  readonly inventories = inject(AnalysisInventoryWorkspaceService);
  private readonly outcomes = inject(AnalysisInventoryResultsService);
  private readonly router = inject(Router);
  readonly months = Months;
  get content() { return SAVINGS_CONTENT; }
  get presets() { return SAVINGS_CONTENT_PRESETS; }
  readonly activePreset = computed(() => matchingSavingsContentPreset(this.editor.draft().settings)?.id ?? 'custom');
  readonly presetControl = new FormControl<SavingsContentPreset['id'] | 'custom'>('custom', { nonNullable: true });
  readonly defaults = getSavingsReportSettings().analysisTableColumns;
  readonly variables = computed(() => savingsPredictors(this.editor.selectedAnalysis()));
  readonly hasTables = computed(() => {
    const s = this.editor.draft().settings;
    return s.facilityAnnualResults && (s.facilityAnnualResultsTable || s.facilityMonthlyResults && s.facilityMonthlyResultsTable)
      || s.groupReports && (s.groupAnnualResultsTable || s.groupMonthlyResults && s.groupMonthlyResultsTable);
  });
  readonly entries = computed(() => this.inventories.entries().filter(entry => entry.scope === 'facility'
    && entry.facility.guid === this.context.facility()?.guid));
  readonly cards = computed(() => this.entries().map(entry => reportAnalysisSelectionCard(
    entry.card.analysis.guid, entry.card.analysis, entry.card.status, this.inventories.statusState(), entry.card.isActiveForReporting)));
  readonly showCategory = computed(() => new Set(this.entries().map(entry => entry.card.category)).size > 1);
  readonly unavailableSelection = computed(() => !!this.editor.draft().analysis && !this.editor.selectedAnalysis());
  readonly unavailableMonth = computed(() => this.editor.draft().settings.endMonth !== null && !validSavingsEndMonth(this.editor.draft().settings.endMonth));
  readonly unavailableYear = computed(() => {
    const year = this.editor.draft().settings.endYear;
    return year !== null && this.editor.calendarizationState() === 'ready' && !this.editor.years().includes(year);
  });
  readonly inspection = new ReportAnalysisInspectionController({
    key: this.context.key, canSelect: this.editor.canEdit,
    find: guid => this.entries().find(entry => entry.card.analysis.guid === guid),
    setDemand: entries => this.outcomes.setDemand(entries),
    select: (_guid, entry) => this.editor.form.controls.analysis.setValue(entry.card.analysis.guid),
    flush: () => this.editor.flush(),
    navigate: async entry => {
      const report = this.context.report();
      if (!report || entry.scope !== 'facility') return;
      await this.router.navigate(this.context.navigation.facilityAnalysisWorkbenchRoute(entry.facility.guid, entry.card.analysis.guid), { queryParams: {
        [REPORT_ANALYSIS_ORIGIN_QUERY.accountGuid]: report.accountId, [REPORT_ANALYSIS_ORIGIN_QUERY.reportGuid]: report.guid,
        [REPORT_ANALYSIS_ORIGIN_QUERY.scope]: 'facility', [REPORT_ANALYSIS_ORIGIN_QUERY.facilityGuid]: report.facilityId
      } });
    }
  });
  readonly inspected = computed(() => {
    const entry = this.inspection.entry();
    return entry?.scope === 'facility' ? { ...entry, outcomeDisplay: analysisOutcomeDisplay(this.outcomes.states()[entry.key] ??
      { state: 'loading', message: 'Results not loaded' }, entry.card.category) } : undefined;
  });

  constructor() {
    effect(() => {
      this.presetControl.setValue(this.activePreset(), { emitEvent: false });
      if (this.editor.canEdit()) this.presetControl.enable({ emitEvent: false });
      else this.presetControl.disable({ emitEvent: false });
    });
    this.presetControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(id => {
      const preset = SAVINGS_CONTENT_PRESETS.find(option => option.id === id);
      if (preset && this.editor.canEdit()) this.editor.form.controls.settings.patchValue(savingsContentPresetChanges(preset));
    });
    effect(() => {
      const canEdit = this.editor.canEdit(), draft = this.editor.draft().settings;
      const controls = this.editor.form.controls.settings.controls;
      const setEnabled = (control: FormControl<boolean>, enabled: boolean) => {
        if (enabled && control.disabled) control.enable({ emitEvent: false });
        if (!enabled && control.enabled) control.disable({ emitEvent: false });
      };
      for (const group of SAVINGS_CONTENT) {
        const groupEnabled = canEdit && draft[group.flag];
        for (const row of group.rows) {
          const rowEnabled = groupEnabled && (!row.parent || draft[row.parent]);
          setEnabled(controls[row.key], rowEnabled);
          if (row.table) setEnabled(controls[row.table], rowEnabled && draft[row.key]);
          if (row.charts) setEnabled(controls[row.charts], rowEnabled && draft[row.key]);
        }
      }
    });
    this.editor.form.controls.analysis.valueChanges.pipe(takeUntilDestroyed()).subscribe(guid => {
      const entry = this.entries().find(entry => entry.card.analysis.guid === guid);
      if (entry?.scope !== 'facility') return;
      const columns = this.editor.form.controls.settings.controls.analysisTableColumns;
      const predictors = savingsPredictorSelections(savingsPredictors(entry.card.analysis), columns.getRawValue());
      columns.controls.predictors.setValue(predictors, { emitEvent: false });
    });
  }
}
