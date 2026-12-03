import { Component, DestroyRef, ElementRef, Injector, TemplateRef, ViewContainerRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { TemplatePortal } from '@angular/cdk/portal';
import { CanDeactivateFn } from '@angular/router';
import { FormControl, FormGroup } from '@angular/forms';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { SavedVisualizationCommands } from '@data/account-workspace/saved-visualization-commands.service';
import { DeleteVisualizationCommand, VisualizationConflictError } from '@data/account-workspace/visualization-commands.models';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { InventoryTileActionRequest, InventoryTileMenuAction } from '@app/v1/shared/inventory/inventory.models';
import { InventoryViewState } from '@app/v1/shared/inventory/inventory-view-state';
import { BrowseKey, rememberBrowseForm } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { inventoryScopeBreadcrumbs } from '@app/v1/shared/page-identity/page-identity.component';
import { VisualizationNavigationService } from '../visualization-navigation.service';
import { visualizationDataSourceChoices } from '../visualization-data-sources';
import { LibraryLifecycle } from './lifecycle/library-lifecycle.service';
import { DEFAULT_VISUALIZATION_FILTERS, VisualizationLibraryEntry, VisualizationLibraryFilters,
  buildVisualizationLibrary, filterVisualizationLibrary, visualizationLibraryTile } from './visualization-library.models';

interface VisualizationDeletionReview {
  readonly accountGuid: string;
  readonly facilityGuid?: string;
  readonly commands: readonly DeleteVisualizationCommand[];
  readonly rows: readonly { entry: VisualizationLibraryEntry; dependencies: ReturnType<LibraryLifecycle['describeDeletion']> }[];
  readonly hasUnreadableDashboards: boolean;
}

@Component({ selector: 'app-visualization-library', standalone: false, host: { class: 'v1-inventory-dashboard-host' }, providers: [LibraryLifecycle],
  templateUrl: './library.component.html', styleUrls: ['./library.component.css'] })
export class LibraryComponent {
  readonly workspace = inject(AccountWorkspaceStore);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly lifecycle = inject(LibraryLifecycle);
  private readonly workspaceService = inject(AccountWorkspaceService);
  private readonly visualizations = inject(VisualizationNavigationService);
  private readonly commands = inject(SavedVisualizationCommands);
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly destroy = inject(DestroyRef);
  private readonly selectionToggle = viewChild<ElementRef<HTMLButtonElement>>('selectionToggle');
  private readonly deleteTrigger = viewChild<ElementRef<HTMLButtonElement>>('deleteTrigger');
  private readonly addVisualization = viewChild<ElementRef<HTMLButtonElement>>('addVisualization');
  private readonly refreshTrigger = viewChild<ElementRef<HTMLButtonElement>>('refreshTrigger');
  private readonly bulkConfirmation = viewChild.required<TemplateRef<unknown>>('bulkConfirmation');
  private bulkPortal?: TemplatePortal;
  readonly dataSources = visualizationDataSourceChoices();
  readonly singleFacility = this.navigation.isSingleSiteWorkspace;
  readonly scopedFacilityGuid = computed(() => this.singleFacility() ? undefined : this.navigation.inventoryFacilityGuid());
  readonly facilityOnly = computed(() => !!this.scopedFacilityGuid());
  readonly browseKey = computed<BrowseKey<'visualizations'> | undefined>(() => {
    const account = this.workspace.account();
    return account && this.workspace.status() === 'ready' && this.navigation.routeState().accountGuid === account.guid
      ? { kind: 'visualizations', accountGuid: account.guid, facilityGuid: this.scopedFacilityGuid() } : undefined;
  });
  readonly filtersForm = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    scope: new FormControl<VisualizationLibraryFilters['scope']>('all', { nonNullable: true }),
    sourceKind: new FormControl<VisualizationLibraryFilters['sourceKind']>('all', { nonNullable: true }),
    status: new FormControl<VisualizationLibraryFilters['status']>('all', { nonNullable: true }),
    sort: new FormControl<VisualizationLibraryFilters['sort']>('modified', { nonNullable: true })
  });
  private readonly rememberedFilters = rememberBrowseForm(this.browseKey, this.filtersForm);
  readonly filters = computed(() => ({ ...this.rememberedFilters(), ...(this.facilityOnly() ? { scope: 'facility' as const }
    : this.singleFacility() ? { scope: 'all' as const } : {}) }));
  readonly entries = computed(() => {
    const snapshot = this.workspace.snapshot();
    const entries = snapshot && this.browseKey() ? buildVisualizationLibrary(snapshot) : [];
    return this.facilityOnly() ? entries.filter(entry => entry.facilityGuid === this.scopedFacilityGuid()) : entries;
  });
  readonly filteredEntries = computed(() => filterVisualizationLibrary(this.entries(), this.filters()));
  readonly tiles = computed(() => this.filteredEntries().map(entry => visualizationLibraryTile(entry,
    this.visualizations.workbenchRoute(entry.record.accountId, entry.record.guid), this.visualizations.dashboardRoute(entry.record.accountId))));
  readonly inventory = new InventoryViewState(this.browseKey, this.tiles, computed(() => this.entries().map(entry => entry.record.guid)),
    computed(() => ({ ...this.filters(), facilityGuid: this.scopedFacilityGuid() })), this.workspace.isReady);
  readonly browseReady = computed(() => !!this.browseKey() && this.inventory.ready());
  private readonly matchingGuids = computed(() => new Set(this.filteredEntries().map(entry => entry.record.guid)));
  private readonly selection = signal<readonly string[]>([]);
  readonly selecting = signal(false);
  readonly selected = computed(() => this.selection().filter(guid => this.matchingGuids().has(guid)));
  readonly review = signal<VisualizationDeletionReview | undefined>(undefined);
  readonly deleting = signal(false);
  readonly deletionError = signal('');
  private readonly pendingRefresh = signal<{ accountGuid: string; committed: boolean } | undefined>(undefined);
  readonly needsRefresh = computed(() => {
    const pending = this.pendingRefresh();
    return !!pending && pending.accountGuid === this.browseKey()?.accountGuid;
  });
  readonly canDelete = computed(() => !!this.browseKey() && this.lifecycle.canAct() && !this.lifecycle.editor()
    && !this.lifecycle.proposal() && !this.deleting() && !this.needsRefresh());
  readonly canAct = computed(() => this.canDelete() && !this.review());
  readonly canToggleSelection = computed(() => this.canAct() && (this.selecting() || !!this.filteredEntries().length));
  readonly menuActions = computed<Readonly<Record<string, readonly InventoryTileMenuAction[]>>>(() => Object.fromEntries(this.entries().map(entry => [entry.record.guid, [
    { id: 'rename', label: 'Rename visualization', icon: 'edit', disabled: !this.canAct() || !entry.editable, disabledReason: !entry.editable ? 'This saved format is read-only.' : undefined },
    { id: 'copy', label: 'Duplicate visualization', icon: 'copy', disabled: !this.canAct() || !entry.editable },
    { id: 'copy-scope', label: 'Duplicate to another scope', icon: 'copy', disabled: !this.canAct() || !entry.editable },
    { id: 'delete', label: 'Delete visualization', icon: 'delete', disabled: !this.canAct() }
  ]])));
  readonly breadcrumbs = computed(() => inventoryScopeBreadcrumbs(this.workspace.account()?.name || 'Account',
    this.workspace.facilities().find(item => item.guid === this.scopedFacilityGuid())?.name, this.singleFacility()));
  readonly countLabel = computed(() => `${this.filteredEntries().length} of ${this.entries().length} visualizations`);
  readonly unavailable = computed(() => !this.workspace.account() || this.navigation.routeState().accountGuid !== this.workspace.account()?.guid);

  constructor() {
    const unsaved = inject(UnsavedChangesService);
    this.destroy.onDestroy(unsaved.registerNavigationPreflight(async () => !this.deletionBlocksNavigation()));
    this.destroy.onDestroy(unsaved.protectBeforeUnload(this.deleting));
    this.destroy.onDestroy(() => this.closeDeleteReview());
    let previousContext: string | undefined;
    let previousAccount: string | undefined;
    effect(() => {
      const key = this.browseKey();
      if (!key) return;
      const context = JSON.stringify([key, this.filters()]);
      if (context === previousContext) return;
      previousContext = context;
      const accountChanged = previousAccount !== key.accountGuid;
      previousAccount = key.accountGuid;
      untracked(() => {
        this.clearSelection();
        if (accountChanged) {
          this.closeDeleteReview();
          this.pendingRefresh.set(undefined);
          this.deletionError.set('');
        }
      });
    });
    effect(() => {
      if (!this.browseKey()) return;
      const matching = this.matchingGuids();
      untracked(() => this.selection.update(guids => guids.some(guid => !matching.has(guid))
        ? guids.filter(guid => matching.has(guid)) : guids));
    });
  }

  clearFilters(): void { this.filtersForm.reset(DEFAULT_VISUALIZATION_FILTERS); }
  openCreate(): void { if (this.canAct()) this.lifecycle.openCreate(); }
  requestAction(request: InventoryTileActionRequest): void {
    if (!this.canAct()) return;
    const entry = this.entries().find(item => item.record.guid === request.guid);
    if (!entry) return;
    if (request.action === 'rename') this.lifecycle.rename(entry);
    if (request.action === 'copy') void this.lifecycle.duplicate(entry);
    if (request.action === 'copy-scope') void this.lifecycle.duplicateToScope(entry);
    if (request.action === 'delete') this.lifecycle.requestDelete(entry);
  }
  async openRoute(route: readonly string[]): Promise<void> {
    const entry = this.entries().find(item => item.record.guid === route[route.length - 1]);
    if (!entry || !await this.resolveLeave()) return;
    this.visualizations.rememberReturn(entry.record.accountId, this.scopedFacilityGuid());
    if (!await this.visualizations.open(entry.record.accountId, entry.record.guid)) this.lifecycle.error.set('The visualization could not be opened. Please try again.');
  }
  async retryLoad(): Promise<void> {
    const guid = this.navigation.routeState().accountGuid;
    if (guid) await this.workspaceService.selectAccount(guid);
  }
  hasUnsavedChanges(): boolean { return this.lifecycle.needsProtection(); }
  isNavigationBlocked(): boolean { return this.lifecycle.saving() || this.deletionBlocksNavigation(); }
  resolveLeave(): Promise<boolean> { return this.deletionBlocksNavigation() ? Promise.resolve(false) : this.lifecycle.resolveLeave(); }

  toggleSelection(): void {
    if (!this.canToggleSelection()) return;
    if (this.selecting()) this.clearSelection();
    else this.selecting.set(true);
  }
  selectVisualization({ guid, selected }: { guid: string; selected: boolean }): void {
    if (!this.selecting() || !this.canAct() || !this.matchingGuids().has(guid)) return;
    this.selection.update(guids => selected ? [...new Set([...guids, guid])] : guids.filter(key => key !== guid));
  }
  selectAll(): void {
    if (this.selecting() && this.canAct()) this.selection.set([...this.matchingGuids()]);
  }
  cancelSelection(): void {
    this.clearSelection();
    this.restoreFocus();
  }
  requestBulkDelete(): void {
    const key = this.browseKey();
    if (!key || !this.canAct() || this.modal.activePortal()) return;
    const selected = new Set(this.selected());
    const entries = this.filteredEntries().filter(entry => selected.has(entry.record.guid));
    if (!entries.length) return;
    const rows = entries.map(entry => ({ entry, dependencies: this.lifecycle.describeDeletion(entry) }));
    this.deletionError.set('');
    this.review.set({ accountGuid: key.accountGuid, facilityGuid: key.facilityGuid, rows,
      commands: entries.map(entry => this.commands.prepareDelete(entry.record)),
      hasUnreadableDashboards: rows.some(row => row.dependencies.unreadableDashboardGuids.length > 0) });
    this.bulkPortal = new TemplatePortal(this.bulkConfirmation(), this.container);
    this.modal.show(this.bulkPortal, { blockWorkspace: true });
  }
  cancelBulkDelete(): void {
    if (this.deleting()) return;
    this.deletionError.set('');
    this.closeDeleteReview();
    this.restoreFocus(true);
  }
  async confirmBulkDelete(): Promise<void> {
    const review = this.review();
    if (!review || !this.canDelete()) return;
    this.deleting.set(true);
    this.deletionError.set('');
    try {
      const key = this.browseKey();
      if (key?.accountGuid !== review.accountGuid || key.facilityGuid !== review.facilityGuid
        || review.commands.some(command => !this.matchingGuids().has(command.guid))) {
        throw new WorkspaceWriteError('stale-workspace', 'The selected visualizations no longer match the current dashboard.');
      }
      await this.commands.deleteSelected(review.accountGuid, review.commands);
      this.closeDeleteReview();
      this.clearSelection();
      this.restoreFocus();
    } catch (error) {
      const committed = error instanceof WorkspaceWriteError && error.persistenceCommitted;
      if (committed || error instanceof VisualizationConflictError || error instanceof WorkspaceWriteError && error.code === 'stale-workspace') {
        this.pendingRefresh.set({ accountGuid: review.accountGuid, committed });
        this.closeDeleteReview();
        this.clearSelection();
        if (committed) this.deletionError.set('The visualizations were deleted, but the dashboard could not refresh. Retry refresh to see the saved changes.');
        else await this.refreshAfterDeletion(review.accountGuid, false);
        this.restoreFocus();
      } else {
        this.deletionError.set(error instanceof Error ? error.message : 'The selected visualizations could not be deleted. Try again.');
      }
    } finally { this.deleting.set(false); }
  }
  async retryDeletionRefresh(): Promise<void> {
    const pending = this.pendingRefresh();
    if (!pending || this.deleting() || !this.needsRefresh()) return;
    this.deleting.set(true);
    try { await this.refreshAfterDeletion(pending.accountGuid, pending.committed); }
    finally { this.deleting.set(false); this.restoreFocus(); }
  }
  private async refreshAfterDeletion(accountGuid: string, committed: boolean): Promise<void> {
    try {
      await this.commands.refreshDeletion(accountGuid);
      this.pendingRefresh.set(undefined);
      this.deletionError.set(committed ? '' : 'No visualizations were deleted. The dashboard was refreshed. Select and review the visualizations again.');
    } catch (error) {
      const detail = error instanceof Error ? ` ${error.message}` : '';
      this.deletionError.set(`${committed ? 'The visualizations were deleted.' : 'No visualizations were deleted.'} The dashboard could not refresh.${detail}`);
    }
  }
  private deletionBlocksNavigation(): boolean { return !!this.review() || this.deleting(); }
  private clearSelection(): void { this.selecting.set(false); this.selection.set([]); }
  private closeDeleteReview(): void {
    this.review.set(undefined);
    if (this.bulkPortal && this.modal.activePortal() === this.bulkPortal) this.modal.hide();
    this.bulkPortal = undefined;
  }
  private restoreFocus(cancelled = false): void {
    if (this.destroy.destroyed) return;
    afterNextRender(() => {
      if (this.modal.activePortal()) return;
      const targets = [cancelled ? this.deleteTrigger() : undefined, this.refreshTrigger(), this.selectionToggle(), this.addVisualization()];
      targets.find(target => target && !target.nativeElement.disabled)?.nativeElement.focus();
    }, { injector: this.injector });
  }
}
export const libraryLeaveGuard: CanDeactivateFn<LibraryComponent> = component => component.resolveLeave();
