import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { homeFacilityTotalColumns, homeFacilityTotals, homeTotalsOwner, type FacilityTotalKind, type ObservedUtilityTotal } from '@domain/home/home-facility-totals';
import { homeMeasuredRange, homeObservedUtilityMonths, type HomeMonthRange } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import type { UtilityVisualizationSource, VisualizationPeriod } from '@domain/visualizations/visualization-definition';
import { accountPortfolioRoute } from '@app/v1/routing/workspace-route';
import { orderFacilities } from '@app/v1/shared/facilities/facility-order';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { HomeUtilityRequests, type HomeUtilityRequest } from '../../../display/home-utility-requests.service';
import { HomeContext } from '../../../context/home-context.service';
import { HomeBrowseSession } from '../../../display/home-browse-session.service';
import { HomePrintState } from '../../../display/home-print-state.service';
import { HomeUtilityHistory } from '../../../display/home-utility-history.service';
import { HomeFacilityTotalsCache, type FacilityUtilityRollup } from './facility-totals-cache.service';

const METRIC_ICONS = { energy: 'energy', water: 'droplet', cost: 'invoice' } satisfies Record<FacilityTotalKind, IconName>;

interface AppliedTotal {
  readonly range: HomeMonthRange;
  readonly unit: string;
  readonly basis?: 'Site' | 'Source';
}

type TotalState = { readonly state: 'ready'; readonly rollup?: FacilityUtilityRollup } | { readonly state: 'error' }
  | { readonly state: 'loading'; readonly previous?: AppliedTotal & { readonly total: ObservedUtilityTotal } };

interface CompletedTotal {
  readonly ownerKey: string;
  readonly key: string;
  readonly revision: number;
  readonly attempt: number;
  readonly applied: AppliedTotal;
  readonly result: Exclude<TotalState, { state: 'loading' }>;
}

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
  private readonly requests = inject(HomeUtilityRequests);
  private readonly utilityHistory = inject(HomeUtilityHistory);
  private readonly cache = inject(HomeFacilityTotalsCache);
  private readonly calendarDate = civilDate(new Date());
  private readonly totalRetryAttempts = { energy: signal(0), water: signal(0), cost: signal(0) };
  private readonly peerRetryAttempt = signal(0);
  private readonly metricSelection = signal<FacilityTotalKind>('energy');
  private readonly displaySettings = computed(() => this.browse.effective().displaySettings, {
    equal: (previous, next) => JSON.stringify(previous) === JSON.stringify(next)
  });

  readonly model = computed(() => {
    const snapshot = this.home.workspace.snapshot();
    const owner = this.home.owner();
    if (!snapshot || !owner || !this.home.workspace.isReady()) return undefined;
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

  private readonly ownerKey = computed(() => {
    const owner = this.home.owner();
    return owner ? JSON.stringify([this.home.workspace.sessionRevision(), owner]) : undefined;
  });
  private readonly groupKey = computed(() => {
    const model = this.model();
    if (!model) return;
    const facilities = new Set(model.scope.facilityGuids);
    return JSON.stringify(this.home.workspace.meterGroups()
      .filter(group => group.accountId === model.accountGuid && facilities.has(group.facilityId))
      .map(group => JSON.stringify([group.facilityId, group.guid, group.name])).sort());
  });

  readonly mapColumn = computed(() => {
    const columns = this.model()?.columns;
    return columns?.find(column => column.kind === this.metricSelection()) ?? columns?.[0];
  });

  private readonly peerPlan = computed(() => {
    const model = this.model(), snapshot = this.home.workspace.snapshot();
    const selected = model?.selectedFacility;
    if (!snapshot || !model?.showMap || !selected || model.portfolio.length < 2) return undefined;
    const period: VisualizationPeriod | undefined = this.allHistory() ? { kind: 'all-history' } : this.boundedPeriod();
    if (!period) return undefined;
    const peers = { ...snapshot, facilities: model.portfolio.filter(facility => facility.guid !== selected.guid) };
    const accountOwner = { kind: 'account' as const, guid: snapshot.account.guid };
    return { model, period, scope: homeUtilityScope(accountOwner, peers), columns: homeFacilityTotalColumns(peers, accountOwner) };
  });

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
  private readonly boundedPeriod = computed<Extract<VisualizationPeriod, { kind: 'fixed' }> | undefined>(() => {
    const range = this.window().range;
    return range && { kind: 'fixed', basis: 'calendar', ...range };
  }, { equal: (previous, next) => previous?.start === next?.start && previous?.end === next?.end });
  private readonly totals = {
    energy: this.observeTotal('energy'), water: this.observeTotal('water'), cost: this.observeTotal('cost')
  };

  readonly view = computed(() => {
    const model = this.model();
    if (!model) return undefined;
    const metric = this.mapColumn()?.kind;
    const cards = model.columns.map(column => {
      const result = this.totals[column.kind]();
      const previous = result.state === 'loading' && !this.printing.active() ? result.previous : undefined;
      return { ...column, icon: METRIC_ICONS[column.kind], active: column.kind === metric, state: result.state, previous,
        total: result.state === 'ready' ? result.rollup?.total : previous?.total };
    });
    const selected = metric ? this.totals[metric]() : undefined;
    const rollup = selected?.state === 'ready' ? selected.rollup : undefined;
    return { cards, loading: cards.some(card => card.state === 'loading'), failed: cards.some(card => card.state === 'error'),
      metricLoading: selected?.state === 'loading', metricFailed: selected?.state === 'error',
      mapTotals: rollup?.facilities, groupTotals: rollup?.groupTotals, hasReadings: cards.some(card => card.total) };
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

  private observeTotal(kind: FacilityTotalKind) {
    const retryAttempt = this.totalRetryAttempts[kind];
    const completed = signal<CompletedTotal | undefined>(undefined);
    const column = computed(() => this.model()?.columns.find(item => item.kind === kind));
    const plan = computed(() => {
      const snapshot = this.home.workspace.snapshot(), model = this.model(), source = column()?.source;
      const ownerKey = this.ownerKey(), coverage = this.utilityHistory.current();
      const period = this.boundedPeriod();
      if (!snapshot || !model?.facilities.length || !source || !ownerKey || !coverage?.months || !period) return;
      const request: HomeUtilityRequest = { feature: 'home-facility-totals', accountGuid: model.accountGuid, scope: model.scope,
        source, period, traceType: 'line', dateContext: { calendarDate: this.calendarDate } };
      const requestKey = this.requests.requestKey(request);
      if (!requestKey) return;
      const treatment = source.settings?.energyTreatment;
      const isSource = treatment?.kind === 'pinned' ? treatment.value === 'source' : model.calendar?.energyIsSource;
      const applied: AppliedTotal = { range: period, unit: column()?.unit ?? '', ...(kind === 'energy' ? { basis: isSource ? 'Source' : 'Site' } : {}) };
      return { key: JSON.stringify([requestKey, this.groupKey()]), ownerKey, snapshot, request, applied };
    });

    effect(cleanup => {
      const current = plan(), ownerKey = this.ownerKey();
      const revision = this.home.workspace.revision(), attempt = retryAttempt();
      const previous = untracked(completed);
      if (previous && previous.ownerKey !== ownerKey) completed.set(undefined);
      if (!current || (previous?.key === current.key && (previous.result.state === 'ready'
        || (previous.revision === revision && previous.attempt === attempt)))) return;

      const publish = (result: CompletedTotal['result']) => completed.set({ key: current.key, ownerKey: current.ownerKey,
        applied: current.applied, revision, attempt, result });
      const cached = this.cache.read(current.key);
      if (cached) {
        publish({ state: 'ready', rollup: cached });
        return;
      }

      const controller = new AbortController();
      cleanup(() => controller.abort());
      const isCurrent = () => !controller.signal.aborted && plan()?.key === current.key
        && this.home.workspace.revision() === revision && retryAttempt() === attempt;
      void this.requests.resolve(current.request, controller.signal).then(response => {
        if (!isCurrent()) return;
        const rollup = homeFacilityTotals(current.snapshot, current.request.source, current.request.scope, response);
        if (rollup) this.cache.save(current.key, rollup);
        publish(rollup ? { state: 'ready', rollup } : { state: 'error' });
      }).catch(() => { if (isCurrent()) publish({ state: 'error' }); });
    });

    return computed<TotalState>(() => {
      const source = column()?.source;
      if (!source) return { state: 'ready' };
      const coverage = this.utilityHistory.current(), window = this.window();
      if ((coverage && !coverage.months) || window.periodIssue) return { state: 'error' };
      if (coverage && !window.range) {
        const model = this.model(), snapshot = this.home.workspace.snapshot();
        return { state: 'ready', rollup: model && snapshot ? homeFacilityTotals(snapshot, source, model.scope) : undefined };
      }

      const current = plan(), previous = completed();
      if (previous && current?.key === previous.key && (previous.result.state === 'ready'
        || (previous.revision === this.home.workspace.revision() && previous.attempt === retryAttempt()))) return previous.result;

      const total = previous && previous.ownerKey === this.ownerKey() && previous.result.state === 'ready' ? previous.result.rollup?.total : undefined;
      return { state: 'loading', previous: total && previous ? { ...previous.applied, total } : undefined };
    });
  }

  constructor() {
    effect(cleanup => {
      const plan = this.peerPlan(), metric = this.mapColumn();
      const snapshot = this.home.workspace.snapshot();
      const revision = this.home.workspace.revision();
      this.peerRetryAttempt();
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
      void this.requests.resolve({ feature: 'home-facility-totals', accountGuid, scope: plan.scope, source: comparison, period,
        traceType: 'line', dateContext: { calendarDate: this.calendarDate } }, controller.signal)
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

  selectMetric(metric: FacilityTotalKind): void {
    this.metricSelection.set(metric);
  }

  retry(): void {
    const coverage = this.utilityHistory.current();
    if (coverage && !coverage.months) {
      this.utilityHistory.retry();
      return;
    }
    for (const card of this.view()?.cards ?? []) {
      if (card.state === 'error') this.totalRetryAttempts[card.kind].update(attempt => attempt + 1);
    }
  }

  retryPeers(): void {
    this.peerRetryAttempt.update(attempt => attempt + 1);
  }
}
