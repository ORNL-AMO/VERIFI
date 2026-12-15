import { DestroyRef, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl } from '@angular/forms';
import { InventoryBrowseKind, BrowseKey, BrowseStateService } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { InventoryDetailPreferencesService } from './inventory-detail-preferences.service';
import { INVENTORY_PAGE_SIZE, InventoryDetailLevel, InventoryDisplayMode, InventoryPageSize, InventoryTile, InventoryTileDetailChange } from './inventory.models';

/** Shared inventory display state; feature controllers retain filtering and navigation. */
export class InventoryViewState {
  private readonly browse = inject(BrowseStateService);
  private readonly preferences = inject(InventoryDetailPreferencesService);
  readonly detailControl = new FormControl<InventoryDisplayMode>('simple', { nonNullable: true });
  readonly detail = signal<InventoryDisplayMode>('simple');
  readonly page = signal(0);
  readonly overrides = signal<Readonly<Record<string, InventoryDetailLevel>>>({});
  readonly pageSizeControl = new FormControl<InventoryPageSize>(INVENTORY_PAGE_SIZE, { nonNullable: true });
  private readonly pageSize = signal<InventoryPageSize>(INVENTORY_PAGE_SIZE);
  private readonly hydratedKey = signal('');
  readonly ready = computed(() => this.hydratedKey() === JSON.stringify(this.key()));
  readonly pages = computed(() => Math.max(1, Math.ceil(this.tiles().length / this.pageSize())));
  private readonly pageOffset = computed(() => this.page() * this.pageSize());
  readonly visibleTiles = computed(() => this.tiles().slice(this.pageOffset(), this.end()));
  readonly visibleIds = computed(() => this.visibleTiles().map(tile => tile.guid));
  readonly start = computed(() => this.tiles().length ? this.pageOffset() + 1 : 0);
  readonly end = computed(() => Math.min(this.pageOffset() + this.pageSize(), this.tiles().length));
  private activeKey?: BrowseKey<InventoryBrowseKind>;

  constructor(private readonly key: Signal<BrowseKey<InventoryBrowseKind> | undefined>,
    readonly tiles: Signal<readonly InventoryTile[]>, allIds: Signal<readonly string[]>, filters: Signal<unknown>, inventoryReady: Signal<boolean>) {
    let previousFilters = '';
    effect(() => {
      const next = key(); const criteria = JSON.stringify(filters());
      untracked(() => {
        if (JSON.stringify(next) !== JSON.stringify(this.activeKey)) {
          this.save(); this.activeKey = next;
          const saved = next ? this.browse.readInventoryView(next) : undefined;
          this.page.set(saved?.page ?? 0); this.overrides.set(saved?.overrides ?? {});
          const level = saved?.detail ?? (next ? this.preferences.read(next.accountGuid, next.kind) : 'simple');
          this.detail.set(level); this.detailControl.setValue(level, { emitEvent: false });
          const pageSize = saved?.pageSize ?? INVENTORY_PAGE_SIZE;
          this.pageSize.set(pageSize); this.pageSizeControl.setValue(pageSize, { emitEvent: false });
          previousFilters = criteria; this.hydratedKey.set(JSON.stringify(next));
        } else if (criteria !== previousFilters) { previousFilters = criteria; this.page.set(0); this.save(); }
      });
    });
    effect(() => {
      const ids = allIds(); const pages = this.pages(); const loaded = inventoryReady(); const ready = this.ready();
      untracked(() => {
        if (!loaded || !ready) return;
        const valid = new Set(ids);
        const overrides = Object.fromEntries(Object.entries(this.overrides()).filter(([guid]) => valid.has(guid)));
        if (Object.keys(overrides).length !== Object.keys(this.overrides()).length) this.overrides.set(overrides);
        this.page.set(Math.min(this.page(), pages - 1));
        this.save();
      });
    });
    const subscription = this.detailControl.valueChanges.subscribe(level => {
      if (level === this.detail()) return;
      this.detail.set(level); this.overrides.set({});
      if (this.activeKey) this.preferences.save(this.activeKey.accountGuid, this.activeKey.kind, level);
      this.save();
    });
    const pageSizeSubscription = this.pageSizeControl.valueChanges.subscribe(size => {
      if (size === this.pageSize()) return;
      this.pageSize.set(size);
      this.selectPage(0);
    });
    inject(DestroyRef).onDestroy(() => { this.save(); subscription.unsubscribe(); pageSizeSubscription.unsubscribe(); });
  }
  selectPage(page: number): void { this.page.set(Math.max(0, Math.min(page, this.pages() - 1))); this.save(); }
  setTileDetail(change: InventoryTileDetailChange): void {
    this.overrides.update(current => ({ ...current, [change.guid]: change.level })); this.save();
  }
  private save(): void {
    if (!this.activeKey) return;
    const pageSize = this.pageSize();
    this.browse.saveInventoryView(this.activeKey, {
      page: this.page(), detail: this.detail(), overrides: this.overrides(),
      ...(pageSize !== INVENTORY_PAGE_SIZE ? { pageSize } : {})
    });
  }
}
