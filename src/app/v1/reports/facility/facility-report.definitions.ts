import { FACILITY_COST_SAVINGS_REPORT } from './cost-savings/cost-savings-report.definition';
import { inject } from '@angular/core';
import { ReportFeatureDefinition, REPORT_RUNTIME } from '@app/v1/reports/shared/workbench/report-runtime.models';
import { PendingReportStageComponent } from '@app/v1/reports/shared/workbench/pending-stage/pending-report-stage.component';
import { FACILITY_ANALYSIS_REPORT } from './analysis/analysis-report.definition';
import { FACILITY_DATA_QUALITY_REPORT } from './data-quality/data-quality-report.definition';
import { FACILITY_MODELING_REPORT } from './modeling/modeling-report.definition';
import { FACILITY_EMISSION_FACTORS_REPORT } from './emission-factors/emission-factors-report.definition';
import { FACILITY_SAVINGS_REPORT } from './savings/facility-savings-report.definition';
import { FacilityReportEditor } from './workbench/editing/facility-report-editor.service';
import { FacilityReportSetupComponent } from './workbench/setup/facility-report-setup.component';

export const FACILITY_REPORT_FEATURES: readonly ReportFeatureDefinition[] = [FACILITY_ANALYSIS_REPORT, FACILITY_DATA_QUALITY_REPORT,
  FACILITY_MODELING_REPORT, FACILITY_EMISSION_FACTORS_REPORT, FACILITY_SAVINGS_REPORT, FACILITY_COST_SAVINGS_REPORT];
export const PENDING_FACILITY_REPORT: ReportFeatureDefinition = {
  type: 'pending', providers: [FacilityReportEditor,
    { provide: REPORT_RUNTIME, useFactory: () => ({ editor: inject(FacilityReportEditor), gateSetup: false }) }],
  stages: { setup: FacilityReportSetupComponent, 'data-checks': PendingReportStageComponent, report: PendingReportStageComponent }
};
