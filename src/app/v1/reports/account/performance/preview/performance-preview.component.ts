import { Component, computed, inject } from '@angular/core';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportService } from '../performance-report.service';
import { performanceDraft } from '../editing/performance-editor.service';
import { performanceChart, performanceColumns, performanceRankings, performanceSections, performanceTableRows, performanceTotals } from '../performance-report.view';

@Component({ selector: 'app-performance-preview', standalone: false, templateUrl: './performance-preview.component.html', styleUrls: ['./performance-preview.component.css'] })
export class PerformancePreviewComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly report = inject(PerformanceReportService);
  readonly setupRoute = computed(() => this.context.navigation.accountReportWorkbenchRoute(this.context.accountGuid()!, this.context.guid()));
  readonly sections = computed(() => {
    const state = this.report.state(), result = state.value?.performance, saved = this.context.report();
    if (state.state !== 'ready' || !result || !saved) return [];
    const setup = { ...saved.performanceReportSetup, ...performanceDraft(saved) }, analysis = state.value!.inputs.analysis;
    const account = this.context.workspace.account()!, water = analysis.analysisCategory === 'water';
    const columns = performanceColumns(result.facilityTotals.map(item => item.year), setup, water ? analysis.waterUnit : analysis.energyUnit, account.fiscalYear === 'nonCalendarYear');
    const groups = Object.fromEntries(this.context.workspace.meterGroups().map(item => [item.guid, item.name]));
    return performanceSections(result, setup, this.context.workspace.facilities(), groups).map(section => ({ ...section, columns,
      tableRows: performanceTableRows(section, columns, result, water ? account.sustainabilityQuestions.waterReductionPercent : account.sustainabilityQuestions.energyReductionPercent),
      totals: performanceTotals(section, columns, result), rankings: performanceRankings(section, setup, result.reportYear),
      charts: [ ...(setup.includeSavings ? [performanceChart(section, result, setup, 'savings')] : []),
        ...(setup.includeContribution ? [performanceChart(section, result, setup, 'contribution')] : []) ] }));
  });
  readonly description = computed(() => {
    const value = this.report.state().value, analysis = value?.inputs.analysis;
    return analysis && value?.performance ? `${analysis.name} · ${analysis.analysisCategory === 'water' ? 'Water' : 'Source energy'} (${analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit}) · ${analysis.baselineYear}–${value.performance.reportYear}` : '';
  });
}
