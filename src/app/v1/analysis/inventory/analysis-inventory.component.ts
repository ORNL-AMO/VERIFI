import { AnalysisDeletionPreview, analysisDeletionBlockedReason } from '@data/account-workspace/analysis-deletion';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { AnalysisBulkDeletionService } from '../deletion/analysis-bulk-deletion.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import { AnalysisComparisonState, AnalysisComparisonOption } from '@app/v1/analysis/comparison/analysis-comparison-state';
import { AnalysisComparisonSheetComponent } from '@app/v1/analysis/comparison/analysis-comparison-sheet/analysis-comparison-sheet.component';
import { InventoryChartDockComponent } from '@app/v1/shared/charts/inventory-chart-dock/inventory-chart-dock.component';
import { TemplatePortal } from '@angular/cdk/portal';
import { Component, DestroyRef, ElementRef, Injector, OnDestroy, TemplateRef, ViewChild, ViewContainerRef, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { DataEmptyStateComponent } from '@app/v1/shared/data-empty-state/data-empty-state.component';
import { AccountAnalysisDetailsSlideoutComponent } from '../account/details/account-analysis-details-slideout.component';
import { ConfirmationDialogComponent } from '@app/v1/shared/a11y/confirmation-dialog.component';
import { analysisOutcomeDisplay } from '@app/v1/shared/analysis-results/analysis-outcome-summary';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { InventoryGridComponent } from '@app/v1/shared/inventory/inventory-grid/inventory-grid.component';
import { InventoryTableComponent } from '@app/v1/shared/inventory/inventory-table/inventory-table.component';
import { inventoryColumnSort, nextInventoryColumnSort, orderInventoryTable } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import { INVENTORY_PAGE_SIZE_OPTIONS, InventoryTileActionRequest, InventoryTileMenuAction } from '@app/v1/shared/inventory/inventory.models';
import { BrowseFilters, BrowseKey, rememberBrowseForm } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { BrowsePositionDirective } from '@app/v1/shared/navigation/browse-state/browse-position.directive';
import { BrowseHeaderDirective } from '@app/v1/shared/navigation/browse-header/browse-header.directive';
import { PageIdentityComponent, inventoryScopeBreadcrumbs } from '@app/v1/shared/page-identity/page-identity.component';
import { InventoryViewState } from '@app/v1/shared/inventory/inventory-view-state';
import { FacilityAnalysisActionsService } from '@app/v1/analysis/facility/facility-analysis-actions.service';
import { AnalysisDetailsSlideoutComponent } from '@app/v1/analysis/facility/details/analysis-details-slideout.component';
import { FacilityAnalysisComparisonComponent } from '@app/v1/analysis/facility/comparison/facility-analysis-comparison.component';
import { AnalysisInventoryWorkspaceService } from './analysis-inventory-workspace.service';
import { AccountAnalysisActionsService } from '../account/account-analysis-actions.service';
import { AnalysisInventoryResultsService } from './analysis-inventory-results.service';
import { AccountAnalysisInventoryCard } from '../account/account-analysis.models';
import { AnalysisDraftSlideoutComponent, AnalysisDraftFacility, AnalysisDraftRequest } from './analysis-draft-slideout/analysis-draft-slideout.component';
import { AccountAnalysisComparisonComponent } from '../account/comparison/account-analysis-comparison.component';
import { AnalysisInventoryEntry, AnalysisInventoryResultEntry, analysisInventoryTile, filterAnalysisInventory } from '@app/v1/analysis/inventory/analysis-inventory.models';
import { AnalysisInventoryRowComponent } from './analysis-inventory-row/analysis-inventory-row.component';
import { ANALYSIS_TABLE_COLUMNS, AnalysisTableColumnKey, isAnalysisSortPreset } from './analysis-table-sort.view';

@Component({
  selector: 'app-analysis-inventory', host: { class: 'v1-analysis-dashboard-host v1-inventory-dashboard-host' }, standalone: true,
  imports: [AnalysisComparisonSheetComponent, InventoryChartDockComponent, IconComponent, DataEmptyStateComponent, AccountAnalysisDetailsSlideoutComponent, ConfirmationDialogComponent, InventoryGridComponent,
    AnalysisDraftSlideoutComponent, AccountAnalysisComparisonComponent, AnalysisDetailsSlideoutComponent,
    FacilityAnalysisComparisonComponent, ReactiveFormsModule, BrowsePositionDirective, BrowseHeaderDirective, PageIdentityComponent, InventoryTableComponent, AnalysisInventoryRowComponent],
  providers: [AnalysisInventoryResultsService],
  templateUrl: './analysis-inventory.component.html', styleUrls: ['./analysis-inventory.css']
})
export class AnalysisInventoryComponent implements OnDestroy {
  @ViewChild('comparisonPanel', { static: true }) private comparisonPanel!: TemplateRef<unknown>;
  @ViewChild('activeConfirmation', { static: true }) private activeConfirmation!: TemplateRef<unknown>;
  @ViewChild('deleteConfirmation', { static: true }) private deleteConfirmation!: TemplateRef<unknown>;
  @ViewChild('bulkDeleteConfirmation', { static: true }) private bulkDeleteConfirmation!: TemplateRef<unknown>;
  @ViewChild('selectionToggle') private selectionToggle?: ElementRef<HTMLButtonElement>;
  @ViewChild('bulkDeleteTrigger') private bulkDeleteTrigger?: ElementRef<HTMLButtonElement>;
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly routeQuery = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly actions = inject(AccountAnalysisActionsService);
  private readonly facilityActions = inject(FacilityAnalysisActionsService);
  private readonly bulkDeletion = inject(AnalysisBulkDeletionService);
  private readonly modalPortal = inject(ModalPortalService);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private confirmationPortal?: TemplatePortal;
  private confirmationKind: 'active' | 'delete' | 'bulk-delete' | undefined;
  private dashboardContext: string | undefined;
  private actionGeneration = 0;
  readonly workspace = inject(AnalysisInventoryWorkspaceService);
  readonly results = inject(AnalysisInventoryResultsService);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly filtersForm = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    scope: new FormControl<BrowseFilters['analyses']['scope']>('all', { nonNullable: true }),
    category: new FormControl<BrowseFilters['analyses']['category']>('all', { nonNullable: true }),
    status: new FormControl<BrowseFilters['analyses']['status']>('all', { nonNullable: true }),
    sort: new FormControl<BrowseFilters['analyses']['sort']>('account-first', { nonNullable: true })
  });
  readonly browseKey = computed<BrowseKey<'analyses'> | undefined>(() => {
    const account = this.workspace.account();
    return account && this.workspace.workspaceState() === 'ready' && account.guid === this.navigation.routeState().accountGuid
      ? { kind: 'analyses', accountGuid: account.guid, facilityGuid: this.navigation.inventoryFacilityGuid() } : undefined;
  });
  private readonly rememberedFilters = rememberBrowseForm(this.browseKey, this.filtersForm);
  readonly scopedFacilityGuid = this.navigation.inventoryFacilityGuid;
  private readonly contextKey = computed(() => JSON.stringify([
    this.workspace.workspaceState() === 'switching' ? undefined : this.navigation.routeState().accountGuid,
    this.scopedFacilityGuid()
  ]));
  readonly showCategory = computed(() => this.scopedFacilityGuid()
    ? new Set(this.entries().map(entry => entry.card.category)).size > 1 : this.workspace.categories().length > 1);
  readonly showOwnership = computed(() => !this.navigation.isSingleSiteWorkspace());
  readonly tableColumns = computed(() => ANALYSIS_TABLE_COLUMNS.filter(column =>
    (column.key !== 'category' || this.showCategory()) && (column.key !== 'facility' || this.showOwnership())));
  readonly pageSizes = INVENTORY_PAGE_SIZE_OPTIONS;
  // A remembered category must never silently filter a dashboard with no category control.
  readonly filters = computed(() => {
    const filters = this.rememberedFilters();
    const column = inventoryColumnSort(filters.sort, ANALYSIS_TABLE_COLUMNS)?.column;
    const sort = column && !this.tableColumns().some(visible => visible.key === column.key) ? 'account-first' : filters.sort;
    return { ...filters, category: this.showCategory() ? filters.category : 'all' as const, sort,
      ...(this.scopedFacilityGuid() ? { scope: 'facility' as const, sort: sort === 'account-first' ? 'attention' as const : sort } : {}) };
  });
  readonly columnSort = computed(() => inventoryColumnSort(this.filters().sort, ANALYSIS_TABLE_COLUMNS));
  readonly effectiveSort = new FormControl<BrowseFilters['analyses']['sort']>('account-first', { nonNullable: true });
  readonly entries = computed(() => {
    const guid = this.scopedFacilityGuid();
    return this.workspace.entries().filter(entry => !guid || (entry.scope === 'facility' && entry.facility.guid === guid));
  });
  private readonly entriesByKey = computed(() => new Map(this.entries().map(entry => [entry.key, entry])));
  readonly comparisonOptions = computed<readonly AnalysisComparisonOption[]>(() => this.entries().map(entry => ({
    key: entry.key, scope: entry.scope, category: entry.card.category, facilityGuid: entry.scope === 'facility' ? entry.facility.guid : undefined,
    label: `${entry.card.analysis.name || 'Untitled analysis'} · ${entry.scope === 'account' ? 'Account analysis' : 'Facility analysis · ' + entry.ownerName}${this.showCategory() ? ' · ' + (entry.card.category === 'water' ? 'Water' : 'Energy') : ''}`
  })));
  readonly comparison = new AnalysisComparisonState(this.comparisonOptions, computed(() => this.browseKey() ? JSON.stringify([this.browseKey()!.accountGuid, this.scopedFacilityGuid()]) : undefined));
  readonly filteredEntries = computed(() => {
    const filters = this.filters();
    return filterAnalysisInventory(this.entries(), { ...filters, sort: isAnalysisSortPreset(filters.sort) ? filters.sort : 'name' });
  });
  private readonly selectionFilterKey = computed(() => JSON.stringify(this.filters()));
  private readonly selectionKeys = signal<readonly string[]>([]);
  readonly selecting = signal(false);
  private readonly matchingKeys = computed(() => new Set(this.filteredEntries().map(entry => entry.key)));
  readonly selected = computed(() => this.selectionKeys().filter(key => this.matchingKeys().has(key)));
  readonly bulkReview = signal<{ readonly accountGuid: string; readonly analyses: readonly AnalysisDeletionPreview[] } | undefined>(undefined);
  readonly bulkReviewInvalid = signal(false);
  readonly bulkRefreshRequired = signal(false);
  readonly bulkBlocked = computed(() => this.bulkReview()?.analyses.some(analysis => !!analysis.blockedReason) ?? false);
  private readonly baseTiles = computed(() => this.filteredEntries().map(entry => analysisInventoryTile(entry, undefined, this.workspace.meterGroups(), this.navigation, this.workspace.account()?.guid ?? '', this.workspace.statusState(), this.showCategory())));
  private readonly orderedTiles = computed(() => {
    const tiles = this.baseTiles();
    const sort = this.columnSort();
    return sort ? orderInventoryTable(tiles, sort) : tiles;
  });
  readonly inventory = new InventoryViewState(this.browseKey, this.orderedTiles, computed(() => this.entries().map(entry => entry.key)), computed(() => ({ ...this.filters(), facility: this.scopedFacilityGuid() })), this.workspace.canWrite);
  readonly visibleTiles = computed(() => {
    const tiles = this.inventory.visibleTiles();
    return this.inventory.detail() === 'table' ? tiles : tiles.map(tile => this.tile(this.entriesByKey().get(tile.guid)!));
  });
  readonly printTiles = computed(() => {
    const tiles = this.orderedTiles();
    return this.inventory.detail() === 'table' ? tiles : tiles.map(tile => this.tile(this.entriesByKey().get(tile.guid)!));
  });
  readonly detailsGuid = signal<string | undefined>(undefined);
  readonly comparisonGuids = this.comparison.selectedKeys;
  private readonly activeKey = signal<string | undefined>(undefined);
  private readonly deleteKey = signal<string | undefined>(undefined);
  readonly activeCandidate = computed(() => this.entries().find(entry => entry.key === this.activeKey()));
  readonly deleteCandidate = computed(() => this.entries().find(entry => entry.key === this.deleteKey()));
  readonly resultDemand = computed(() => {
    const keys = new Set([...this.comparisonGuids(), this.detailsGuid()]);
    const detail = this.inventory.detail();
    if (detail !== 'table') {
      const overrides = this.inventory.overrides();
      this.inventory.visibleTiles().forEach(tile => { if ((overrides[tile.guid] ?? detail) !== 'simple') keys.add(tile.guid); });
    }
    return this.browseKey() ? this.entries().filter(entry => keys.has(entry.key)) : [];
  });
  readonly browseReady = computed(() => !this.createOpen() && !!this.browseKey() && this.inventory.ready() && !['idle', 'evaluating'].includes(this.workspace.statusState())
    && this.resultDemand().every(entry => this.results.states()[entry.key]?.state !== 'loading' && !!this.results.states()[entry.key]));
  readonly resultEntries = computed<readonly AnalysisInventoryResultEntry[]>(() => this.entries().map(entry => {
    const outcome = this.results.states()[entry.key] ?? { state: 'loading' as const, message: 'Results not loaded' };
    return { ...entry, outcome, outcomeDisplay: analysisOutcomeDisplay(outcome, entry.card.category) };
  }));
  readonly detailsEntry = computed(() => this.resultEntries().find(entry => entry.key === this.detailsGuid()));
  readonly comparisonEntries = computed(() => this.comparison.complete() ? this.comparisonGuids().map(key => this.resultEntries().find(entry => entry.key === key)!).filter(Boolean) : []);
  readonly accountComparisonCards = computed<readonly AccountAnalysisInventoryCard[]>(() => this.comparisonEntries().flatMap(entry => entry.scope === 'account' ? [{ ...entry.card, outcome: entry.outcome, outcomeDisplay: entry.outcomeDisplay }] : []));
  readonly facilityComparison = computed(() => {
    const selected = this.comparisonEntries().filter(entry => entry.scope === 'facility');
    if (selected.length !== 2 || selected[0].scope !== 'facility') return undefined;
    const facility = selected[0].facility;
    return { facility, cards: selected.map(entry => ({ ...entry.card, outcome: entry.outcome, outcomeDisplay: entry.outcomeDisplay })),
      meterGroups: this.workspace.meterGroups().filter(group => group.facilityId === facility.guid),
      analyses: this.workspace.facilityAnalyses().filter(analysis => analysis.facilityId === facility.guid) };
  });
  readonly menuActions = computed<Readonly<Record<string, readonly InventoryTileMenuAction[]>>>(() => Object.fromEntries(this.entries().map(entry => {
    return [entry.key, [
      { id: 'details', label: 'View analysis details', icon: 'monocle' },
      { id: 'compare', label: 'Compare', icon: 'analysis' },
      ...(!entry.card.isActiveForReporting ? [{ id: 'active', label: `Set active for ${entry.scope} reporting`, icon: 'target', disabled: !this.canAct() }] : []),
      { id: 'copy', label: 'Copy analysis', icon: 'copy', disabled: !this.canAct() },
      { id: 'delete', label: 'Delete analysis', icon: 'delete', disabled: !this.canAct() }
    ] as InventoryTileMenuAction[]];
  })));
  readonly breadcrumbs = computed(() => inventoryScopeBreadcrumbs(this.workspace.account()?.name || 'Account',
    this.workspace.facilities().find(facility => facility.guid === this.scopedFacilityGuid())?.name, this.navigation.isSingleSiteWorkspace()));
  readonly title = 'Analysis';
  readonly countLabel = computed(() => {
    const entries = this.filteredEntries();
    return `${entries.length} of ${this.entries().length} analyses · ${entries.filter(entry => entry.scope === 'account').length} account · ${entries.filter(entry => entry.scope === 'facility').length} facility`;
  });
  readonly createOpen = signal(false);
  readonly creatingEnergyFromTodo = signal(false);
  private readonly todoBaseline = computed(() => {
    const guid = this.routeQuery().get('createEnergyFor');
    if (!guid || guid !== this.scopedFacilityGuid() || this.workspace.statusState() !== 'ready'
      || this.workspace.facilityAnalyses().some(analysis => analysis.facilityId === guid && analysis.analysisCategory === 'energy')) {
      return undefined;
    }
    const todo = this.workspace.statusItems().find(item => item.code === 'facility.analysis.energy.create' && item.entity.guid === guid);
    const year = todo?.evidence['baselineYear'];
    return typeof year === 'number' && Number.isInteger(year) ? year : undefined;
  });
  readonly saving = signal(false);
  readonly actionError = signal<string | undefined>(undefined);
  readonly canAct = computed(() => this.workspace.canWrite() && !this.workspace.hasPending() && !this.saving() && !!this.browseKey());
  readonly canToggleSelection = computed(() => this.canAct() && (this.selecting() || !!this.filteredEntries().length));
  readonly energyAvailable = computed(() => this.actions.categoryAvailable('energy'));
  readonly waterAvailable = computed(() => this.actions.categoryAvailable('water'));
  readonly creationFacilities = computed<readonly AnalysisDraftFacility[]>(() => orderFacilities(
    this.workspace.facilities(), this.workspace.account()?.portfolioFacilityOrder
  ).map(facility => ({
    guid: facility.guid, name: facility.name || 'Untitled facility',
    energyAvailable: this.facilityActions.categoryAvailable('energy', facility.guid),
    waterAvailable: this.facilityActions.categoryAvailable('water', facility.guid)
  })));
  readonly showCreationCategory = computed(() => this.workspace.categories().includes('water')
    || this.creationFacilities().some(facility => facility.waterAvailable));
  readonly activeEligibility = computed(() => {
    const entry = this.activeCandidate();
    return !entry ? undefined : entry.scope === 'account' ? this.actions.activeEligibility(entry.card.analysis) : this.facilityActions.activeEligibility(entry.card.analysis, entry.facility.guid);
  });
  readonly activeReplacement = computed(() => {
    const entry = this.activeCandidate();
    if (!entry) return undefined;
    return this.entries().find(other => other.key !== entry.key && other.scope === entry.scope && other.card.category === entry.card.category
      && other.card.isActiveForReporting && (entry.scope === 'account' || (other.scope === 'facility' && other.facility.guid === entry.facility.guid)));
  });
  readonly deleteBlockedReason = computed(() => {
    const entry = this.deleteCandidate();
    if (!entry) return '';
    return analysisDeletionBlockedReason(entry.scope, entry.card.linkedReports.length,
      entry.scope === 'facility' ? entry.card.bankingConsumers.length : 0);
  });

  constructor() {
    const unregister = inject(UnsavedChangesService).register(() => false, () => {}, () => this.saving() || this.createOpen() || !!this.confirmationKind);
    inject(DestroyRef).onDestroy(unregister);
    const sortSubscription = this.effectiveSort.valueChanges.subscribe(value => this.filtersForm.controls.sort.setValue(value));
    inject(DestroyRef).onDestroy(() => sortSubscription.unsubscribe());
    effect(() => this.effectiveSort.setValue(this.filters().sort, { emitEvent: false }));
    effect(() => this.results.setDemand(this.resultDemand()));
    effect(() => {
      // Reload temporarily drops the effective facility scope without changing the review's owner.
      if (this.workspace.workspaceState() === 'loading') return;
      const context = this.contextKey();
      if (context === this.dashboardContext) return;
      this.dashboardContext = context;
      untracked(() => this.resetTransientState());
    });
    let openedEnergyRequest: string | undefined;
    effect(() => {
      const guid = this.routeQuery().get('createEnergyFor') ?? undefined;
      if (!guid) openedEnergyRequest = undefined;
      if (!guid || guid === openedEnergyRequest || this.todoBaseline() === undefined || !this.canAct()) return;
      openedEnergyRequest = guid;
      untracked(() => {
        this.openCreate();
        this.creatingEnergyFromTodo.set(true);
      });
    });
    let previousSelectionFilters: string | undefined;
    effect(() => {
      if (!this.browseKey()) return;
      const filters = this.selectionFilterKey();
      if (filters === previousSelectionFilters) return;
      previousSelectionFilters = filters;
      untracked(() => this.clearSelection());
    });
    effect(() => {
      if (!this.browseKey()) return;
      const matchingKeys = this.matchingKeys();
      untracked(() => this.selectionKeys.update(keys => keys.some(key => !matchingKeys.has(key))
        ? keys.filter(key => matchingKeys.has(key)) : keys));
    });
  }

  private tile(entry: AnalysisInventoryEntry) {
    return analysisInventoryTile(entry, this.results.states()[entry.key], this.workspace.meterGroups(), this.navigation, this.workspace.account()?.guid ?? '', this.workspace.statusState(), this.showCategory());
  }
  clearFilters(): void { this.filtersForm.reset({ search: '', scope: 'all', category: 'all', status: 'all', sort: 'account-first' }); }
  sortColumn(key: AnalysisTableColumnKey): void {
    this.filtersForm.controls.sort.setValue(nextInventoryColumnSort(key, this.columnSort()));
  }
  async navigateRoute(route: readonly string[], isCurrent = () => !this.destroyRef.destroyed): Promise<void> {
    try {
      const opened = await this.router.navigate([...route]);
      if (!opened && isCurrent()) this.actionError.set('The analysis could not be opened. Select it from the list to continue.');
    } catch {
      if (isCurrent()) this.actionError.set('The analysis could not be opened. Select it from the list to continue.');
    }
  }
  open(entry: AnalysisInventoryEntry): void { void this.navigateRoute(this.tile(entry).route); }
  openCreate(): void {
    if (!this.canAct()) return;
    this.clearComparison();
    this.detailsGuid.set(undefined);
    this.actionError.set(undefined);
    this.creatingEnergyFromTodo.set(false);
    this.createOpen.set(true);
  }
  closeCreate(): void {
    if (this.saving()) return;
    this.createOpen.set(false);
    void this.clearCreateEnergyRequest();
  }

  private async clearCreateEnergyRequest(): Promise<void> {
    if (!this.creatingEnergyFromTodo()) return;
    this.creatingEnergyFromTodo.set(false);
    await this.router.navigate([], { relativeTo: this.route, queryParams: { createEnergyFor: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  async create(request: AnalysisDraftRequest): Promise<void> {
    const facilityGuid = this.scopedFacilityGuid();
    if (facilityGuid && (request.scope !== 'facility' || request.facilityGuid !== facilityGuid)) {
      this.actionError.set('Choose an analysis owned by the selected facility.');
      return;
    }
    const baseline = this.todoBaseline();
    if (this.creatingEnergyFromTodo() && baseline === undefined) {
      this.actionError.set('Energy analysis is no longer available from this To-do.');
      return;
    }
    await this.runAction(async isCurrent => {
      const analysis = request.scope === 'account'
        ? await this.actions.createAnalysis(request.category, request.name, request.useFacilityReportingAnalyses)
        : this.creatingEnergyFromTodo()
          ? await this.facilityActions.createAnalysis(request.category, request.facilityGuid, request.name, baseline)
          : await this.facilityActions.createAnalysis(request.category, request.facilityGuid, request.name);
      if (!isCurrent()) return;
      this.createOpen.set(false);
      // The write is complete; its workbench handoff can now pass the scope guard.
      this.saving.set(false);
      await this.clearCreateEnergyRequest();
      if (!isCurrent()) return;
      await this.navigateRoute(request.scope === 'account'
        ? this.navigation.accountAnalysisWorkbenchRoute(analysis.accountId, analysis.guid)
        : this.navigation.facilityAnalysisWorkbenchRoute(request.facilityGuid, analysis.guid), isCurrent);
    });
  }
  async copy(entry: AnalysisInventoryEntry): Promise<void> {
    await this.runAction(async isCurrent => {
      if (entry.scope === 'account') {
        const copy = await this.actions.copyAnalysis(entry.card.analysis.guid);
        if (isCurrent()) {
          this.saving.set(false);
          await this.navigateRoute(this.navigation.accountAnalysisWorkbenchRoute(copy.accountId, copy.guid), isCurrent);
        }
      } else {
        const copy = await this.facilityActions.copyAnalysis(entry.card.analysis.guid, entry.facility.guid);
        if (isCurrent()) {
          this.saving.set(false);
          await this.navigateRoute(this.navigation.facilityAnalysisWorkbenchRoute(entry.facility.guid, copy.guid), isCurrent);
        }
      }
    });
  }
  requestAction(request: InventoryTileActionRequest): void {
    const entry = this.entries().find(item => item.key === request.guid);
    if (!entry) return;
    if (request.action === 'details') { this.clearComparison(); this.createOpen.set(false); this.detailsGuid.set(entry.key); }
    if (request.action === 'compare') this.openComparison(entry);
    if (request.action === 'copy') void this.copy(entry);
    if (request.action === 'active') this.requestActive(entry);
    if (request.action === 'delete') this.requestDelete(entry);
  }
  requestActive(entry: AnalysisInventoryEntry): void {
    if (!this.canAct()) return;
    this.clearComparison(); this.detailsGuid.set(undefined); this.createOpen.set(false);
    this.actionError.set(undefined); this.activeKey.set(entry.key); this.confirmationKind = 'active';
    this.showConfirmation(this.activeConfirmation);
  }
  async confirmActive(): Promise<void> {
    const entry = this.activeCandidate();
    if (!entry || !this.activeEligibility()?.allowed) return;
    await this.runAction(async isCurrent => {
      if (entry.scope === 'account') await this.actions.setActiveAnalysis(entry.card.analysis.guid);
      else await this.facilityActions.setActiveAnalysis(entry.card.analysis.guid, entry.facility.guid);
      if (!isCurrent()) return;
      this.dismissActiveConfirmation();
      this.restoreTableActionFocus(entry.key, isCurrent);
    });
  }
  requestDelete(entry: AnalysisInventoryEntry): void {
    if (!this.canAct()) return;
    this.clearComparison(); this.detailsGuid.set(undefined); this.createOpen.set(false);
    this.actionError.set(undefined); this.deleteKey.set(entry.key); this.confirmationKind = 'delete';
    this.showConfirmation(this.deleteConfirmation);
  }
  async confirmDelete(): Promise<void> {
    const entry = this.deleteCandidate();
    if (!entry || this.deleteBlockedReason()) return;
    await this.runAction(async isCurrent => {
      if (entry.scope === 'account') await this.actions.deleteAnalysis(entry.card.analysis.guid);
      else await this.facilityActions.deleteAnalysis(entry.card.analysis.guid, entry.facility.guid);
      if (!isCurrent()) return;
      this.dismissDeleteConfirmation();
      this.detailsGuid.set(undefined);
      this.restoreTableActionFocus(entry.key, isCurrent);
    });
  }
  openComparison(entry?: AnalysisInventoryEntry): void {
    if (this.saving() || !this.browseKey()) return;
    this.detailsGuid.set(undefined); this.createOpen.set(false);
    this.dismissActiveConfirmation(); this.dismissDeleteConfirmation();
    this.comparison.open(this.comparisonPanel, this.viewContainerRef, entry?.key);
  }
  clearComparison(): void { this.comparison.close(); }
  cancelActiveConfirmation(): void { if (!this.saving()) this.dismissActiveConfirmation(); }
  cancelDeleteConfirmation(): void { if (!this.saving()) this.dismissDeleteConfirmation(); }

  toggleSelection(): void {
    if (!this.canToggleSelection()) return;
    if (this.selecting()) this.clearSelection();
    else this.selecting.set(true);
  }
  clearSelection(): void {
    this.selectionKeys.set([]);
    this.selecting.set(false);
  }
  cancelSelection(): void {
    this.clearSelection();
    this.restoreSelectionFocus();
  }
  selectAnalysis(change: { guid: string; selected: boolean }): void {
    if (!this.selecting() || !this.canAct() || !this.matchingKeys().has(change.guid)) return;
    this.selectionKeys.update(keys => change.selected
      ? [...new Set([...keys, change.guid])] : keys.filter(key => key !== change.guid));
  }
  selectAll(): void {
    if (this.selecting() && this.canAct()) this.selectionKeys.set([...this.matchingKeys()]);
  }
  requestBulkDelete(): void {
    const accountGuid = this.browseKey()?.accountGuid;
    const selected = new Set(this.selected());
    if (!this.canAct() || !accountGuid || !selected.size || this.modalPortal.activePortal()) return;
    this.actionError.set(undefined);
    try {
      const analyses = this.bulkDeletion.review(accountGuid, this.filteredEntries().filter(entry => selected.has(entry.key))
        .map(entry => entry.scope === 'account' ? { scope: 'account', analysisGuid: entry.card.analysis.guid }
          : { scope: 'facility', analysisGuid: entry.card.analysis.guid, facilityGuid: entry.facility.guid }));
      this.bulkReview.set({ accountGuid, analyses });
      this.confirmationKind = 'bulk-delete';
      this.showConfirmation(this.bulkDeleteConfirmation, true);
    } catch (error) {
      this.actionError.set(error instanceof Error ? error.message : 'The selected analyses could not be reviewed.');
    }
  }
  cancelBulkDelete(): void {
    if (this.saving() || this.bulkRefreshRequired()) return;
    this.dismissBulkDelete();
    this.restoreSelectionFocus(true);
  }
  async confirmBulkDelete(): Promise<void> {
    const review = this.bulkReview();
    if (!review || this.saving() || (!this.bulkRefreshRequired() && (!this.canAct() || this.bulkBlocked() || this.bulkReviewInvalid()))) return;
    const context = this.contextKey();
    const isCurrent = () => !this.destroyRef.destroyed && this.bulkReview() === review
      && this.confirmationPortal === this.modalPortal.activePortal() && this.contextKey() === context;
    this.saving.set(true);
    this.actionError.set(undefined);
    try {
      if (this.bulkRefreshRequired()) await this.bulkDeletion.recoverPublication(review.accountGuid);
      else await this.bulkDeletion.delete(review.accountGuid, review.analyses);
      if (!isCurrent()) return;
      this.dismissBulkDelete();
      this.clearSelection();
      this.restoreSelectionFocus();
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof WorkspaceWriteError) {
        if (error.persistenceCommitted) this.bulkRefreshRequired.set(true);
        else if (error.code === 'stale-workspace' || error.code === 'validation-failed') this.bulkReviewInvalid.set(true);
      }
      this.actionError.set(this.bulkRefreshRequired()
        ? 'The analyses were deleted. Refresh to see the saved changes.'
        : error instanceof Error ? error.message : 'The selected analyses could not be deleted.');
    } finally {
      if (!this.destroyRef.destroyed) this.saving.set(false);
    }
  }
  private dismissBulkDelete(): void {
    this.bulkReview.set(undefined);
    this.bulkReviewInvalid.set(false);
    this.bulkRefreshRequired.set(false);
    this.actionError.set(undefined);
    this.hideConfirmation('bulk-delete');
  }
  private restoreSelectionFocus(preferDeleteButton = false): void {
    afterNextRender(() => {
      if (this.modalPortal.activePortal()) return;
      const deleteButton = this.bulkDeleteTrigger?.nativeElement;
      const toggle = this.selectionToggle?.nativeElement;
      const target = preferDeleteButton && deleteButton && !deleteButton.disabled ? deleteButton :
        toggle && !toggle.disabled ? toggle : this.element.nativeElement.querySelector<HTMLElement>('#v1-account-analysis-title');
      target?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }
  private restoreTableActionFocus(key: string, isCurrent: () => boolean): void {
    if (this.inventory.detail() !== 'table') return;
    afterNextRender(() => {
      if (!isCurrent() || this.modalPortal.activePortal()) return;
      const root = this.element.nativeElement;
      const links = root.querySelectorAll<HTMLAnchorElement>('.inventory-table-scroll a[data-browse-control="name"]');
      const rowLink = Array.from(links).find(link => link.dataset['browseId'] === key);
      (rowLink ?? root.querySelector<HTMLElement>('#v1-account-analysis-title'))?.focus();
    }, { injector: this.injector });
  }
  private dismissActiveConfirmation(): void { this.activeKey.set(undefined); this.hideConfirmation('active'); }
  private dismissDeleteConfirmation(): void { this.deleteKey.set(undefined); this.hideConfirmation('delete'); }
  private hideConfirmation(kind: NonNullable<AnalysisInventoryComponent['confirmationKind']>): void { if (this.confirmationKind === kind) { this.confirmationKind = undefined; this.hideOwnedConfirmation(); } }
  private resetTransientState(): void {
    this.actionGeneration++;
    this.clearSelection(); this.dismissBulkDelete();
    this.detailsGuid.set(undefined); this.createOpen.set(false); this.actionError.set(undefined); this.activeKey.set(undefined); this.deleteKey.set(undefined); this.clearComparison();
    if (this.confirmationKind) { this.confirmationKind = undefined; this.hideOwnedConfirmation(); }
  }
  ngOnDestroy(): void { this.clearComparison(); if (this.confirmationKind) this.hideOwnedConfirmation(); }
  private showConfirmation(template: TemplateRef<unknown>, blockWorkspace = false): void {
    this.confirmationPortal = new TemplatePortal(template, this.viewContainerRef);
    this.modalPortal.show(this.confirmationPortal, { blockWorkspace });
  }
  private hideOwnedConfirmation(): void {
    if (this.confirmationPortal && this.modalPortal.activePortal() === this.confirmationPortal) this.modalPortal.hide();
    this.confirmationPortal = undefined;
  }
  private async runAction(action: (isCurrent: () => boolean) => Promise<void>): Promise<void> {
    if (this.destroyRef.destroyed || !this.canAct()) return;
    const generation = this.actionGeneration;
    const context = this.contextKey();
    const isCurrent = () => !this.destroyRef.destroyed && generation === this.actionGeneration
      && context === this.contextKey();
    this.saving.set(true); this.actionError.set(undefined);
    try { await action(isCurrent); }
    catch (error) { if (isCurrent()) this.actionError.set(error instanceof Error ? error.message : 'The analysis change could not be saved.'); }
    finally { if (!this.destroyRef.destroyed) this.saving.set(false); }
  }
}
