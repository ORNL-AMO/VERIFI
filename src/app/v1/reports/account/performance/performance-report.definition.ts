import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { ACCOUNT_ANALYSIS_EDITOR } from '../workbench/editing/account-report-editor.service';
import { PerformanceEditor } from './editing/performance-editor.service';
import { PerformanceReportService } from './performance-report.service';
import { PerformanceSetupComponent } from './setup/performance-setup.component';
import { PerformanceDataChecksComponent } from './data-checks/performance-data-checks.component';
import { PerformancePreviewComponent } from './preview/performance-preview.component';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { PerformanceReportOutputService } from './output/performance-report-output.service';

export const PERFORMANCE_REPORT: ReportFeatureDefinition = {
  type: 'performance', providers: [PerformanceEditor, PerformanceReportService, PerformanceReportOutputService, ReportPresentationController,
    { provide: ACCOUNT_ANALYSIS_EDITOR, useExisting: PerformanceEditor },
    { provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(PerformanceEditor), checks: inject(PerformanceReportService), gateSetup: true,
      output: inject(PerformanceReportOutputService).output, presentation: inject(ReportPresentationController), showBackToReports: false }) }],
  stages: { setup: PerformanceSetupComponent, 'data-checks': PerformanceDataChecksComponent, report: PerformancePreviewComponent }
};
