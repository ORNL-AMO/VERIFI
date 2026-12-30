import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { AccountReportSharedModule } from '../shared/account-report-shared.module';
import { PerformanceSetupComponent } from './setup/performance-setup.component';
import { PerformanceDataChecksComponent } from './data-checks/performance-data-checks.component';
import { PerformancePreviewComponent } from './preview/performance-preview.component';
import { PerformanceTableComponent } from './table/performance-table.component';
import { PerformanceChartComponent } from './chart/performance-chart.component';
import { PerformanceRankingComponent } from './ranking/performance-ranking.component';
import { PerformanceOverviewComponent } from './overview/performance-overview.component';
import { RankedContributionChartComponent } from './ranked-contribution-chart/ranked-contribution-chart.component';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { UtilityHistoryComponent } from './utility-history/utility-history.component';
import { FacilityExplorerComponent } from './facility-explorer/facility-explorer.component';
import { FacilityDetailsComponent } from './facility-details/facility-details.component';
import { GroupChartsComponent } from './group-charts/group-charts.component';
import { GroupDetailsComponent } from './group-details/group-details.component';
import { DetailTablesComponent } from './detail-tables/detail-tables.component';
import { OverlayModule } from '@angular/cdk/overlay';
import { FacilitySelectComponent } from './facility-select/facility-select.component';

@NgModule({ declarations: [PerformanceSetupComponent, PerformanceDataChecksComponent, PerformancePreviewComponent, PerformanceTableComponent, PerformanceChartComponent, PerformanceRankingComponent, PerformanceOverviewComponent, RankedContributionChartComponent, UtilityHistoryComponent, FacilityExplorerComponent, FacilityDetailsComponent, GroupChartsComponent, GroupDetailsComponent, DetailTablesComponent, FacilitySelectComponent],
  imports: [CommonModule, ReactiveFormsModule, RouterModule, OverlayModule, EChartsChartDirective, IconComponent, PaginationComponent, ReportsSharedModule, AccountReportSharedModule] })
export class PerformanceReportModule { }
