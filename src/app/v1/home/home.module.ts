import { HomeUtilityRequests } from './display/home-utility-requests.service';
import { HomeMapAssets } from './display/home-map-assets.service';
import { HomePortfolioMapComponent } from './widgets/portfolio-map/portfolio-map.component';
import { HomeEquipmentData } from './widgets/equipment/home-equipment-data.service';
import { HomeEquipmentComponent } from './widgets/equipment/equipment.component';
import { HomeOwnerSummaryComponent } from './widgets/owner-summary/owner-summary.component';
import { HomeUtilityChartComponent } from './widgets/utilities/utility-chart/utility-chart.component';
import { HomeEmissionsProjection } from './widgets/utilities/home-emissions.service';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { HomeUtilitiesComponent } from './widgets/utilities/utilities.component';
import { HomeActionsComponent } from './widgets/actions/actions.component';
import { HomeGoalsComponent } from './widgets/goals/goals.component';
import { HomeOverviewComponent } from './screens/overview/overview.component';
import { EnergyConsumptionComponent } from './screens/energy-consumption/energy-consumption.component';
import { EnergyChartComponent } from './screens/energy-consumption/energy-chart/energy-chart.component';
import { EnergyFacilityLinkDirective } from './screens/energy-consumption/energy-facility-link.directive';
import { HomeRecentActivityComponent } from './screens/overview/recent-activity/recent-activity.component';
import { HomeFacilityTotalsComponent } from './screens/overview/facility-totals/facility-totals.component';
import { HomeFacilityMapComponent } from './screens/overview/facility-map/facility-map.component';
import { HomeUtilityTreemapComponent } from './screens/overview/utility-treemap/utility-treemap.component';
import { HomeQuickLinksComponent } from './screens/overview/quick-links/quick-links.component';
import { HomeTransferActionsComponent } from './dashboard/transfer-actions/transfer-actions.component';
import { ImportFacilityBackupComponent } from '@app/v1/facility/settings/backup/import-facility-backup.component';
import { PaginationComponent } from '@app/v1/shared/pagination/pagination.component';
import { HomeDateContext } from './display/home-date-context.service';
import { HomeDisplayControlsComponent } from './display/display-controls/display-controls.component';
import { HomeChartComponent } from './widgets/home-chart/home-chart.component';
import { VisualizationRuntimeModule } from '@app/v1/visualizations/visualization-runtime.module';
import { PreviewModule } from '@app/v1/visualizations/preview/preview.module';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { ResourcePickerModule } from '@app/v1/visualizations/shared/resource-picker/resource-picker.module';
import { HomeWidgetCardComponent } from './widgets/widget-card/widget-card.component';
import { HomeWidgetAdderComponent } from './widgets/widget-adder/widget-adder.component';
import { HomeWidgetBoardComponent } from './widgets/widget-board/widget-board.component';
import { NgModule } from '@angular/core';
import { PortalModule } from '@angular/cdk/portal';
import { ReactiveFormsModule } from '@angular/forms';
import { ConfirmationDialogComponent } from '@app/v1/shared/a11y/confirmation-dialog.component';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { HomeDashboardComponent } from './dashboard/dashboard.component';
import { HomeNavComponent } from './navigation/home-nav/home-nav.component';
import { HomeScreenPlaceholderComponent } from './screens/screen-placeholder/screen-placeholder.component';
import { PageIdentityComponent } from '@app/v1/shared/page-identity/page-identity.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { WorkspaceBottomSheetComponent } from '@app/v1/shared/workspace-bottom-sheet/workspace-bottom-sheet.component';

@NgModule({
  providers: [HomeDateContext, HomeEmissionsProjection, HomeEquipmentData, HomeMapAssets, HomeUtilityRequests],
  declarations: [
    HomeDashboardComponent, HomeNavComponent, HomeScreenPlaceholderComponent,
    HomeOverviewComponent, EnergyConsumptionComponent, EnergyChartComponent, HomeQuickLinksComponent, HomeFacilityTotalsComponent, HomeFacilityMapComponent,
    HomeUtilityTreemapComponent, HomeRecentActivityComponent,
    HomeTransferActionsComponent, HomeDisplayControlsComponent,
    HomeWidgetBoardComponent, HomeWidgetCardComponent, HomeWidgetAdderComponent,
    HomePortfolioMapComponent, HomeEquipmentComponent, HomeOwnerSummaryComponent, HomeUtilityChartComponent,
    HomeUtilitiesComponent, HomeActionsComponent, HomeGoalsComponent, HomeChartComponent
  ],
  imports: [
    PageIdentityComponent, IconComponent, WorkspaceSlideoutComponent, WorkspaceBottomSheetComponent, ImportFacilityBackupComponent, EChartsChartDirective, EnergyFacilityLinkDirective,
    PaginationComponent, VisualizationRuntimeModule, PreviewModule, DragDropModule, ResourcePickerModule,
    CommonModule, RouterModule, ReactiveFormsModule, PortalModule, ConfirmationDialogComponent
  ],
  exports: [HomeDashboardComponent, HomeNavComponent]
})
export class HomeModule { }
