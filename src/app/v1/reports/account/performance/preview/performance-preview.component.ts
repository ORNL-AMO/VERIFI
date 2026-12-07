import { Component, computed, inject } from '@angular/core';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportService } from '../performance-report.service';
import { performanceDraft } from '../editing/performance-editor.service';
import { performanceChart, performanceColumns, performanceRankings, performanceSections, performanceTableRows, performanceTotals } from '../performance-report.view';
import { FacilityExplorerInput } from '../facility-explorer/facility-explorer.view';
import { GroupChartsInput } from '../group-charts/group-charts.view';

@Component({ selector: 'app-performance-preview', standalone: false, templateUrl: './performance-preview.component.html', styleUrls: ['./performance-preview.component.css'] })
export class PerformancePreviewComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly report = inject(PerformanceReportService);
  readonly setupRoute = computed(() => this.context.navigation.accountReportWorkbenchRoute(this.context.accountGuid()!, this.context.guid()));
  readonly contentSettings = computed(() => performanceDraft(this.context.report()));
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
    const columns = performanceColumns(result.facilityTotals.map(item => item.year), setup, water ? analysis.waterUnit : analysis.energyUnit, account.fiscalYear === 'nonCalendarYear');
    const groups = Object.fromEntries(this.context.workspace.meterGroups().map(item => [item.guid, item.name]));
    return performanceSections(result, setup, this.context.workspace.facilities(), groups).map(section => {
      const visibility = section.id === 'utility'
        ? { table: setup.includeUtilityTable, savings: setup.includeUtilitySavingsChart, contribution: setup.includeUtilityContributionChart, rankings: false }
        : section.id === 'facility'
          ? { table: setup.includeFacilityTable, savings: setup.includeFacilitySavingsChart, contribution: setup.includeFacilityContributionChart, rankings: setup.includeFacilityRankings }
          : { table: setup.includeGroupTable, savings: setup.includeGroupSavingsChart, contribution: setup.includeGroupContributionChart, rankings: setup.includeGroupRankings };
      return { ...section, columns, showTable: visibility.table,
        reportYear: result.reportYear, fiscal: account.fiscalYear === 'nonCalendarYear',
        groupCharts: section.id === 'group' && (visibility.savings || visibility.contribution) ? {
          rows: section.rows, totals: result.facilityTotals, reportYear: result.reportYear, fiscal: account.fiscalYear === 'nonCalendarYear',
          unit: water ? analysis.waterUnit : analysis.energyUnit,
          metrics: [...(visibility.savings ? ['savings' as const] : []), ...(visibility.contribution ? ['contribution' as const] : [])]
        } satisfies GroupChartsInput : undefined,
        facilityExplorer: section.id === 'facility' && (visibility.savings || visibility.contribution) ? {
          rows: section.rows, annualTotals: result.facilityTotals, reportYear: result.reportYear, fiscal: account.fiscalYear === 'nonCalendarYear',
          metrics: [...(visibility.savings ? ['savings' as const] : []), ...(visibility.contribution ? ['contribution' as const] : [])]
        } satisfies FacilityExplorerInput : undefined,
        tableRows: visibility.table ? performanceTableRows(section, columns, result, water ? account.sustainabilityQuestions.waterReductionPercent : account.sustainabilityQuestions.energyReductionPercent) : [],
        totals: visibility.table ? performanceTotals(section, columns, result) : [],
        rankings: performanceRankings(section, { ...setup, includeTopPerformersTable: visibility.rankings }, result.reportYear),
        charts: [ ...(visibility.savings ? [performanceChart(section, result, setup, 'savings')] : []),
          ...(visibility.contribution ? [performanceChart(section, result, setup, 'contribution')] : []) ] };
    }).filter(section => section.showTable || section.rankings.length || section.charts.length);
  });
  readonly description = computed(() => {
    const value = this.report.state().value, analysis = value?.inputs.analysis;
    return analysis && value?.performance ? `${analysis.name} · ${analysis.analysisCategory === 'water' ? 'Water' : 'Source energy'} (${analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit}) · ${analysis.baselineYear}–${value.performance.reportYear}` : '';
  });
}
