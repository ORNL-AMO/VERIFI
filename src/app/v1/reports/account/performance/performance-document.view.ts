import { IdbFacility } from '@data/models/idbModels/facility';
import { PerformanceReportSetup } from '@data/models/overview-report';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { PerformanceDraft } from './editing/performance-editor.service';
import { performanceChart, performanceColumns, performanceRankings, performanceSections, performanceTableRows, performanceTotals } from './performance-report.view';
import { FacilityExplorerInput } from './facility-explorer/facility-explorer.view';
import { GroupChartsInput } from './group-charts/group-charts.view';
import { OverviewContext } from './overview/performance-overview.view';

export interface PerformanceDocumentContext extends OverviewContext {
  readonly goal: number;
  readonly facilities: readonly IdbFacility[];
  readonly groupNames: Readonly<Record<string, string>>;
}

/** One selected-content projection for preview, Present and file output. */
export function performanceDocumentSections(result: PerformanceReportResult, setup: PerformanceDraft & Pick<PerformanceReportSetup, 'analysisItemId'>, context: PerformanceDocumentContext) {
  const columns = performanceColumns(result.facilityTotals.map(item => item.year), setup, context.unit, context.fiscal);
  return performanceSections(result, setup, context.facilities, context.groupNames).map(section => {
    const visibility = section.id === 'utility'
      ? { table: setup.includeUtilityTable, savings: setup.includeUtilitySavingsChart, contribution: setup.includeUtilityContributionChart, rankings: false }
      : section.id === 'facility'
        ? { table: setup.includeFacilityTable, savings: setup.includeFacilitySavingsChart, contribution: setup.includeFacilityContributionChart, rankings: setup.includeFacilityRankings }
        : { table: setup.includeGroupTable, savings: setup.includeGroupSavingsChart, contribution: setup.includeGroupContributionChart, rankings: setup.includeGroupRankings };
    return { ...section, columns, showTable: visibility.table,
      groupCharts: section.id === 'group' && (setup.includeGroupBreakdown || setup.includeGroupRankedChart) ? {
        rows: section.rows, totals: result.facilityTotals, reportYear: result.reportYear, fiscal: context.fiscal, unit: context.unit,
        metrics: ['savings', 'contribution'], graphs: [...(setup.includeGroupBreakdown ? ['breakdown' as const] : []), ...(setup.includeGroupRankedChart ? ['ranked' as const] : [])]
      } satisfies GroupChartsInput : undefined,
      facilityExplorer: section.id === 'facility' && (setup.includeFacilityHeatmap || setup.includeFacilityFocusedTrend) ? {
        rows: section.rows, annualTotals: result.facilityTotals, reportYear: result.reportYear, fiscal: context.fiscal, metrics: ['savings', 'contribution']
      } satisfies FacilityExplorerInput : undefined,
      tableRows: visibility.table ? performanceTableRows(section, columns, result, context.goal) : [],
      totals: visibility.table ? performanceTotals(columns, result) : [],
      rankings: performanceRankings(section, { ...setup, includeTopPerformersTable: visibility.rankings }, result.reportYear),
      charts: [...(visibility.savings ? [performanceChart(section, result, setup, 'savings')] : []),
        ...(visibility.contribution ? [performanceChart(section, result, setup, 'contribution')] : [])]
    };
  }).filter(section => section.showTable || section.rankings.length || section.charts.length || section.facilityExplorer || section.groupCharts);
}
