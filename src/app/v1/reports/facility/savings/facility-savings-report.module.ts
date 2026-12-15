import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { SavingsReportSharedModule } from '@app/v1/reports/shared/savings/savings-report-shared.module';
import { AnalysisDetailsSlideoutComponent } from '@app/v1/analysis/facility/details/analysis-details-slideout.component';
import { SavingsSetupComponent } from './setup/savings-setup.component';
import { SavingsDataChecksComponent } from './data-checks/savings-data-checks.component';
import { SavingsPreviewComponent } from './preview/savings-preview.component';

@NgModule({
  declarations: [SavingsSetupComponent, SavingsDataChecksComponent, SavingsPreviewComponent],
  imports: [CommonModule, ReactiveFormsModule, RouterModule, ReportsSharedModule, SavingsReportSharedModule, AnalysisDetailsSlideoutComponent]
})
export class FacilitySavingsReportModule {}
