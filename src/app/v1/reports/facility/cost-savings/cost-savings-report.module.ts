import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { BlendedEnergyRateComponent } from './blended-energy-rate/blended-energy-rate.component';
import { PortalModule } from '@angular/cdk/portal';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { SavingsReportSharedModule } from '@app/v1/reports/shared/savings/savings-report-shared.module';
import { AnalysisDetailsSlideoutComponent } from '@app/v1/analysis/facility/details/analysis-details-slideout.component';
import { CostSavingsSetupComponent } from './setup/cost-savings-setup.component';
import { CostSavingsDataChecksComponent } from './data-checks/cost-savings-data-checks.component';
import { CostSavingsPreviewComponent } from './preview/cost-savings-preview.component';
import { CostRateInputComponent } from './cost-rate-input/cost-rate-input.component';

@NgModule({
  declarations: [CostRateInputComponent, BlendedEnergyRateComponent, CostSavingsSetupComponent, CostSavingsDataChecksComponent, CostSavingsPreviewComponent],
  imports: [IconComponent, PortalModule, WorkspaceSlideoutComponent, CommonModule, ReactiveFormsModule, RouterModule, ReportsSharedModule, SavingsReportSharedModule, AnalysisDetailsSlideoutComponent]
})
export class CostSavingsReportModule {}
