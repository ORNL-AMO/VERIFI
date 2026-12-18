import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { CostSavingsReportEditor } from './cost-savings-report-editor.service';
import { CostSavingsReportService } from './cost-savings-report.service';
import { CostSavingsOutputService } from './cost-savings-output.service';
import { CostSavingsSetupComponent } from './setup/cost-savings-setup.component';
import { CostSavingsDataChecksComponent } from './data-checks/cost-savings-data-checks.component';
import { CostSavingsPreviewComponent } from './preview/cost-savings-preview.component';

export const FACILITY_COST_SAVINGS_REPORT: ReportFeatureDefinition = {
  type: 'costSavings',
  providers: [CostSavingsReportEditor, CostSavingsReportService, CostSavingsOutputService, ReportPresentationController, {
    provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(CostSavingsReportEditor), checks: inject(CostSavingsReportService),
      output: inject(CostSavingsOutputService).output, presentation: inject(ReportPresentationController), gateSetup: true })
  }],
  stages: { setup: CostSavingsSetupComponent, 'data-checks': CostSavingsDataChecksComponent, report: CostSavingsPreviewComponent }
};
