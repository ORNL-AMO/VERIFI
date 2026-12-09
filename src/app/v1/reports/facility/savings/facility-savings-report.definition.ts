import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { SavingsReportEditor } from './savings-report-editor.service';
import { FacilitySavingsReportService } from './savings-report.service';
import { FacilitySavingsOutputService } from './savings-output.service';
import { SavingsSetupComponent } from './setup/savings-setup.component';
import { SavingsDataChecksComponent } from './data-checks/savings-data-checks.component';
import { SavingsPreviewComponent } from './preview/savings-preview.component';

export const FACILITY_SAVINGS_REPORT: ReportFeatureDefinition = {
  type: 'savings',
  providers: [SavingsReportEditor, FacilitySavingsReportService, FacilitySavingsOutputService, ReportPresentationController, {
    provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(SavingsReportEditor), checks: inject(FacilitySavingsReportService),
      output: inject(FacilitySavingsOutputService).output, presentation: inject(ReportPresentationController), gateSetup: true })
  }],
  stages: { setup: SavingsSetupComponent, 'data-checks': SavingsDataChecksComponent, report: SavingsPreviewComponent }
};
