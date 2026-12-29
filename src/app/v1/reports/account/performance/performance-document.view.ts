import { IdbFacility } from '@data/models/idbModels/facility';
import { PerformanceReportSetup } from '@data/models/overview-report';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { PerformanceDraft } from './editing/performance-editor.service';
import { performanceChart, performanceColumns, performanceRankings, performanceSections, performanceTableRows, performanceTotals } from './performance-report.view';
import { FacilityExplorerInput } from './facility-explorer/facility-explorer.view';
import { GroupChartsInput } from './group-charts/group-charts.view';
import { OverviewContext } from './overview/performance-overview.view';
import { effectivePerformanceSetup } from './performance-performers';

export interface PerformanceDocumentContext extends OverviewContext {
  readonly goal: number;
  readonly facilities: readonly IdbFacility[];
  readonly groupNames: Readonly<Record<string, string>>;
}

/** One selected-content projection for preview, Present and file output. */
export function performanceDocumentSections(result: PerformanceReportResult, setup: PerformanceDraft & Pick<PerformanceReportSetup, 'analysisItemId'>, context: PerformanceDocumentContext) {
  setup = effectivePerformanceSetup(setup, result);
  return performanceSections(result, setup, context.facilities, context.groupNames).map(section => {
    const tableMetrics = section.id === 'facility'
      ? { includeActual: setup.includeFacilityActualTable, includeAdjusted: setup.includeFacilityAdjustedTable, includeSavings: false, includeContribution: false }
      : section.id === 'utility'
        ? { includeActual: setup.includeUtilityActualTable, includeAdjusted: setup.includeUtilityAdjustedTable,
          includeSavings: setup.includeUtilitySavingsTable, includeContribution: setup.includeUtilityContributionTable }
        : { includeActual: setup.includeGroupActualTable, includeAdjusted: setup.includeGroupAdjustedTable,
          includeSavings: setup.includeGroupSavingsTable, includeContribution: setup.includeGroupContributionTable };
    const sectionColumns = performanceColumns(result.facilityTotals.map(item => item.year), { ...setup, ...tableMetrics }, context.unit, context.fiscal)
      .filter(column => column.metric !== 'changeInSavings' && column.metric !== 'changeInContribution'
        || column.metric === 'changeInSavings' && tableMetrics.includeSavings
        || column.metric === 'changeInContribution' && tableMetrics.includeContribution);
    const heatmapMetrics = [ ...(setup.includeFacilitySavingsHeatmap ? ['savings' as const] : []),
      ...(setup.includeFacilityContributionHeatmap ? ['contribution' as const] : []) ];
    const visibility = section.id === 'utility'
      ? { savings: setup.includeUtilitySavingsChart, contribution: setup.includeUtilityContributionChart, rankings: false }
      : section.id === 'facility'
        ? { savings: setup.includeFacilitySavingsChart, contribution: setup.includeFacilityContributionChart, rankings: setup.includeFacilityRankings }
        : { savings: setup.includeGroupSavingsChart, contribution: setup.includeGroupContributionChart, rankings: setup.includeGroupRankings };
    const showTable = Object.values(tableMetrics).some(Boolean);
    return { ...section, columns: sectionColumns, showTable,
      groupCharts: section.id === 'group' && (setup.includeGroupBreakdown || setup.includeGroupRankedChart) ? {
        rows: section.rows, totals: result.facilityTotals, reportYear: result.reportYear, fiscal: context.fiscal, unit: context.unit,
        metrics: ['savings', 'contribution'], graphs: [...(setup.includeGroupBreakdown ? ['breakdown' as const] : []), ...(setup.includeGroupRankedChart ? ['ranked' as const] : [])]
      } satisfies GroupChartsInput : undefined,
      facilityExplorer: section.id === 'facility' && heatmapMetrics.length ? {
        rows: section.rows, annualTotals: result.facilityTotals, reportYear: result.reportYear, fiscal: context.fiscal,
        metrics: heatmapMetrics, heatmapMetrics
      } as FacilityExplorerInput : undefined,
      tableRows: showTable ? performanceTableRows(section, sectionColumns, result, context.goal) : [],
      totals: showTable ? performanceTotals(sectionColumns, result) : [],
      rankings: performanceRankings(section, { ...setup, includeTopPerformersTable: visibility.rankings }, result.reportYear),
      charts: [...(visibility.savings ? [performanceChart(section, result, setup, 'savings')] : []),
        ...(visibility.contribution ? [performanceChart(section, result, setup, 'contribution')] : [])]
    };
  }).filter(section => section.showTable || section.rankings.length || section.charts.length || section.facilityExplorer || section.groupCharts);
}
