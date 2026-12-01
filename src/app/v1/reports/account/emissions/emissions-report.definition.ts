import { inject } from '@angular/core';
import { ReportFeatureDefinition, ReportRuntime, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { EmissionsReportEditor } from './editing/emissions-report-editor.service';
import { EmissionsReportService } from './emissions-report.service';
import { EmissionsReportSetupComponent } from './setup/emissions-report-setup.component';
import { EmissionsReportPreviewComponent } from './preview/emissions-report-preview.component';

export const EMISSIONS_REPORT: ReportFeatureDefinition = {
  type: 'betterClimate', providers: [EmissionsReportEditor, EmissionsReportService, ReportPresentationController, {
    provide: REPORT_RUNTIME, useFactory: (): ReportRuntime => ({ editor: inject(EmissionsReportEditor), gateSetup: true, showReturnAction: false,
      presentation: inject(ReportPresentationController) })
  }],
  stages: { setup: EmissionsReportSetupComponent, report: EmissionsReportPreviewComponent }
};
