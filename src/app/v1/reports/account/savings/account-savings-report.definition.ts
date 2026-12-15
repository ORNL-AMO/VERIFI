import { ACCOUNT_ANALYSIS_EDITOR } from '../workbench/editing/account-report-editor.service';
import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { AccountSavingsReportEditor } from './savings-report-editor.service';
import { AccountSavingsReportService } from './savings-report.service';
import { AccountSavingsOutputService } from './savings-output.service';
import { AccountSavingsSetupComponent } from './setup/savings-setup.component';
import { AccountSavingsDataChecksComponent } from './data-checks/savings-data-checks.component';
import { AccountSavingsPreviewComponent } from './preview/savings-preview.component';

export const ACCOUNT_SAVINGS_REPORT: ReportFeatureDefinition = {
  type: 'accountSavings',
  providers: [AccountSavingsReportEditor, { provide: ACCOUNT_ANALYSIS_EDITOR, useExisting: AccountSavingsReportEditor }, AccountSavingsReportService, AccountSavingsOutputService, ReportPresentationController, {
    provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(AccountSavingsReportEditor), checks: inject(AccountSavingsReportService),
      output: inject(AccountSavingsOutputService).output, presentation: inject(ReportPresentationController), gateSetup: true })
  }],
  stages: { setup: AccountSavingsSetupComponent, 'data-checks': AccountSavingsDataChecksComponent, report: AccountSavingsPreviewComponent }
};
