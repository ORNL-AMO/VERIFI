import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { homeFacilityTotalPlan, homeFacilityTotals, type FacilityTotalKind } from '@domain/home/home-facility-totals';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import type { UtilityVisualizationSource, VisualizationScope } from '@domain/visualizations/visualization-definition';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import { accountPortfolioRoute, facilityRoute } from '@app/v1/routing/workspace-route';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { HomeContext } from '../home-context.service';
import { HomePrintState } from '../home-print-state.service';

type SortColumn = 'facility' | FacilityTotalKind;
type SortDirection = 'ascending' | 'descending';
const DEFAULT_SORT = { column: 'energy', direction: 'descending', metric: 'energy' } as const;
const METRIC_ICONS = { energy: 'energy', water: 'droplet', cost: 'invoice' } satisfies Record<FacilityTotalKind, IconName>;

@Component({
  selector: 'app-home-facility-totals',
  standalone: false,
  templateUrl: './facility-totals.component.html',
  styleUrl: './facility-totals.component.css',
  host: { '[class.facility-totals-layout--facility]': "model()?.scope.kind === 'facility'" }
})
export class HomeFacilityTotalsComponent {
  readonly reportingThrough = input<Date | 'pending' | undefined>();
  readonly printing = inject(HomePrintState);
  private readonly home = inject(HomeContext);
  private readonly registry = inject(PreviewRegistry);
  private readonly calendarDate = civilDate(new Date());
  private readonly retrySequence = signal(0);
  private readonly sortSelection = signal<{ column: SortColumn; direction: SortDirection; metric: FacilityTotalKind }>(DEFAULT_SORT);

  readonly model = computed(() => {
    const snapshot = this.home.workspace.snapshot();
    const owner = this.home.owner();
    if (!snapshot || !owner) return undefined;
    const scope = homeUtilityScope(owner, snapshot);
    const facilityGuids = new Set(scope.facilityGuids);
    const portfolio = orderFacilities(snapshot.facilities.filter(facility => facility.accountId === snapshot.account.guid), snapshot.account.portfolioFacilityOrder);
    const through = this.reportingThrough();
    const plan = homeFacilityTotalPlan(snapshot, owner, through instanceof Date ? civilDate(through) : undefined);
    return {
      accountGuid: snapshot.account.guid,
      accountCountry: snapshot.account.country,
      scope,
      ...plan,
      range: through === 'pending' ? undefined : plan.range,
      waitingForReporting: through === 'pending',
      facilities: portfolio.filter(facility => facilityGuids.has(facility.guid)),
      portfolio,
      selectedFacility: scope.kind === 'facility' ? portfolio.find(facility => facility.guid === scope.facilityGuid) : undefined,
      metersRoute: accountPortfolioRoute(snapshot.account.guid, 'meters'),
      metersQuery: owner.kind === 'facility' && !snapshot.account.isSingleFacilityCompany ? { facility: owner.guid } : {}
    };
  });

  readonly mapColumn = computed(() => {
    const columns = this.model()?.columns;
    return columns?.find(column => column.kind === this.sortSelection().metric) ?? columns?.[0];
  });

  private readonly peerPlan = computed(() => {
    const model = this.model(), snapshot = this.home.workspace.snapshot();
    const selected = model?.selectedFacility;
    if (!snapshot || !model || !selected || !model.range || model.portfolio.length < 2) return undefined;
    const peers = { ...snapshot, facilities: model.portfolio.filter(facility => facility.guid !== selected.guid) };
    const accountOwner = { kind: 'account' as const, guid: snapshot.account.guid };
    return { model, scope: homeUtilityScope(accountOwner, peers), columns: homeFacilityTotalPlan(peers, accountOwner, model.range.end).columns };
  });

  private readonly result = signal<{
    readonly model: NonNullable<ReturnType<typeof this.model>>;
    readonly revision: number;
    readonly columns: ReadonlyMap<string, ReturnType<typeof homeFacilityTotals>>;
    readonly failed: boolean;
  } | undefined>(undefined);
  private readonly peerResult = signal<{
    readonly plan: NonNullable<ReturnType<typeof this.peerPlan>>;
    readonly kind: FacilityTotalKind;
    readonly revision: number;
    readonly totals: ReturnType<typeof homeFacilityTotals>;
  } | undefined>(undefined);

  readonly view = computed(() => {
    const model = this.model();
    const result = this.result();
    if (!model?.facilities.length || result?.model !== model || result.revision !== this.home.workspace.revision()) return undefined;
    const selected = model.selectedFacility;
    const metric = this.mapColumn()?.kind;
    const cards = selected ? model.columns.map(column => ({
      ...column, icon: METRIC_ICONS[column.kind], active: column.kind === metric, total: result.columns.get(column.kind)?.get(selected.guid)
    })) : [];
    const rows = selected ? [] : model.facilities.map(facility => ({
      guid: facility.guid,
      name: facility.name || 'Unnamed facility',
      route: facilityRoute(facility.guid),
      cells: model.columns.map(column => ({ kind: column.kind, total: result.columns.get(column.kind)?.get(facility.guid) }))
    }));
    const selection = this.sortSelection();
    const sort = selection.column === 'facility' || model.columns.some(column => column.kind === selection.column) ? selection : DEFAULT_SORT;
    const direction = sort.direction === 'ascending' ? 1 : -1;
    const totals = result.columns.get(sort.column);
    rows.sort((left, right) => {
      if (sort.column === 'facility') return direction * left.name.localeCompare(right.name, undefined, { numeric: true });
      const a = totals?.get(left.guid)?.value;
      const b = totals?.get(right.guid)?.value;
      if (a === undefined) return b === undefined ? 0 : 1;
      if (b === undefined) return -1;
      return direction * (a - b);
    });
    return { failed: result.failed, rows, cards, sort, mapTotals: result.columns.get(metric ?? 'energy'),
      hasReadings: cards.some(card => card.total) || rows.some(row => row.cells.some(cell => cell.total)) };
  });

  readonly mapTotals = computed(() => {
    const ownTotals = this.view()?.mapTotals;
    const peers = this.peerResult();
    if (!peers || peers.plan !== this.peerPlan() || peers.revision !== this.home.workspace.revision() || peers.kind !== this.mapColumn()?.kind) return ownTotals;
    return new Map([...peers.totals, ...(ownTotals ?? [])]);
  });

  constructor() {
    effect(cleanup => {
      const model = this.model();
      const revision = this.home.workspace.revision();
      const retry = this.retrySequence();
      this.result.set(undefined);
      if (!model?.facilities.length || model.waitingForReporting) return;
      const range = model.range;
      if (!range) {
        this.result.set({ model, revision, columns: new Map(), failed: false });
        return;
      }

      const controller = new AbortController();
      cleanup(() => controller.abort());
      const sources = model.columns.flatMap(column => column.source ? [column.source] : []);
      const request = { accountGuid: model.accountGuid, scope: model.scope, range, revision, retry };
      void Promise.all(sources.map(source => this.resolve(source, request, controller.signal))).then(results => {
        if (controller.signal.aborted) return;
        this.result.set({
          model, revision,
          columns: new Map(results.map(result => [result.identity.sourceId, homeFacilityTotals(result)])),
          failed: results.some(result => result.state !== 'ready' && result.state !== 'empty')
        });
      }).catch(() => {
        if (!controller.signal.aborted) this.result.set({ model, revision, columns: new Map(), failed: true });
      });
    });
    effect(cleanup => {
      const plan = this.peerPlan(), metric = this.mapColumn();
      const revision = this.home.workspace.revision(), retry = this.retrySequence();
      this.peerResult.set(undefined);
      if (!plan || !metric || this.printing.active()) return;
      const { accountGuid, range, selectedFacility } = plan.model;
      const source = plan.columns.find(column => column.kind === metric.kind)?.source;
      if (!source || !range || !selectedFacility) return;

      // Keep peer data independent so a peer calculation failure never hides the selected facility's total.
      const comparison: UtilityVisualizationSource = { ...source, settings: {
        ...(metric.unit ? { unit: { kind: 'pinned', value: metric.unit } } : {}),
        ...(metric.kind === 'energy' ? { energyTreatment: { kind: 'pinned', value: selectedFacility.energyIsSource ? 'source' : 'site' } } : {})
      } };
      const controller = new AbortController();
      cleanup(() => controller.abort());
      void this.resolve(comparison, { accountGuid, scope: plan.scope, range, revision, retry }, controller.signal).then(result => {
        if (!controller.signal.aborted) this.peerResult.set({ plan, kind: metric.kind, revision, totals: homeFacilityTotals(result) });
      }).catch(() => { /* Map markers remain available when their totals cannot be resolved. */ });
    });
  }

  private async resolve(source: UtilityVisualizationSource, context: {
    accountGuid: string; scope: VisualizationScope; range: { start: string; end: string }; revision: number; retry: number;
  }, signal: AbortSignal) {
    const provider = this.registry.provider('utility');
    if (!provider) throw new Error('Utility calculations are unavailable.');
    const request: VisualizationSourceRequest = {
      identity: {
        accountGuid: context.accountGuid, workspaceRevision: context.revision, scope: context.scope,
        definitionGuid: 'home-facility-totals', definitionRevision: 1, requestId: `home-facility-totals:${context.retry}`, sourceId: source.id
      },
      source,
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'line', stack: 'none' },
      period: { kind: 'fixed', basis: 'calendar', ...context.range },
      comparison: { kind: 'none' },
      dateContext: { calendarDate: this.calendarDate },
      series: []
    };
    return provider.resolve(request, signal);
  }

  sortBy(column: SortColumn): void {
    this.sortSelection.update(current => ({
      column,
      metric: column === 'facility' ? current.metric : column,
      direction: current.column === column
        ? (current.direction === 'ascending' ? 'descending' : 'ascending')
        : (column === 'facility' ? 'ascending' : 'descending')
    }));
  }

  selectMetric(metric: FacilityTotalKind): void {
    this.sortSelection.update(current => current.metric === metric ? current : { column: metric, direction: 'descending', metric });
  }

  retry(): void { this.retrySequence.update(value => value + 1); }
}
