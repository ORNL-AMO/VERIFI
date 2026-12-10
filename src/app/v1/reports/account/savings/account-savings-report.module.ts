import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { SavingsReportSharedModule } from '@app/v1/reports/shared/savings/savings-report-shared.module';
import { AccountReportSharedModule } from '../shared/account-report-shared.module';
import { AccountSavingsSetupComponent } from './setup/savings-setup.component';
import { AccountSavingsDataChecksComponent } from './data-checks/savings-data-checks.component';
import { AccountSavingsPreviewComponent } from './preview/savings-preview.component';

@NgModule({
  declarations: [AccountSavingsSetupComponent, AccountSavingsDataChecksComponent, AccountSavingsPreviewComponent],
  imports: [CommonModule, ReactiveFormsModule, RouterModule, ReportsSharedModule, SavingsReportSharedModule, AccountReportSharedModule]
})
export class AccountSavingsReportModule {}
