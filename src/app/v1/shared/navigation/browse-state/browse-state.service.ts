import type { ReportInventoryFilters } from '@app/v1/reports/inventory/report-inventory.models';
import type { ReportBrowseSort } from '@app/v1/reports/inventory/report-table-sort.view';
import type { EnergyUseInventoryFilters } from '@app/v1/data/energy-uses/inventory/energy-use-inventory.models';
import type { EnergyUseBrowseSort } from '@app/v1/data/energy-uses/inventory/energy-use-table-sort.view';
import { DestroyRef, Injectable, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable } from 'rxjs';
import type { PredictorInventoryFilters } from '@app/v1/data/predictors/inventory/predictor-inventory.models';
import type { PredictorBrowseSort } from '@app/v1/data/predictors/inventory/predictor-table-sort.view';
import type { FacilityStatusFilter } from '@app/v1/data/facilities/inventory/facility-inventory.view';
import type { FacilityBrowseSort } from '@app/v1/data/facilities/inventory/facility-table-sort.view';
import type { AnalysisBrowseSort } from '@app/v1/analysis/inventory/analysis-table-sort.view';
import type { MeterInventoryStatusFilter } from '@app/v1/data/meters/inventory/meter-inventory.view';
import type { MeterBrowseSort } from '@app/v1/data/meters/inventory/meter-table-sort.view';
import { InventoryView } from '@app/v1/shared/inventory/inventory.models';
import type { VisualizationSourceKind } from '@domain/visualizations/visualization-definition';

export interface BrowseFilters {
  visualizations: { search: string; scope: 'all' | 'portfolio' | 'facility'; sourceKind: 'all' | VisualizationSourceKind; status: 'all' | 'setup-required' | 'repair-required' | 'unsupported' | 'configured'; sort: 'modified' | 'name' | 'attention' };
  'energy-uses': Omit<EnergyUseInventoryFilters, 'sort'> & { sort: EnergyUseBrowseSort };
  reports: Omit<ReportInventoryFilters, 'sort'> & { sort: ReportBrowseSort };
  analyses: { search: string; scope: 'all' | 'account' | 'facility'; category: 'all' | 'energy' | 'water'; status: 'all' | 'ready' | 'warning' | 'error' | 'active'; sort: AnalysisBrowseSort };
  predictors: Omit<PredictorInventoryFilters, 'sort'> & { sort: PredictorBrowseSort };
  facilities: { search: string; status: FacilityStatusFilter; sort: FacilityBrowseSort };
  meters: { search: string; status: MeterInventoryStatusFilter; sort: MeterBrowseSort };
}
export type BrowseKind = keyof BrowseFilters;
export interface BrowseKey<K extends BrowseKind = BrowseKind> { readonly kind: K; readonly accountGuid: string; readonly facilityGuid?: string; readonly energyUseGroupGuid?: string; }
export interface BrowsePosition {
  readonly scrollTop: number;
  readonly scrollLeft?: number;
  readonly focusId?: string;
  readonly focusControl?: string;
}
export type InventoryBrowseKind = 'facilities' | 'meters' | 'predictors' | 'energy-uses' | 'analyses' | 'reports' | 'visualizations';

/** UI-only journey state. Nothing is written to storage or domain records. */
@Injectable({ providedIn: 'root' })
export class BrowseStateService {
  private readonly filters = new Map<string, BrowseFilters[BrowseKind]>();
  private readonly positions = new Map<string, BrowsePosition>();
  private readonly inventoryViews = new Map<string, InventoryView>();
  readFilters<K extends BrowseKind>(key: BrowseKey<K>): BrowseFilters[K] | undefined { return this.filters.get(this.id(key)) as BrowseFilters[K] | undefined; }
  saveFilters<K extends BrowseKind>(key: BrowseKey<K>, value: BrowseFilters[K]): void { this.filters.set(this.id(key), { ...value }); }
  readPosition(key: BrowseKey): BrowsePosition | undefined { return this.positions.get(this.id(key)); }
  savePosition(key: BrowseKey, value: BrowsePosition): void { this.positions.set(this.id(key), value); }
  readInventoryView(key: BrowseKey<InventoryBrowseKind>): InventoryView | undefined {
    const value = this.inventoryViews.get(this.id(key));
    return value ? { ...value, overrides: { ...value.overrides } } : undefined;
  }
  saveInventoryView(key: BrowseKey<InventoryBrowseKind>, value: InventoryView): void {
    this.inventoryViews.set(this.id(key), { ...value, overrides: { ...value.overrides } });
  }
  private id(key: BrowseKey): string { return JSON.stringify([key.accountGuid, key.kind, key.facilityGuid ?? '', ...(key.energyUseGroupGuid ? [key.energyUseGroupGuid] : [])]); }
}

interface BrowseForm<K extends BrowseKind> {
  readonly valueChanges: Observable<unknown>;
  getRawValue(): BrowseFilters[K];
  patchValue(value: BrowseFilters[K], options: { emitEvent: false }): void;
}

/** Hydration does not emit form edits; the returned signal includes both edits and hydration. */
export function rememberBrowseForm<K extends BrowseKind>(key: Signal<BrowseKey<K> | undefined>, form: BrowseForm<K>, initialFilters?: Signal<Partial<BrowseFilters[K]>>): Signal<BrowseFilters[K]> {
  const store = inject(BrowseStateService);
  const destroy = inject(DestroyRef);
  const defaults = form.getRawValue();
  const value = signal(defaults);
  let previous: BrowseKey<K> | undefined;
  let previousInitial = '';
  const restore = (next: BrowseKey<K> | undefined) => ({ ...defaults, ...(next ? store.readFilters(next) : {}), ...initialFilters?.() });
  const subscription = form.valueChanges.subscribe(() => value.set(form.getRawValue()));
  effect(() => {
    const next = key();
    const initial = JSON.stringify(initialFilters?.());
    untracked(() => {
      if (JSON.stringify(previous) === JSON.stringify(next) && previousInitial === initial) return;
      if (previous) store.saveFilters(previous, value());
      previous = next; previousInitial = initial;
      const restored = restore(next);
      form.patchValue(restored, { emitEvent: false });
      value.set(restored);
    });
  });
  destroy.onDestroy(() => { if (previous) store.saveFilters(previous, form.getRawValue()); subscription.unsubscribe(); });
  // Project the destination filters synchronously so view hydration never sees
  // the previous scope's criteria and resets a restored page on the next effect.
  return computed(() => {
    const current = value();
    const next = key();
    return JSON.stringify(previous) === JSON.stringify(next) && previousInitial === JSON.stringify(initialFilters?.()) ? current : restore(next);
  });
}
