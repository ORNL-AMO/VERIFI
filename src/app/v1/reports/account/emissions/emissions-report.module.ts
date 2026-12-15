import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { EmissionsReportSetupComponent } from './setup/emissions-report-setup.component';
import { EmissionsReportPreviewComponent } from './preview/emissions-report-preview.component';
import { EmissionsReportTableComponent } from './table/emissions-report-table.component';

@NgModule({ declarations: [EmissionsReportSetupComponent, EmissionsReportPreviewComponent, EmissionsReportTableComponent],
  imports: [CommonModule, ReactiveFormsModule, ReportsSharedModule, EChartsChartDirective, IconComponent] })
export class EmissionsReportModule {}
