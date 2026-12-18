import { ACCOUNT_SAVINGS_REPORT } from './savings/account-savings-report.definition';
import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { PendingReportStageComponent } from '@app/v1/reports/shared/workbench/pending-stage/pending-report-stage.component';
import { BETTER_PLANTS_REPORT } from './better-plants/better-plants-report.definition';
import { ACCOUNT_ANALYSIS_EDITOR, AccountReportEditor } from './workbench/editing/account-report-editor.service';
import { AccountReportSetupComponent } from './workbench/setup/account-report-setup.component';

import { ACCOUNT_EMISSION_FACTORS_REPORT } from './emission-factors/emission-factors-report.definition';
import { EMISSIONS_REPORT } from './emissions/emissions-report.definition';

import { ACCOUNT_MODELING_REPORT } from './modeling/modeling-report.definition';
import { PERFORMANCE_REPORT } from './performance/performance-report.definition';

export const ACCOUNT_REPORT_FEATURES: readonly ReportFeatureDefinition[] = [ACCOUNT_SAVINGS_REPORT, BETTER_PLANTS_REPORT, ACCOUNT_EMISSION_FACTORS_REPORT, ACCOUNT_MODELING_REPORT, EMISSIONS_REPORT, PERFORMANCE_REPORT];
export const PENDING_ACCOUNT_REPORT: ReportFeatureDefinition = {
  type: 'pending', providers: [AccountReportEditor,
    { provide: ACCOUNT_ANALYSIS_EDITOR, useExisting: AccountReportEditor },
    { provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(AccountReportEditor), gateSetup: true }) }],
  stages: { setup: AccountReportSetupComponent, 'data-checks': PendingReportStageComponent, report: PendingReportStageComponent }
};
