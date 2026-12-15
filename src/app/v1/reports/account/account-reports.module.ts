import { AccountSavingsReportModule } from './savings/account-savings-report.module';
import { AccountEmissionFactorsReportModule } from './emission-factors/emission-factors-report.module';
import { EmissionsReportModule } from './emissions/emissions-report.module';
import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ReportsSharedModule } from '../shared/reports-shared.module';
import { ReportsInventoryModule } from '../inventory/reports-inventory.module';
import { AccountReportSharedModule } from './shared/account-report-shared.module';
import { AccountModelingReportModule } from './modeling/modeling-report.module';
import { BetterPlantsReportModule } from './better-plants/better-plants-report.module';
import { PerformanceReportModule } from './performance/performance-report.module';
import { AccountReportWorkbenchComponent } from './workbench/account-report-workbench.component';
import { AccountReportSetupComponent } from './workbench/setup/account-report-setup.component';

@NgModule({ declarations: [AccountReportWorkbenchComponent, AccountReportSetupComponent],
  imports: [AccountSavingsReportModule, CommonModule, ReactiveFormsModule, RouterModule, ReportsSharedModule, ReportsInventoryModule, AccountReportSharedModule, BetterPlantsReportModule, AccountEmissionFactorsReportModule, AccountModelingReportModule, EmissionsReportModule, PerformanceReportModule] })
export class AccountReportsModule { }
