import { Injectable, computed, inject } from '@angular/core';
import { EmissionsAssets } from '@platform/reports/emissions-assets.service';
import { buildEmissionsWorkbook } from '@platform/reports/emissions-workbook';
import { PdfReportWriter } from '@platform/reports/pdf-report-writer';
import { ReportExportSource, reportArtifact } from '@shared/report-output/report-output.models';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { ReportExportController } from '@app/v1/reports/shared/output/report-export-controller';
import { EmissionsReportService } from '../emissions-report.service';
import { EmissionsReportSnapshot } from '../emissions-report-snapshot';
import { buildEmissionsReportView } from '../emissions-report.view';
import { emissionsPdfDocument } from './emissions-report-output.view';

@Injectable()
export class EmissionsReportOutputService {
  private readonly report = inject(EmissionsReportService);
  private readonly pdf = inject(PdfReportWriter);
  private readonly images = inject(EChartsImageService);
  private readonly assets = inject(EmissionsAssets);

  readonly source = computed<ReportExportSource<EmissionsReportSnapshot>>(() => {
    const state = this.report.state(), snapshot = this.report.exportSnapshot(), onReport = this.report.context.stage() === 'report';
    if (!onReport || !this.report.editor.setupValid() || !snapshot) return {
      state: 'unavailable', message: state.message || 'Prepare a valid report before exporting.',
      transient: onReport && this.report.editor.setupValid() && ['waiting', 'loading'].includes(state.state)
    };
    const sections = buildEmissionsReportView(snapshot.summary, snapshot.report.betterClimateReportSetup, snapshot.account.fiscalYear);
    if (!sections.length) return { state: 'unavailable', message: 'Choose report content in Setup before exporting.' };
    const { account, report, summary } = snapshot, goals = account.sustainabilityQuestions;
    const key = JSON.stringify([snapshot.identity, report.name, report.baselineYear, report.reportYear, sections,
      account.name, account.fiscalYear, account.fiscalYearMonth, report.betterClimateReportSetup.emissionsDisplay,
      goals.greenhouseReductionPercent, goals.greenhouseReductionTargetYear, goals.energyReductionGoal, goals.energyReductionPercent,
      summary.portfolioYearDetails, summary.annualFacilitiesSummaries.map(entry => ({
        name: entry.facility.name, size: entry.facility.size,
        emissions: entry.betterClimateYearDetails.find(year => year.year === report.reportYear)?.emissionsResults
      }))], (_key, value: unknown) => typeof value === 'number' && !Number.isFinite(value) ? { nonFiniteNumber: String(value) } : value);
    return { state: 'ready', key, value: snapshot };
  });

  readonly output = new ReportExportController({
    formats: ['pdf', 'xlsx'], source: this.source, flush: () => this.report.editor.flush(),
    build: async (format, snapshot, context) => {
      const name = `${snapshot.report.name} - ${snapshot.account.name} - ${snapshot.report.baselineYear}-${snapshot.report.reportYear}`;
      if (format === 'xlsx') {
        context.progress('Loading the Emissions reporting workbook…');
        const template = await this.assets.template(context.signal);
        context.progress('Building the Emissions workbook…');
        return reportArtifact(await buildEmissionsWorkbook(template, snapshot, context.signal), name, 'xlsx');
      }
      if (format === 'pdf') {
        let completed = 0;
        const document = emissionsPdfDocument(snapshot, chart => async () => {
          context.signal.throwIfAborted();
          context.progress('Rendering Emissions report charts…', completed, total);
          const image = await this.images.capture(chart.option, PDF_CHART_IMAGE_OPTIONS, context.signal);
          context.progress('Rendering Emissions report charts…', ++completed, total);
          return image;
        });
        const total = document.sections.filter(section => section.type === 'chart').length;
        context.progress('Building the Emissions PDF…');
        return reportArtifact(await this.pdf.build(document, {
          signal: context.signal, strictAssets: true, orientation: 'landscape', format: 'a4'
        }), snapshot.report.name, 'pdf', snapshot.account.name);
      }
      throw new Error('This report supports PDF and Excel output only.');
    }
  });
}
