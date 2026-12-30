import { Component, computed, effect, inject, signal } from '@angular/core';
import { homeFacilityTotalColumns, homeFacilityTotals, homeTotalsOwner, type FacilityTotalKind, type ObservedUtilityTotal } from '@domain/home/home-facility-totals';
import { homeMeasuredRange, homeObservedUtilityMonths, type HomeMonthRange } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import type { UtilityVisualizationSource, VisualizationPeriod, VisualizationScope } from '@domain/visualizations/visualization-definition';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import { accountPortfolioRoute } from '@app/v1/routing/workspace-route';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { HomeContext } from '../../../context/home-context.service';
import { HomeBrowseSession } from '../../../display/home-browse-session.service';
import { HomePrintState } from '../../../display/home-print-state.service';
import { HomeUtilityHistory } from '../../../display/home-utility-history.service';

const METRIC_ICONS = { energy: 'energy', water: 'droplet', cost: 'invoice' } satisfies Record<FacilityTotalKind, IconName>;
type UtilityRollup = NonNullable<ReturnType<typeof homeFacilityTotals>>;

function spanMonths(ranges: readonly HomeMonthRange[]): HomeMonthRange | undefined {
  let start: string | undefined, end: string | undefined;
  for (const range of ranges) {
    if (!start || range.start < start) start = range.start;
    if (!end || range.end > end) end = range.end;
  }
  return start && end ? { start, end } : undefined;
}

@Component({
  selector: 'app-home-facility-totals',
  standalone: false,
  templateUrl: './facility-totals.component.html',
  styleUrl: './facility-totals.component.css'
})
export class HomeFacilityTotalsComponent {
  readonly printing = inject(HomePrintState);
  private readonly home = inject(HomeContext);
  private readonly browse = inject(HomeBrowseSession);
  private readonly registry = inject(PreviewRegistry);
  private readonly utilityHistory = inject(HomeUtilityHistory);
  private readonly calendarDate = civilDate(new Date());
  private readonly retrySequence = signal(0);
  private readonly metricSelection = signal<FacilityTotalKind>('energy');
  private readonly displaySettings = computed(() => this.browse.effective().displaySettings, {
    equal: (previous, next) => JSON.stringify(previous) === JSON.stringify(next)
  });

  readonly model = computed(() => {
    const snapshot = this.home.workspace.snapshot();
    const owner = this.home.owner();
    if (!snapshot || !owner) return undefined;
    const scope = homeUtilityScope(owner, snapshot);
    const facilityGuids = new Set(scope.facilityGuids);
    const portfolio = orderFacilities(snapshot.facilities.filter(facility => facility.accountId === snapshot.account.guid), snapshot.account.portfolioFacilityOrder);
    return {
      accountGuid: snapshot.account.guid,
      accountCountry: snapshot.account.country,
      calendar: homeTotalsOwner(snapshot, owner),
      scope,
      columns: homeFacilityTotalColumns(snapshot, owner, { displaySettings: this.displaySettings() }),
      facilities: portfolio.filter(facility => facilityGuids.has(facility.guid)),
      portfolio,
      showMap: !snapshot.account.isSingleFacilityCompany,
      selectedFacility: scope.kind === 'facility' ? portfolio.find(facility => facility.guid === scope.facilityGuid) : undefined,
      metersRoute: accountPortfolioRoute(snapshot.account.guid, 'meters'),
      metersQuery: owner.kind === 'facility' && !snapshot.account.isSingleFacilityCompany ? { facility: owner.guid } : {}
    };
  });

  readonly mapColumn = computed(() => {
    const columns = this.model()?.columns;
    return columns?.find(column => column.kind === this.metricSelection()) ?? columns?.[0];
  });

  private readonly peerPlan = computed(() => {
    const model = this.model(), snapshot = this.home.workspace.snapshot();
    const selected = model?.selectedFacility;
    const range = this.window().range;
    const period: VisualizationPeriod | undefined = this.allHistory() ? { kind: 'all-history' }
      : range ? { kind: 'fixed', basis: 'calendar', ...range } : undefined;
    if (!snapshot || !model?.showMap || !selected || !period || model.portfolio.length < 2) return undefined;
    const peers = { ...snapshot, facilities: model.portfolio.filter(facility => facility.guid !== selected.guid) };
    const accountOwner = { kind: 'account' as const, guid: snapshot.account.guid };
    return { model, period, scope: homeUtilityScope(accountOwner, peers), columns: homeFacilityTotalColumns(peers, accountOwner) };
  });

  private readonly result = signal<{
    readonly model: NonNullable<ReturnType<typeof this.model>>;
    readonly revision: number;
    readonly columns: ReadonlyMap<string, UtilityRollup>;
    readonly failures: ReadonlySet<string>;
    readonly period: VisualizationPeriod | undefined;
  } | undefined>(undefined);
  private readonly peerResult = signal<{
    readonly plan: NonNullable<ReturnType<typeof this.peerPlan>>;
    readonly kind: FacilityTotalKind;
    readonly revision: number;
    readonly totals?: ReadonlyMap<string, ObservedUtilityTotal>;
    readonly range?: HomeMonthRange;
    readonly failed: boolean;
  } | undefined>(undefined);
  readonly currentPeers = computed(() => {
    const peers = this.peerResult();
    return peers && peers.plan === this.peerPlan() && peers.revision === this.home.workspace.revision()
      && peers.kind === this.mapColumn()?.kind ? peers : undefined;
  });

  readonly allHistory = computed(() => this.browse.effective().period?.kind === 'all-history');
  readonly window = computed(() => homeMeasuredRange(this.model()?.calendar, this.utilityHistory.current()?.months ?? [], this.calendarDate, this.browse.effective().period));
  private readonly period = computed<VisualizationPeriod | undefined>(() => {
    const range = this.window().range;
    return range ? { kind: 'fixed', basis: 'calendar', ...range } : undefined;
  });

  readonly view = computed(() => {
    const result = this.result();
    if (!result || result.model !== this.model() || result.revision !== this.home.workspace.revision() || result.period !== this.period()) return undefined;
    const { model, columns, failures } = result;
    const metric = this.mapColumn()?.kind;
    const cards = model.columns.map(column => ({
      ...column, icon: METRIC_ICONS[column.kind], active: column.kind === metric, total: columns.get(column.kind)?.total
    }));
    const selected = metric && columns.get(metric);
    return { failed: failures.size > 0, metricFailed: !!metric && failures.has(metric), cards,
      mapTotals: selected?.facilities, groupTotals: selected?.groupTotals, hasReadings: cards.some(card => card.total) };
  });

  readonly mapHistoryRange = computed(() => {
    const peers = this.currentPeers()?.range;
    const own = this.allHistory() ? this.window().range : undefined;
    return peers && own ? spanMonths([peers, own]) : peers;
  });

  readonly mapTotals = computed(() => {
    const ownTotals = this.view()?.mapTotals;
    const peers = this.currentPeers()?.totals;
    return peers ? new Map([...peers, ...(ownTotals ?? [])]) : ownTotals;
  });

  constructor() {
    effect(cleanup => {
      const model = this.model();
      const snapshot = this.home.workspace.snapshot(), coverage = this.utilityHistory.current();
      const revision = this.home.workspace.revision();
      const retry = this.retrySequence();
      this.result.set(undefined);
      if (!snapshot || !model?.facilities.length || !coverage || this.window().periodIssue) return;
      const sources = model.columns.flatMap(column => column.source ? [column.source] : []);
      const columns = new Map<string, UtilityRollup>(), failures = new Set<string>();
      const period = this.period();
      if (!period || !coverage.months) {
        for (const source of sources) {
          if (!coverage.months) failures.add(source.id);
          else {
            const totals = homeFacilityTotals(snapshot, source, model.scope);
            if (totals) columns.set(source.id, totals);
          }
        }
        this.result.set({ model, revision, period, columns, failures });
        return;
      }
      const controller = new AbortController();
      cleanup(() => controller.abort());
      const request = { accountGuid: model.accountGuid, scope: model.scope, period, revision, retry };
      void Promise.allSettled(sources.map(source => this.resolve(source, request, controller.signal)
        .then(result => homeFacilityTotals(snapshot, source, model.scope, result)))).then(results => {
        if (controller.signal.aborted) return;
        results.forEach((result, index) => {
          const id = sources[index].id;
          if (result.status === 'fulfilled' && result.value) columns.set(id, result.value);
          else failures.add(id);
        });
        this.result.set({ model, revision, period, columns, failures });
      });
    });
    effect(cleanup => {
      const plan = this.peerPlan(), metric = this.mapColumn();
      const snapshot = this.home.workspace.snapshot();
      const revision = this.home.workspace.revision(), retry = this.retrySequence();
      this.peerResult.set(undefined);
      if (!snapshot || !plan || !metric || this.printing.active()) return;
      const { accountGuid, selectedFacility } = plan.model;
      const { period } = plan;
      const source = plan.columns.find(column => column.kind === metric.kind)?.source;
      if (!source || !period || !selectedFacility) return;

      // Keep peer data independent so a peer calculation failure never hides the selected facility's total.
      const comparison: UtilityVisualizationSource = { ...source, settings: {
        ...(metric.unit ? { unit: { kind: 'pinned', value: metric.unit } } : {}),
        ...(metric.kind === 'energy' ? { energyTreatment: metric.source?.settings?.energyTreatment?.kind === 'pinned'
          ? metric.source.settings.energyTreatment : { kind: 'pinned', value: selectedFacility.energyIsSource ? 'source' : 'site' } } : {})
      } };
      const controller = new AbortController();
      cleanup(() => controller.abort());
      void this.resolve(comparison, { accountGuid, scope: plan.scope, period, revision, retry }, controller.signal)
        .then(result => {
          if (controller.signal.aborted) return;
          const totals = homeFacilityTotals(snapshot, comparison, plan.scope, result);
          const range = period.kind === 'all-history'
            ? homeMeasuredRange(undefined, homeObservedUtilityMonths([result]), this.calendarDate, period).range : undefined;
          this.peerResult.set({ plan, kind: metric.kind, revision, totals: totals?.facilities, range, failed: !totals });
        }).catch(() => {
          if (!controller.signal.aborted) this.peerResult.set({ plan, kind: metric.kind, revision, failed: true });
        });
    });
  }

  private async resolve(source: UtilityVisualizationSource, context: {
    accountGuid: string; scope: VisualizationScope; period: VisualizationPeriod; revision: number; retry: number;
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
      period: context.period,
      comparison: { kind: 'none' },
      dateContext: { calendarDate: this.calendarDate },
      series: []
    };
    return provider.resolve(request, signal);
  }

  selectMetric(metric: FacilityTotalKind): void {
    this.metricSelection.set(metric);
  }

  retry(): void {
    this.utilityHistory.retry();
    this.retrySequence.update(value => value + 1);
  }
}
