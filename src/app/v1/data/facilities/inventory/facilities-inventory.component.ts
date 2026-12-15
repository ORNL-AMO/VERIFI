import { BrowseKey, rememberBrowseForm } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { FacilityStatusFilter, buildFacilityInventory, filterFacilityInventory } from './facility-inventory.view';
import { FACILITY_TABLE_COLUMNS, FacilityBrowseSort, FacilityTableColumnKey, isFacilitySortPreset } from './facility-table-sort.view';
import { inventoryColumnSort, nextInventoryColumnSort, orderInventoryTable } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import { INVENTORY_PAGE_SIZE_OPTIONS, InventoryTile } from '@app/v1/shared/inventory/inventory.models';
import { InventoryViewState } from '@app/v1/shared/inventory/inventory-view-state';
import { EnergyUsesWorkspaceService } from '@app/v1/data/energy-uses/energy-uses-workspace.service';
import { facilityTiles } from '@app/v1/data/inventory/data-inventory-tiles.view';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import { buildFacilityPortfolioResources, FACILITY_PORTFOLIO_RESOURCES, FacilityPortfolioDestination } from './facility-portfolio-resources.view';

@Component({
  selector: 'app-facilities-inventory',
  templateUrl: './facilities-inventory.component.html',
  styleUrls: ['./facilities-inventory.component.css'],
  providers: [EnergyUsesWorkspaceService],
  standalone: false
})
export class FacilitiesInventoryComponent {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly status = inject(WorkspaceStatusService);
  private readonly energyUses = inject(EnergyUsesWorkspaceService);
  readonly navigation = inject(WorkspaceNavigationService);
  private readonly router = inject(Router);
  readonly filtersForm = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    status: new FormControl<FacilityStatusFilter>('all', { nonNullable: true }),
    sort: new FormControl<FacilityBrowseSort>('defined', { nonNullable: true })
  });
  readonly browseKey = computed<BrowseKey<'facilities'> | undefined>(() => {
    const account = this.workspace.account();
    return account ? { accountGuid: account.guid, kind: 'facilities', facilityGuid: this.navigation.inventoryFacilityGuid() } : undefined;
  });
  readonly filters = rememberBrowseForm(this.browseKey, this.filtersForm);
  readonly pageSizes = INVENTORY_PAGE_SIZE_OPTIONS;
  readonly tableColumns = FACILITY_TABLE_COLUMNS;
  readonly columnSort = computed(() => inventoryColumnSort(this.filters().sort, this.tableColumns));
  readonly browseReady = computed(() => this.workspace.canWrite() && !['idle', 'evaluating'].includes(this.status.state()) && this.inventory.ready());
  readonly navigationError = signal('');
  readonly facilityInput = computed(() => ({
    facilities: orderFacilities(this.workspace.facilities(), this.workspace.account()?.portfolioFacilityOrder), meters: this.workspace.meters(), meterData: this.workspace.meterData(),
    predictors: this.workspace.predictors(), predictorData: this.workspace.predictorData(),
    equipment: this.workspace.energyUseEquipment(),
    findings: this.status.items(), statusState: this.status.state()
  }));
  readonly facilitySummaries = computed(() => {
    const guid = this.navigation.inventoryFacilityGuid();
    return buildFacilityInventory(this.facilityInput()).filter(item => !guid || item.facility.guid === guid);
  });
  readonly filteredSummaries = computed(() => {
    const filters = this.filters();
    return filterFacilityInventory(this.facilitySummaries(), filters.search, filters.status, isFacilitySortPreset(filters.sort) ? filters.sort : 'defined');
  });

  private readonly baseTiles = computed(() => facilityTiles(this.filteredSummaries(), this.facilityInput(), this.navigation));
  private readonly portfolioResources = computed(() => {
    const account = this.workspace.account();
    return account && buildFacilityPortfolioResources(account, this.workspace.facilities(), this.energyUses.groups(),
      this.workspace.facilityAnalyses(), this.workspace.facilityReports(), this.navigation);
  });
  readonly tiles = computed<readonly InventoryTile[]>(() => {
    const sort = this.columnSort();
    const base = this.baseTiles();
    const extra = this.inventory.detail() === 'table' || FACILITY_PORTFOLIO_RESOURCES.some(column => column.key === sort?.column.key)
      ? this.portfolioResources() : undefined;
    const tiles = extra ? base.map(tile => ({ ...tile, facilityPortfolioResources: extra.get(tile.guid) })) : base;
    return sort ? orderInventoryTable(tiles, sort) : tiles;
  });
  readonly inventory: InventoryViewState = new InventoryViewState(this.browseKey, this.tiles, computed(() => this.facilitySummaries().map(item => item.facility.guid)), computed(() => ({ ...this.filters(), facility: this.navigation.inventoryFacilityGuid() })), this.workspace.canWrite);
  readonly browseIds = this.inventory.visibleIds;

  async navigateRoute(route: readonly string[]): Promise<void> {
    this.navigationError.set('');
    try { await this.router.navigate([...route]); } catch { this.navigationError.set('The facility could not be opened. Please try again.'); }
  }

  openFacilityInventory(destination: FacilityPortfolioDestination): void {
    const { facilityGuid, resource } = destination;
    if (resource === 'analysis' || resource === 'reports') {
      void this.navigation.openFacilityInventory(facilityGuid, resource);
    } else {
      void this.navigation.changeFacilityScope({ kind: 'facility', facilityGuid }, resource);
    }
  }

  clearFilters(): void { this.filtersForm.reset({ search: '', status: 'all', sort: 'defined' }); }

  sortColumn(key: FacilityTableColumnKey): void {
    this.filtersForm.controls.sort.setValue(nextInventoryColumnSort(key, this.columnSort()));
  }
}
