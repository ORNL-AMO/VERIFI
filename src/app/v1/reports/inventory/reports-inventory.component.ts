import { inventoryScopeBreadcrumbs } from '@app/v1/shared/page-identity/page-identity.component';
import { Component, DestroyRef, ElementRef, Injector, TemplateRef, ViewContainerRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { TemplatePortal } from '@angular/cdk/portal';
import { FormControl, FormGroup } from '@angular/forms';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { ReportCommandHandler } from '@data/account-workspace/handlers/report-command-handler.service';
import { ReviewedReportDeletion } from '@data/account-workspace/report-deletion.models';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { INVENTORY_PAGE_SIZE_OPTIONS, InventoryTileActionRequest, InventoryTileMenuAction } from '@app/v1/shared/inventory/inventory.models';
import { inventoryColumnSort, nextInventoryColumnSort, orderInventoryTable } from '@app/v1/shared/inventory/inventory-table/inventory-table-sort';
import { BrowseKey, rememberBrowseForm } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { InventoryViewState } from '@app/v1/shared/inventory/inventory-view-state';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { ReportLifecycleService } from './lifecycle/report-lifecycle.service';
import { DEFAULT_REPORT_FILTERS, ReportInventoryFilters, buildReportInventory, filterReportInventory, reportInventoryTile } from './report-inventory.models';
import { REPORT_TABLE_COLUMNS, ReportBrowseSort, ReportTableColumnKey, isReportSortPreset } from './report-table-sort.view';
import { reportTypeChoices } from '@app/v1/reports/catalog/report-catalog';

interface ReportDeletionReview {
  readonly scopeKey: string;
  readonly deletion: ReviewedReportDeletion;
  readonly rows: readonly { key: string; name: string; ownerName: string; scope: 'account' | 'facility' }[];
}

@Component({ selector: 'app-reports-inventory', standalone: false, host: { class: 'v1-inventory-dashboard-host' }, providers: [ReportLifecycleService],
  templateUrl: './reports-inventory.component.html', styleUrls: ['./reports-inventory.component.css'] })
export class ReportsInventoryComponent {
  readonly workspace = inject(AccountWorkspaceStore);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly status = inject(WorkspaceStatusService);
  readonly lifecycle = inject(ReportLifecycleService);
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly selectionToggle = viewChild<ElementRef<HTMLButtonElement>>('selectionToggle');
  private readonly addReport = viewChild<ElementRef<HTMLButtonElement>>('addReport');
  private readonly bulkDeleteTrigger = viewChild<ElementRef<HTMLButtonElement>>('bulkDeleteTrigger');
  private readonly bulkConfirmation = viewChild.required<TemplateRef<unknown>>('bulkConfirmation');
  private bulkPortal?: TemplatePortal;
  readonly browseKey = computed<BrowseKey<'reports'> | undefined>(() => {
    const account = this.workspace.account();
    const route = this.navigation.routeState();
    if (!account || this.workspace.status() !== 'ready') return undefined;
    return route.accountGuid === account.guid ? { kind: 'reports', accountGuid: account.guid, facilityGuid: this.navigation.inventoryFacilityGuid() } : undefined;
  });
  readonly filtersForm = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    scope: new FormControl<ReportInventoryFilters['scope']>('all', { nonNullable: true }),
    type: new FormControl('all', { nonNullable: true }),
    status: new FormControl<ReportInventoryFilters['status']>('all', { nonNullable: true }),
    sort: new FormControl<ReportBrowseSort>('account-first', { nonNullable: true })
  });
  private readonly rememberedFilters = rememberBrowseForm(this.browseKey, this.filtersForm);
  readonly scopedFacilityGuid = computed(() => this.navigation.inventoryFacilityGuid());
  readonly singleFacility = this.navigation.isSingleSiteWorkspace;
  readonly facilityOnly = computed(() => !!this.scopedFacilityGuid());
  readonly effectiveSort = new FormControl<ReportBrowseSort>('account-first', { nonNullable: true });
  readonly tableColumns = REPORT_TABLE_COLUMNS;
  readonly pageSizes = INVENTORY_PAGE_SIZE_OPTIONS;
  readonly filters = computed(() => {
    const filters = this.rememberedFilters();
    const single = this.singleFacility();
    const facilityOnly = this.facilityOnly();
    const column = inventoryColumnSort(filters.sort, this.tableColumns)?.column.key;
    const sort = ((single || facilityOnly) && filters.sort === 'account-first') || (single && column === 'facility') ? 'attention' : filters.sort;
    return { ...filters, sort, scope: single ? 'all' as const : facilityOnly ? 'facility' as const : filters.scope };
  });
  readonly columnSort = computed(() => inventoryColumnSort(this.filters().sort, this.tableColumns));
  readonly entries = computed(() => {
    const snapshot = this.workspace.snapshot();
    const entries = snapshot && this.browseKey() ? buildReportInventory(snapshot, this.status.items(), this.status.state()) : [];
    return this.facilityOnly() ? entries.filter(entry => entry.scope === 'facility' && entry.facilityGuid === this.scopedFacilityGuid()) : entries;
  });
  readonly filteredEntries = computed(() => {
    const filters = this.filters();
    return filterReportInventory(this.entries(), { ...filters, sort: isReportSortPreset(filters.sort) ? filters.sort : 'name' });
  });
  readonly tiles = computed(() => {
    const single = this.singleFacility();
    const tiles = this.filteredEntries().map(entry => reportInventoryTile(entry, this.navigation, single));
    const sort = this.columnSort();
    return sort ? orderInventoryTable(tiles, sort) : tiles;
  });
  private readonly setupSettled = computed(() => this.status.state() === 'ready' || this.status.state() === 'error');
  private readonly inventoryReady = computed(() => this.workspace.canWrite() && this.setupSettled());
  readonly inventory = new InventoryViewState(this.browseKey, this.tiles, computed(() => this.entries().map(entry => entry.key)), computed(() => ({ ...this.filters(), facility: this.scopedFacilityGuid() })), this.inventoryReady);
  readonly browseReady = computed(() => !!this.browseKey() && this.inventory.ready() && this.setupSettled());
  private readonly scopeKey = computed(() => JSON.stringify(this.browseKey()));
  private readonly matchingKeys = computed(() => new Set(this.filteredEntries().map(entry => entry.key)));
  private readonly selectionKeys = signal<readonly string[]>([]);
  readonly selecting = signal(false);
  readonly selected = computed(() => this.selectionKeys().filter(key => this.matchingKeys().has(key)));
  readonly bulkReview = signal<ReportDeletionReview | undefined>(undefined);
  readonly bulkBusy = signal(false);
  readonly bulkRefresh = signal<'stale' | 'committed' | undefined>(undefined);
  readonly bulkError = signal('');
  private readonly canWrite = computed(() => !!this.browseKey() && this.lifecycle.canAct() && !this.lifecycle.editor() && !this.bulkBusy());
  readonly canAct = computed(() => this.canWrite() && !this.bulkReview());
  readonly canToggleSelection = computed(() => this.canAct() && (this.selecting() || !!this.filteredEntries().length));
  readonly canConfirmBulk = computed(() => !this.bulkBusy() && (!!this.bulkRefresh() || this.canWrite()));
  readonly menuActions = computed<readonly InventoryTileMenuAction[]>(() => [
    { id: 'rename', label: 'Rename report', icon: 'edit', disabled: !this.canAct() },
    { id: 'copy', label: 'Copy report', icon: 'copy', disabled: !this.canAct() },
    { id: 'delete', label: 'Delete report', icon: 'delete', disabled: !this.canAct() }
  ]);
  readonly typeOptions = computed(() => reportTypeChoices(this.singleFacility(), this.workspace.account()?.displayEmissions)
    .filter(option => !this.facilityOnly() || option.scope === 'facility')
    .map(option => ({ value: option.value, label: this.facilityOnly() ? option.typeLabel : option.label })));
  readonly title = 'Reports';
  readonly breadcrumbs = computed(() => inventoryScopeBreadcrumbs(this.workspace.account()?.name || 'Account', this.workspace.facilities().find(item => item.guid === this.scopedFacilityGuid())?.name, this.singleFacility()));
  readonly countLabel = computed(() => `${this.filteredEntries().length} of ${this.entries().length} reports`);
  readonly unavailable = computed(() => !this.workspace.account() || this.navigation.routeState().accountGuid !== this.workspace.account()?.guid);

  constructor() {
    const unsaved = inject(UnsavedChangesService);
    this.destroyRef.onDestroy(unsaved.registerNavigationPreflight(async () => !this.bulkReview()));
    this.destroyRef.onDestroy(unsaved.protectBeforeUnload(computed(() => this.bulkBusy() || this.bulkRefresh() === 'committed')));
    this.destroyRef.onDestroy(() => this.closeBulkReview());
    const sortSubscription = this.effectiveSort.valueChanges.subscribe(value => this.filtersForm.controls.sort.setValue(value));
    this.destroyRef.onDestroy(() => sortSubscription.unsubscribe());
    effect(() => this.effectiveSort.setValue(this.filters().sort, { emitEvent: false }));
    effect(() => {
      if (!this.browseKey()) return;
      const options = this.typeOptions();
      const filters = this.rememberedFilters();
      untracked(() => {
        const selectedType = filters.type;
        if (selectedType !== 'all' && !options.some(option => option.value === selectedType)) this.filtersForm.controls.type.setValue('all');
      });
    });
    let previousSelectionContext: string | undefined;
    effect(() => {
      // Reload temporarily drops the browse key, without changing the report scope.
      if (!this.browseKey()) return;
      const context = JSON.stringify([this.scopeKey(), this.filters()]);
      if (context === previousSelectionContext) return;
      previousSelectionContext = context;
      untracked(() => this.clearSelection());
    });
    effect(() => {
      if (!this.browseKey()) return;
      const matchingKeys = this.matchingKeys();
      untracked(() => this.selectionKeys.update(keys => keys.some(key => !matchingKeys.has(key))
        ? keys.filter(key => matchingKeys.has(key)) : keys));
    });
  }
  clearFilters(): void { this.filtersForm.reset({ ...DEFAULT_REPORT_FILTERS, sort: this.facilityOnly() || this.singleFacility() ? 'attention' : 'account-first' }); }
  sortColumn(key: ReportTableColumnKey): void {
    this.filtersForm.controls.sort.setValue(nextInventoryColumnSort(key, this.columnSort()));
  }
  openCreate(): void { if (this.canAct()) this.lifecycle.openCreate(this.scopedFacilityGuid()); }
  requestAction(request: InventoryTileActionRequest): void {
    if (!this.canAct()) return;
    const entry = this.entries().find(item => item.key === request.guid);
    if (!entry) return;
    if (request.action === 'rename') this.lifecycle.rename(entry);
    if (request.action === 'copy') void this.lifecycle.copy(entry);
    if (request.action === 'delete') this.lifecycle.requestDelete(entry);
  }
  hasUnsavedChanges(): boolean { return this.lifecycle.draftChanged(); }
  isNavigationBlocked(): boolean { return this.lifecycle.navigationBlocked() || !!this.bulkReview(); }

  toggleSelection(): void {
    if (!this.canToggleSelection()) return;
    if (this.selecting()) this.clearSelection();
    else this.selecting.set(true);
  }
  cancelSelection(): void {
    this.clearSelection();
    this.focusSelectionHeader();
  }
  selectReport(change: { guid: string; selected: boolean }): void {
    if (!this.selecting() || !this.canAct() || !this.matchingKeys().has(change.guid)) return;
    this.selectionKeys.update(keys => change.selected
      ? [...new Set([...keys, change.guid])] : keys.filter(key => key !== change.guid));
  }
  selectAll(): void {
    if (this.selecting() && this.canAct()) this.selectionKeys.set([...this.matchingKeys()]);
  }
  requestBulkDelete(): void {
    const account = this.workspace.account();
    if (!account || !this.canAct() || this.modal.activePortal()) return;
    const selected = new Set(this.selected());
    const entries = this.filteredEntries().filter(entry => selected.has(entry.key));
    if (!entries.length) return;
    this.bulkReview.set({
      scopeKey: this.scopeKey(),
      deletion: {
        accountGuid: account.guid,
        otherImpactsEnabled: account.displayEmissions === true,
        accountReports: entries.flatMap(entry => entry.scope === 'account' ? [structuredClone(entry.report)] : []),
        facilityReports: entries.flatMap(entry => entry.scope === 'facility' ? [structuredClone(entry.report)] : [])
      },
      rows: entries.map(entry => ({ key: entry.key, name: entry.report.name || 'Untitled report', ownerName: entry.ownerName, scope: entry.scope }))
    });
    this.bulkError.set('');
    this.bulkPortal = new TemplatePortal(this.bulkConfirmation(), this.container);
    this.modal.show(this.bulkPortal, { blockWorkspace: true });
  }
  cancelBulkDelete(): void {
    if (this.bulkBusy() || this.bulkRefresh()) return;
    this.closeBulkReview();
    afterNextRender(() => this.bulkDeleteTrigger()?.nativeElement.focus(), { injector: this.injector });
  }
  async confirmBulkDelete(): Promise<void> {
    const review = this.bulkReview();
    if (!review || !this.canConfirmBulk()) return;
    const boundary = this.injector.get(WorkspaceCommandBoundary);
    this.bulkBusy.set(true);
    this.bulkError.set('');
    try {
      if (this.bulkRefresh()) {
        await this.refreshBulkReview(boundary, review.deletion.accountGuid);
        return;
      }
      await boundary.execute({
        entityKind: 'account', entityGuid: review.deletion.accountGuid,
        changeKind: 'bulk', label: 'Deleting selected reports',
        notification: { successTitle: 'Selected reports deleted' },
        publication: { mode: 'reload' }
      }, () => {
        if (review.scopeKey !== this.scopeKey() || review.rows.some(row => !this.matchingKeys().has(row.key))) {
          throw new WorkspaceWriteError('stale-workspace', 'The selected reports changed. Review the refreshed inventory before deleting.');
        }
        return this.injector.get(ReportCommandHandler).deleteReviewedReportsAtomic(review.deletion);
      });
      this.finishBulkDelete();
    } catch (error) {
      if (error instanceof WorkspaceWriteError && error.persistenceCommitted) {
        this.bulkRefresh.set('committed');
        this.bulkError.set('The reports were deleted. Refresh the inventory to see the saved changes.');
      } else if (error instanceof WorkspaceWriteError && error.code === 'stale-workspace') {
        this.bulkRefresh.set('stale');
        await this.refreshBulkReview(boundary, review.deletion.accountGuid);
      } else {
        this.bulkError.set(error instanceof Error ? error.message : 'The selected reports could not be deleted. Try again.');
      }
    } finally {
      this.bulkBusy.set(false);
    }
  }
  private async refreshBulkReview(boundary: WorkspaceCommandBoundary, accountGuid: string): Promise<void> {
    const stale = this.bulkRefresh() === 'stale';
    try {
      await boundary.recoverCommittedPublication(accountGuid, stale);
      this.finishBulkDelete();
      if (stale) this.bulkError.set('No reports were deleted. The inventory was refreshed. Select the reports and review them again.');
    } catch (error) {
      const reason = error instanceof Error ? ` ${error.message}` : '';
      this.bulkError.set((stale ? 'No reports were deleted.' : 'The reports were deleted.') + ` The inventory could not be refreshed.${reason}`);
    }
  }
  private clearSelection(): void {
    this.selecting.set(false);
    this.selectionKeys.set([]);
  }
  private finishBulkDelete(): void {
    this.closeBulkReview();
    this.clearSelection();
    this.focusSelectionHeader();
  }
  private closeBulkReview(): void {
    this.bulkReview.set(undefined);
    this.bulkRefresh.set(undefined);
    this.bulkError.set('');
    if (this.bulkPortal && this.modal.activePortal() === this.bulkPortal) this.modal.hide();
    this.bulkPortal = undefined;
  }
  private focusSelectionHeader(): void {
    if (this.destroyRef.destroyed) return;
    afterNextRender(() => {
      const toggle = this.selectionToggle()?.nativeElement;
      if (toggle && !toggle.disabled) toggle.focus();
      else this.addReport()?.nativeElement.focus();
    }, { injector: this.injector });
  }
}
