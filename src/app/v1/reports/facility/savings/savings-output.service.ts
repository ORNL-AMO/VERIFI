import { Injectable, computed, inject } from '@angular/core';
import { ReportExportSource } from '@shared/report-output/report-output.models';
import { ReportExportController } from '@app/v1/reports/shared/output/report-export-controller';
import { SavingsDocument } from '@app/v1/reports/shared/savings/savings-document';
import { SavingsReportOutput } from '@app/v1/reports/shared/savings/savings-report-output';
import { facilitySavingsDocument } from './facility-savings-document';
import { FacilitySavingsReportService } from './savings-report.service';

@Injectable()
export class FacilitySavingsOutputService {
  private readonly report = inject(FacilitySavingsReportService);
  private readonly writer = inject(SavingsReportOutput);
  readonly document = computed(() => {
    const state = this.report.state(), context = this.report.context, record = context.report(), facility = context.facility();
    const analysis = this.report.editor.selectedAnalysis();
    return context.stage() === 'report' && state.state === 'ready' && state.value?.results && record && facility && analysis
      ? facilitySavingsDocument(record, facility, analysis, state.value.results, this.report.groupNames(), state.value.checks)
      : undefined;
  });
  private readonly source = computed<ReportExportSource<SavingsDocument>>(() => {
    const state = this.report.state(), document = this.document(), context = this.report.context;
    if (!document) return { state: 'unavailable', message: state.message || 'Complete Data Checks and prepare the report before exporting.',
      transient: context.stage() === 'report' && (state.state === 'waiting' || state.state === 'loading') };
    if (!document.sections.length) return { state: 'unavailable', message: 'Choose report content in Setup before exporting.' };
    return { state: 'ready', key: JSON.stringify([context.key(), document]), value: document };
  });
  readonly output = new ReportExportController({
    formats: ['pdf', 'pptx'], source: this.source, flush: () => this.report.editor.flush(),
    build: (format, document, context) => this.writer.build(format, document, context)
  });
}
