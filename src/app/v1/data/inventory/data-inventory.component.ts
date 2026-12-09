import { TemplatePortal } from '@angular/cdk/portal';
import { Component, DestroyRef, OnDestroy, TemplateRef, ViewChild, ViewContainerRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NavigationExtras, Router } from '@angular/router';
import { WeatherPredictorSetupRequest } from '@app/v1/data/predictors/models/predictor-creation.models';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { AccountPortfolioTab } from '@app/v1/routing/workspace-route';
import { BrowseHeaderDirective } from '@app/v1/shared/navigation/browse-header/browse-header.directive';
import { IconName } from '@app/v1/shared/icons/icon-registry';

import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';

import { inventoryScopeBreadcrumbs, PageBreadcrumb } from '@app/v1/shared/page-identity/page-identity.component';
import { InventoryHeaderActionsRegistry } from './inventory-header-actions.service';

interface PortfolioTotals {
  readonly facilities: number;
}

@Component({
  selector: 'app-data-inventory',
  templateUrl: './data-inventory.component.html',
  styleUrls: ['./data-inventory.component.css'],
  standalone: false,
  providers: [InventoryHeaderActionsRegistry]
})
export class DataInventoryComponent implements OnDestroy {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly navigation = inject(WorkspaceNavigationService);
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly modalPortal = inject(ModalPortalService);
  private readonly viewContainerRef = inject(ViewContainerRef);

  private readonly sticky = viewChild(BrowseHeaderDirective);

  @ViewChild('createFacilityDrawer') private readonly createFacilityDrawer!: TemplateRef<unknown>;

  @ViewChild('createMeterDrawer') private readonly createMeterDrawer!: TemplateRef<unknown>;
  private readonly meterDrawerContext = signal<string | undefined>(undefined);

  @ViewChild('createPredictorDrawer') private readonly createPredictorDrawer!: TemplateRef<unknown>;
  @ViewChild('weatherReadingsUpdateDrawer') private readonly weatherReadingsUpdateDrawer!: TemplateRef<unknown>;
  private readonly predictorDrawerContext = signal<string | undefined>(undefined);
  private readonly weatherReadingsUpdateContext = signal<string | undefined>(undefined);
  private readonly facilityDrawerContext = signal<string | undefined>(undefined);
  readonly isCreatePredictorDrawerOpen = signal(false);
  readonly isWeatherReadingsUpdateOpen = computed(() => this.weatherReadingsUpdateContext() !== undefined
    && this.weatherReadingsUpdateContext() === this.creationContext());
  readonly isPredictors = computed(() => this.activeContent() === 'predictors');

  readonly account = this.workspace.account;
  readonly canWrite = this.workspace.canWrite;
  readonly hasPending = this.workspace.hasPending;
  readonly activeContent = computed(() => this.navigation.activePortfolioTab() || 'facilities');
  readonly isFacilities = computed(() => this.activeContent() === 'facilities');
  readonly isMeters = computed(() => this.activeContent() === 'meters');
  private readonly headerActions = inject(InventoryHeaderActionsRegistry);
  readonly exportAction = computed(() => {
    const action = this.headerActions.exportAction();
    return action?.resource === this.activeContent() ? action : undefined;
  });
  readonly creationAction = computed(() => {
    const action = this.headerActions.creation();
    return action?.resource === this.activeContent() ? action : undefined;
  });
  readonly selectionActions = computed(() => {
    const actions = this.headerActions.current();
    return actions?.resource === this.activeContent() ? actions : undefined;
  });
  readonly canSelectItems = computed(() => {
    return this.selectionActions()?.canToggle() ?? false;
  });
  readonly dataValidationRoute = computed(() => {
    const facilityGuid = this.navigation.inventoryFacilityGuid();
    const account = this.account();
    return facilityGuid ? this.navigation.facilitySettingsRoute(facilityGuid, 'data-validation')
      : account ? this.navigation.accountSettingsRoute(account.guid, 'data-validation') : [];
  });
  readonly title = computed(() => ({
    facilities: 'Facilities', meters: 'Meters', predictors: 'Predictors',
    'energy-uses': 'Energy Uses'
  })[this.activeContent()]);
  readonly headerIcon = computed<IconName>(() => ({
    facilities: 'facility', meters: 'meter', predictors: 'predictor',
    'energy-uses': 'tools'
  } satisfies Record<AccountPortfolioTab, IconName>)[this.activeContent()]);
  readonly isCreateMeterDrawerOpen = signal(false);
  readonly headerGapCollapsed = computed(() => this.sticky()?.collapsed() ?? false);
  readonly breadcrumbs = computed<readonly PageBreadcrumb[]>(() => {
    return inventoryScopeBreadcrumbs(this.account()?.name ?? 'Account',
      this.workspace.facilities().find(facility => facility.guid === this.navigation.inventoryFacilityGuid())?.name, this.navigation.isSingleSiteWorkspace());
  });
  readonly meterNavigationError = signal('');
  readonly isCreateFacilityDrawerOpen = signal(false);
  private readonly creationContext = computed(() => JSON.stringify([
    this.account()?.guid, this.activeContent(), this.navigation.inventoryFacilityGuid()
  ]));
  // Adding the first facility can resolve a single-site account's implicit scope.
  // Facility creation belongs to the account and survives that committed change.
  private readonly facilityCreationContext = computed(() => JSON.stringify([this.account()?.guid, this.activeContent()]));

  constructor() {
    const unregister = inject(UnsavedChangesService).register(() => false, () => {},
      () => this.isCreateFacilityDrawerOpen() || this.isCreateMeterDrawerOpen() || this.isCreatePredictorDrawerOpen()
        || this.isWeatherReadingsUpdateOpen());
    inject(DestroyRef).onDestroy(unregister);
    effect(() => {
      if (this.isCreatePredictorDrawerOpen() && this.creationContext() !== this.predictorDrawerContext()) this.closeCreatePredictorDrawer();
    });
    effect(() => {
      const context = this.weatherReadingsUpdateContext();
      if (context && context !== this.creationContext()) this.closeWeatherReadingsUpdate();
    });
    effect(() => {
      if (this.isCreateMeterDrawerOpen()
        && this.creationContext() !== this.meterDrawerContext()) {
        this.closeCreateMeterDrawer();
      }
    });
    effect(() => {
      if (this.isCreateFacilityDrawerOpen() && this.facilityCreationContext() !== this.facilityDrawerContext()) this.closeCreateFacilityDrawer();
    });
  }

  openCreateMeterDrawer(): void {
    if (!this.isMeters() || !this.canWrite() || this.hasPending() || !this.totals().facilities) { return; }
    this.meterNavigationError.set('');
    this.meterDrawerContext.set(this.creationContext());
    this.isCreateMeterDrawerOpen.set(true);
    this.modalPortal.show(new TemplatePortal(this.createMeterDrawer, this.viewContainerRef));
  }

  closeCreateMeterDrawer(): void {
    this.isCreateMeterDrawerOpen.set(false);
    this.modalPortal.hide();
  }

  async openCreatedMeter(meter: IdbUtilityMeter): Promise<void> {
    const context = this.meterDrawerContext();
    if (!this.isCurrentCreation(context) || !this.isCreateMeterDrawerOpen() || meter.accountId !== this.account()?.guid) return;
    this.closeCreateMeterDrawer();
    await this.navigateCreatedResource(this.navigation.facilityMeterRoute(meter.facilityId, meter.guid, 'settings'),
      'Meter added. Its settings could not be opened; select the meter from the list to continue.', context);
  }

  openCreatePredictorDrawer(): void {
    if (!this.isPredictors() || !this.canWrite() || this.hasPending() || !this.totals().facilities) return;
    this.meterNavigationError.set(''); this.predictorDrawerContext.set(this.creationContext());
    this.isCreatePredictorDrawerOpen.set(true); this.modalPortal.show(new TemplatePortal(this.createPredictorDrawer, this.viewContainerRef));
  }
  closeCreatePredictorDrawer(): void { this.isCreatePredictorDrawerOpen.set(false); this.modalPortal.hide(); }

  openWeatherReadingsUpdate(): void {
    if (!this.isPredictors() || !this.canWrite() || this.hasPending() || !this.totals().facilities) return;
    this.weatherReadingsUpdateContext.set(this.creationContext());
    this.modalPortal.show(new TemplatePortal(this.weatherReadingsUpdateDrawer, this.viewContainerRef));
  }

  closeWeatherReadingsUpdate(): void {
    this.weatherReadingsUpdateContext.set(undefined);
    this.modalPortal.hide();
  }

  async openCreatedPredictor(predictor: IdbPredictor): Promise<void> {
    const context = this.predictorDrawerContext();
    if (!this.isCurrentCreation(context) || !this.isCreatePredictorDrawerOpen() || predictor.accountId !== this.account()?.guid) return;
    this.closeCreatePredictorDrawer();
    await this.navigateCreatedResource(this.navigation.facilityPredictorRoute(predictor.facilityId, predictor.guid, 'settings'),
      'Predictor added. Select it from the list to open its settings.', context);
  }
  async openNewWeatherPredictors(request: WeatherPredictorSetupRequest): Promise<void> {
    const context = this.predictorDrawerContext();
    if (!this.isCurrentCreation(context) || !this.isCreatePredictorDrawerOpen()) return;
    this.closeCreatePredictorDrawer();
    if (!this.workspace.facilities().some(item => item.guid === request.facilityGuid && item.accountId === this.account()?.guid)) return;
    await this.navigateCreatedResource(this.navigation.facilityWeatherPredictorCreateRoute(request.facilityGuid),
      'Weather setup could not be opened. Please try again.', context, false,
      { queryParams: { weatherType: request.weatherDataTypes, selectStation: true } });
  }

  ngOnDestroy(): void {
    this.modalPortal.hide();
  }

  readonly totals = computed<PortfolioTotals>(() => {
    return {
      facilities: this.workspace.facilities().length,
    };
  });

  openCreateFacilityDrawer(): void {
    if (!this.canWrite() || this.hasPending()) {
      return;
    }
    this.meterNavigationError.set('');
    this.facilityDrawerContext.set(this.facilityCreationContext());
    this.isCreateFacilityDrawerOpen.set(true);
    this.modalPortal.show(new TemplatePortal(this.createFacilityDrawer, this.viewContainerRef));
  }

  closeCreateFacilityDrawer(): void {
    this.isCreateFacilityDrawerOpen.set(false);
    this.modalPortal.hide();
  }

  async openCreatedFacility(facility: IdbFacility): Promise<void> {
    const context = this.facilityDrawerContext();
    if (!this.isCurrentCreation(context, true) || !this.isCreateFacilityDrawerOpen() || facility.accountId !== this.account()?.guid) return;
    this.closeCreateFacilityDrawer();
    await this.navigateCreatedResource(this.navigation.facilitySettingsRoute(facility.guid),
      'Facility added. Its settings could not be opened; select the facility from the list to continue.', context, true);
  }

  private isCurrentCreation(context: string | undefined, accountOwned = false): context is string {
    return !this.destroyRef.destroyed && context !== undefined
      && context === (accountOwned ? this.facilityCreationContext() : this.creationContext());
  }

  private async navigateCreatedResource(route: string[], message: string, context: string, accountOwned = false, extras?: NavigationExtras): Promise<void> {
    try {
      const opened = extras ? await this.router.navigate(route, extras) : await this.router.navigate(route);
      if (!opened && this.isCurrentCreation(context, accountOwned)) this.meterNavigationError.set(message);
    } catch {
      if (this.isCurrentCreation(context, accountOwned)) this.meterNavigationError.set(message);
    }
  }

}
