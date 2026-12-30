import { Component, computed, inject } from '@angular/core';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportService } from '../performance-report.service';
import { performanceDraft } from '../editing/performance-editor.service';
import { performanceDocumentSections } from '../performance-document.view';
import { effectivePerformanceSetup } from '../performance-performers';

@Component({ selector: 'app-performance-preview', standalone: false, templateUrl: './performance-preview.component.html', styleUrls: ['./performance-preview.component.css'] })
export class PerformancePreviewComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly report = inject(PerformanceReportService);
  readonly setupRoute = computed(() => this.context.navigation.accountReportWorkbenchRoute(this.context.accountGuid()!, this.context.guid()));
  readonly contentSettings = computed(() => {
    const settings = performanceDraft(this.context.report()), state = this.report.state();
    return state.state === 'ready' && state.value?.performance ? effectivePerformanceSetup(settings, state.value.performance) : settings;
  });
  readonly canPresent = computed(() => !!this.overview() || this.sections().length > 0);
  readonly overview = computed(() => {
    const state = this.report.state(), saved = this.context.report(), account = this.context.workspace.account();
    const settings = this.contentSettings();
    if (state.state !== 'ready' || !state.value?.performance || !saved || !account || !settings.includeOverview) return undefined;
    const analysis = state.value.inputs.analysis;
    return { result: state.value.performance, facilities: this.context.workspace.facilities(), context: {
      baselineYear: analysis.baselineYear, fiscal: account.fiscalYear === 'nonCalendarYear', water: analysis.analysisCategory === 'water',
      unit: analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit
    } };
  });
  readonly sections = computed(() => {
    const state = this.report.state(), result = state.value?.performance, saved = this.context.report();
    if (state.state !== 'ready' || !result || !saved) return [];
    const setup = { ...saved.performanceReportSetup, ...performanceDraft(saved) }, analysis = state.value!.inputs.analysis;
    const account = this.context.workspace.account()!, water = analysis.analysisCategory === 'water';
    return performanceDocumentSections(result, setup, {
      baselineYear: analysis.baselineYear, fiscal: account.fiscalYear === 'nonCalendarYear', water,
      unit: water ? analysis.waterUnit : analysis.energyUnit,
      goal: water ? account.sustainabilityQuestions.waterReductionPercent : account.sustainabilityQuestions.energyReductionPercent,
      facilities: this.context.workspace.facilities(), groupNames: Object.fromEntries(this.context.workspace.meterGroups().map(item => [item.guid, item.name]))
    });
  });
  readonly description = computed(() => {
    const value = this.report.state().value, analysis = value?.inputs.analysis;
    return analysis && value?.performance ? `${analysis.name} · ${analysis.analysisCategory === 'water' ? 'Water' : 'Source energy'} (${analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit}) · ${analysis.baselineYear}–${value.performance.reportYear}` : '';
  });
}
