import { HomeMapAssets } from './home-map-assets.service';
import { HomePortfolioMapComponent } from './portfolio-map/portfolio-map.component';
import { HomeEquipmentData } from './home-equipment-data.service';
import { HomeEquipmentComponent } from './equipment/equipment.component';
import { HomeOwnerSummaryComponent } from './owner-summary/owner-summary.component';
import { HomeUtilityChartComponent } from './utility-chart/utility-chart.component';
import { HomeEmissionsProjection } from './home-emissions.service';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { HomeUtilitiesComponent } from './utilities/utilities.component';
import { HomeActionsComponent } from './actions/actions.component';
import { HomeGoalsComponent } from './goals/goals.component';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { HomeDateContext } from './home-date-context.service';
import { HomeDisplayControlsComponent } from './display-controls/display-controls.component';
import { HomeChartComponent } from './home-chart/home-chart.component';
import { VisualizationRuntimeModule } from '@app/v1/visualizations/visualization-runtime.module';
import { PreviewModule } from '@app/v1/visualizations/preview/preview.module';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { ResourcePickerModule } from '@app/v1/visualizations/shared/resource-picker/resource-picker.module';
import { HomeWidgetCardComponent } from './widget-card/widget-card.component';
import { HomeWidgetAdderComponent } from './widget-adder/widget-adder.component';
import { HomeWidgetBoardComponent } from './widget-board/widget-board.component';
import { NgModule } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { ReactiveFormsModule } from '@angular/forms';
import { ConfirmationDialogComponent } from '@app/v1/shared/a11y/confirmation-dialog.component';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { HomeDashboardComponent } from './dashboard/dashboard.component';
import { HomeNavComponent } from './home-nav/home-nav.component';
import { PageIdentityComponent } from '@app/v1/shared/page-identity/page-identity.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';

@NgModule({ providers: [HomeDateContext, HomeEmissionsProjection, HomeEquipmentData, HomeMapAssets], declarations: [HomePortfolioMapComponent, HomeEquipmentComponent, HomeOwnerSummaryComponent, HomeUtilityChartComponent, HomeUtilitiesComponent, HomeActionsComponent, HomeGoalsComponent, HomeDisplayControlsComponent, HomeChartComponent, HomeDashboardComponent, HomeNavComponent, HomeWidgetCardComponent, HomeWidgetAdderComponent, HomeWidgetBoardComponent], imports: [PageIdentityComponent, IconComponent, WorkspaceSlideoutComponent, EChartsChartDirective, PaginationComponent, VisualizationRuntimeModule, PreviewModule, DragDropModule, ResourcePickerModule, CommonModule, RouterModule, ReactiveFormsModule, PortalModule, ConfirmationDialogComponent], exports: [HomeDashboardComponent, HomeNavComponent] })
export class HomeModule { }
