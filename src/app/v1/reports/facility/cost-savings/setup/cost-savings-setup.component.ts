import { TemplatePortal } from '@angular/cdk/portal';
import { firstValueFrom } from 'rxjs';
import { CostRateMeter, CostRatePreparation, CostSavingsRequest, costSavingsAnalysisEligible, costSavingsGroups, costSavingsYears, validCostSavingsRate } from '@domain/reports/cost-savings-report';
import { buildFacilityAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { getGroupUnit } from '@shared/sharedHelperFunctions';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { COST_SAVINGS_CONTENT, COST_SAVINGS_PRESETS, CostSavingsPreset, costSavingsPresetChanges, matchingCostSavingsPreset } from '../cost-savings-report-content';
import { COST_SAVINGS_OPTIONS, costSavingsRatePrecisionValidator } from '../cost-savings-report-settings';
import { CostSavingsCalculationService } from '../cost-savings-calculation.service';
import { Component, computed, effect, inject, signal, DestroyRef, TemplateRef, ViewChild, ViewContainerRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormRecord } from '@angular/forms';
import { Router } from '@angular/router';
import { validSavingsEndMonth } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { Months } from '@shared/form-data/months';
import { AnalysisInventoryWorkspaceService } from '@app/v1/analysis/inventory/analysis-inventory-workspace.service';
import { AnalysisInventoryResultsService } from '@app/v1/analysis/inventory/analysis-inventory-results.service';
import { analysisOutcomeDisplay } from '@app/v1/shared/analysis-results/analysis-outcome-summary';
import { reportAnalysisSelectionCard } from '@app/v1/reports/shared/analysis-selection/report-analysis-selection.models';
import { REPORT_ANALYSIS_ORIGIN_QUERY } from '@app/v1/reports/shared/analysis-inspection/report-analysis-origin';
import { ReportAnalysisInspectionController } from '@app/v1/reports/shared/analysis-inspection/report-analysis-inspection-controller';
import { CostSavingsReportService } from '../cost-savings-report.service';

@Component({ selector: 'app-cost-savings-setup', standalone: false, templateUrl: './cost-savings-setup.component.html', styleUrls: ['./cost-savings-setup.component.css'],
  providers: [AnalysisInventoryResultsService] })
export class CostSavingsSetupComponent {
  readonly report = inject(CostSavingsReportService);
  readonly editor = this.report.editor;
  readonly context = this.report.context;
  readonly inventories = inject(AnalysisInventoryWorkspaceService);
  private readonly outcomes = inject(AnalysisInventoryResultsService);
  private readonly router = inject(Router);
  readonly months = Months;
  readonly entries = computed(() => this.inventories.entries().filter(entry => entry.scope === 'facility'
    && entry.facility.guid === this.context.facility()?.guid && costSavingsAnalysisEligible(entry.card.analysis)));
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

  private readonly destroy = inject(DestroyRef);
  private readonly calculations = inject(CostSavingsCalculationService);
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  @ViewChild('calculator') private calculator!: TemplateRef<unknown>;
  private portal?: TemplatePortal;
  readonly rateControls = new FormRecord<FormControl<number | null>>({});
  readonly busy = signal(false);
  readonly preparingCalculator = signal(false);
  readonly rateError = signal('');
  readonly warnings = signal<CostRatePreparation['missingCosts']>([]);
  readonly calculatorState = signal<{ input: CostSavingsRequest; prepared: CostRatePreparation; year: number; group: string; groupName: string; meters: readonly CostRateMeter[] } | undefined>(undefined);
  readonly groups = computed(() => {
    const analysis = this.editor.selectedAnalysis(), settings = this.editor.draft().settings;
    return costSavingsGroups(analysis).map(group => ({ id: group.idbGroupId,
      name: this.report.groupNames()[group.idbGroupId] ?? group.idbGroupId,
      unit: settings.groupUnits[group.idbGroupId] ?? getGroupUnit(this.context.workspace.meters().filter(meter => meter.facilityId === this.context.facility()?.guid && meter.groupId === group.idbGroupId), analysis),
      multiple: this.context.workspace.meters().filter(meter => meter.facilityId === this.context.facility()?.guid && meter.groupId === group.idbGroupId).length > 1 }));
  });
  readonly rateYears = computed(() => costSavingsYears(this.editor.selectedAnalysis(), this.editor.draft().settings));
  readonly rateRows = signal<readonly { year: number; cells: readonly { group: string; name: string; unit: string; multiple: boolean; control: FormControl<number | null> }[] }[]>([]);
  readonly content = COST_SAVINGS_CONTENT;
  readonly presets = COST_SAVINGS_PRESETS;
  readonly presetControl = new FormControl<CostSavingsPreset['id'] | 'custom'>('custom', { nonNullable: true });
  readonly activePreset = computed(() => matchingCostSavingsPreset(this.editor.draft().settings)?.id ?? 'custom');

  constructor() {
    effect(() => {
      this.presetControl.setValue(this.activePreset(), { emitEvent: false });
      if (this.editor.canEdit()) this.presetControl.enable({ emitEvent: false });
      else this.presetControl.disable({ emitEvent: false });
    });
    this.presetControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(id => {
      const preset = COST_SAVINGS_PRESETS.find(preset => preset.id === id);
      if (preset && this.editor.canEdit()) this.editor.form.controls.settings.patchValue(costSavingsPresetChanges(preset));
    });
    effect(() => {
      const groups = this.groups(), years = this.rateYears(), table = this.editor.draft().settings.unitCostTable, enabled = this.editor.canEdit();
      const keys = new Set(years.flatMap(year => groups.map(group => year + ':' + group.id)));
      for (const key of Object.keys(this.rateControls.controls)) if (!keys.has(key)) this.rateControls.removeControl(key, { emitEvent: false });
      this.rateRows.set(years.map(year => ({ year, cells: groups.map(group => {
        const key = year + ':' + group.id;
        if (!this.rateControls.controls[key]) this.rateControls.addControl(key, new FormControl<number | null>(null,
          { validators: costSavingsRatePrecisionValidator }), { emitEvent: false });
        const control = this.rateControls.controls[key];
        if (control.value !== (table[year]?.[group.id] ?? null)) control.setValue(table[year]?.[group.id] ?? null, { emitEvent: false });
        if (enabled && control.disabled) control.enable({ emitEvent: false });
        if (!enabled && control.enabled) control.disable({ emitEvent: false });
        return { group: group.id, name: group.name, unit: group.unit, multiple: group.multiple, control };
      }) })));
      const controls = this.editor.form.controls.settings.controls, draft = this.editor.draft().settings;
      for (const option of COST_SAVINGS_OPTIONS) {
        const active = enabled && (!option.parent || draft[option.parent]);
        if (active && controls[option.key].disabled) controls[option.key].enable({ emitEvent: false });
        if (!active && controls[option.key].enabled) controls[option.key].disable({ emitEvent: false });
      }
    });
    this.rateControls.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const table = structuredClone(this.editor.draft().settings.unitCostTable);
      for (const row of this.rateRows()) for (const cell of row.cells) { table[row.year] ??= {}; table[row.year][cell.group] = cell.control.value; }
      this.editor.form.controls.settings.controls.unitCostTable.setValue(table);
      this.ensureGroupUnits();
    });
    this.editor.form.controls.analysis.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.editor.form.controls.settings.patchValue({ unitCostTable: {}, groupUnits: {}, calendarizedMetersActualCost: {} });
      this.warnings.set([]); this.rateError.set(''); this.closeCalculator();
    });
    this.destroy.onDestroy(() => this.closeCalculator());
  }

  private ensureGroupUnits(): void {
    const control = this.editor.form.controls.settings.controls.groupUnits, units = { ...control.value };
    for (const group of this.groups()) units[group.id] ??= group.unit;
    if (JSON.stringify(units) !== JSON.stringify(control.value)) control.setValue(units);
  }

  private request(): CostSavingsRequest | undefined {
    const snapshot = this.context.workspace.snapshot(), draft = this.editor.draft();
    if (!snapshot || !this.editor.canEdit() || !draft.analysis) return undefined;
    return { inputs: buildFacilityAnalysisReportInputs(snapshot, this.context.facility().guid, draft.analysis), settings: structuredClone(draft.settings) };
  }

  private async prepare(): Promise<{ input: CostSavingsRequest; prepared: CostRatePreparation } | undefined> {
    if (this.busy()) return;
    this.busy.set(true); this.rateError.set('');
    try {
      const input = this.request();
      if (!input) return;
      const key = JSON.stringify(input);
      const prepared = await firstValueFrom(this.calculations.execute({ operation: 'rates', input }).pipe(takeUntilDestroyed(this.destroy)));
      if (this.destroy.destroyed || key !== JSON.stringify(this.request())) return;
      return { input, prepared };
    } catch (error) {
      if (!this.destroy.destroyed) this.rateError.set(error instanceof Error ? error.message : 'Rates could not be calculated. Try again.');
    } finally { if (!this.destroy.destroyed) this.busy.set(false); }
  }

  async calculateRates(): Promise<void> {
    const result = await this.prepare();
    if (!result) return;
    const saved = this.editor.draft().settings.unitCostTable, table = structuredClone(saved);
    for (const [year, cells] of Object.entries(result.prepared.rates)) table[year] = { ...table[year], ...cells };
    this.editor.form.controls.settings.patchValue({ unitCostTable: table, groupUnits: result.prepared.groupUnits,
      calendarizedMetersActualCost: result.prepared.actualCosts, useCalculatedCostsInsteadOfBillData: false });
    this.warnings.set(result.prepared.missingCosts);
  }

  async openCalculator(year: number, group: string): Promise<void> {
    if (this.busy()) return;
    this.preparingCalculator.set(true);
    try {
      const result = await this.prepare();
      if (!result) return;
      const meters = result.prepared.meters[year]?.[group] ?? [];
      this.calculatorState.set({ ...result, year, group, groupName: this.report.groupNames()[group] ?? group, meters });
      this.portal = new TemplatePortal(this.calculator, this.container);
      this.modal.show(this.portal);
    } finally {
      if (!this.destroy.destroyed) this.preparingCalculator.set(false);
    }
  }

  applyBlendedRate(value: { rate: number; unit: string }): void {
    const state = this.calculatorState();
    if (!state || !validCostSavingsRate(value.rate) || !this.editor.canEdit()) return;
    if (JSON.stringify(state.input) !== JSON.stringify(this.request())) {
      this.rateError.set('The report inputs changed. Open the calculator again to use current consumption.');
      this.closeCalculator();
      return;
    }
    const table = structuredClone(this.editor.draft().settings.unitCostTable);
    table[state.year] ??= {}; table[state.year][state.group] = value.rate;
    this.editor.form.controls.settings.controls.unitCostTable.setValue(table);
    const units = this.editor.form.controls.settings.controls.groupUnits;
    units.setValue({ ...units.value, [state.group]: value.unit });
    this.closeCalculator();
  }

  closeCalculator(): void {
    if (this.portal && this.modal.activePortal() === this.portal) this.modal.hide();
    this.portal = undefined; this.calculatorState.set(undefined);
  }

}
