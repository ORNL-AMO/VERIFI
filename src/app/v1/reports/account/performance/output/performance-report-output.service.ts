import { Injectable, computed, inject } from '@angular/core';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportExportSource, reportArtifact } from '@shared/report-output/report-output.models';
import { ReportExportController } from '@app/v1/reports/shared/output/report-export-controller';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceEditor, performanceDraft } from '../editing/performance-editor.service';
import { PerformanceReportService } from '../performance-report.service';
import { performanceDocumentSections } from '../performance-document.view';
import { performanceOverview } from '../overview/performance-overview.view';
import { PerformanceExportSnapshot, PerformancePdfChart, performancePdfDocument } from './performance-report-pdf';
import { effectivePerformanceSetup } from '../performance-performers';

@Injectable()
export class PerformanceReportOutputService {
  private readonly context = inject(AccountReportWorkbenchContext);
  private readonly editor = inject(PerformanceEditor);
  private readonly report = inject(PerformanceReportService);
  private readonly pdf = inject(PdfReportWriter);
  private readonly images = inject(EChartsImageService);
  readonly source = computed<ReportExportSource<PerformanceExportSnapshot>>(() => {
    const state = this.report.state(), report = this.context.report(), account = this.context.workspace.account();
    const onReport = this.context.stage() === 'report', valid = this.editor.setupValid();
    if (!onReport || !valid || state.state !== 'ready' || !state.value?.performance || !report || !account) return {
      state: 'unavailable', message: state.message || 'Prepare a ready report before exporting.',
      transient: onReport && valid && ['waiting', 'loading'].includes(state.state)
    };
    const result = state.value.performance, analysis = state.value.inputs.analysis, setup = effectivePerformanceSetup(performanceDraft(report), result);
    const water = analysis.analysisCategory === 'water', context = {
      baselineYear: analysis.baselineYear, fiscal: account.fiscalYear === 'nonCalendarYear', water,
      unit: water ? analysis.waterUnit : analysis.energyUnit,
      goal: water ? account.sustainabilityQuestions.waterReductionPercent : account.sustainabilityQuestions.energyReductionPercent,
      facilities: this.context.workspace.facilities(), groupNames: Object.fromEntries(this.context.workspace.meterGroups().map(item => [item.guid, item.name]))
    };
    const snapshot: PerformanceExportSnapshot = {
      identity: this.context.key(), name: report.name, scopeName: account.name, reportYear: result.reportYear,
      description: `${analysis.name} - ${water ? 'Water' : 'Source energy'} (${context.unit}) - ${context.fiscal ? 'FY ' : ''}${analysis.baselineYear}-${result.reportYear}`,
      count: setup.numberOfTopPerformers, heatmap: setup.includeFacilitySavingsHeatmap || setup.includeFacilityContributionHeatmap,
      overview: setup.includeOverview ? performanceOverview(result, context.facilities, context) : undefined,
      sections: performanceDocumentSections(result, { ...report.performanceReportSetup, ...setup }, context)
        .filter(section => section.showTable || section.rankings.length || section.charts.length || section.groupCharts
          || section.facilityExplorer?.heatmapMetrics?.length)
        .map(section => ({ ...section, facilityExplorer: section.facilityExplorer?.heatmapMetrics?.length
          ? { ...section.facilityExplorer, metrics: section.facilityExplorer.heatmapMetrics } : undefined }))
    };
    if (!snapshot.overview && !snapshot.sections.length) return { state: 'unavailable', message: 'Choose report content in Setup before exporting.' };
    return { state: 'ready', key: JSON.stringify(snapshot), value: snapshot };
  });
  readonly output = new ReportExportController({ formats: ['pdf'], source: this.source, flush: () => this.editor.flush(),
    build: async (_format, snapshot, context) => {
      const document = performancePdfDocument(snapshot);
      for (const section of document.sections) if (section.type === 'chart') {
        const chart = section as PerformancePdfChart;
        chart.imageDataProvider = () => {
          context.signal.throwIfAborted(); context.progress('Rendering performance charts...');
          return this.images.capture(chart.option, { ...PDF_CHART_IMAGE_OPTIONS, height: chart.height }, context.signal);
        };
      }
      const blob = await this.pdf.build(document, { signal: context.signal, strictAssets: true, orientation: 'landscape', format: 'a4',
        onProgress: (completed, total) => context.progress('Building Performance PDF...', completed, total) });
      return reportArtifact(blob, `${snapshot.scopeName} - ${snapshot.name}`, 'pdf');
    }
  });
}
