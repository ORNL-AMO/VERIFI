import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { computed, effect, inject, signal, type Signal } from '@angular/core';
import { HomeContext } from '../../context/home-context.service';
import { HomeBrowseSession } from '../../display/home-browse-session.service';
import { HomePrintState } from '../../display/home-print-state.service';
import { HomeDateContext } from '../../display/home-date-context.service';
import { HomeEmissionsProjection } from './home-emissions.service';
import { homeUtilityDefinition, homeUtilityScope, homeUtilityWindow, homeUtilityResolved, type HomeUtilityEvidence, type HomeUtilityWidget } from '@domain/home/home-utilities';
import type { HomeEmissionInputs } from '@domain/home/home-dimensions';
import { civilMonthIndex, civilMonthRange } from '@domain/visualizations/visualization-periods';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';

export interface ReadyUtilities {
  readonly state: 'ready'; readonly snapshot: AccountWorkspaceSnapshot; readonly key: string; readonly range: { start: string; end: string }; readonly previousMonth?: string;
  readonly primary: HomeUtilityEvidence; readonly cost?: HomeUtilityEvidence; readonly emissions?: HomeEmissionInputs; readonly categoryError?: string;
}
export type UtilityState = ReadyUtilities | { readonly state: 'loading' | 'empty' | 'error' | 'unavailable'; readonly message: string };

/** Shared request lifecycle for measured Home tables, dimensions and optional maps. */
export class HomeUtilityRuntime {
  readonly home = inject(HomeContext);
  readonly printing = inject(HomePrintState);
  private readonly browse = inject(HomeBrowseSession);
  private readonly dates = inject(HomeDateContext);
  private readonly registry = inject(PreviewRegistry);
  private readonly emissionProjection = inject(HomeEmissionsProjection);
  readonly retrySequence = signal(0);
  readonly state = signal<UtilityState>({ state: 'loading', message: 'Preparing utility observations…' });
  readonly model = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    return snapshot && owner ? homeUtilityDefinition(this.widget(), owner, snapshot, this.printing.active() ? this.home.definition()?.defaults ?? {} : this.browse.effective()) : undefined;
  });
  readonly requestKey = computed(() => JSON.stringify([this.model(), this.home.owner(), this.home.selectedGuid(), this.widget().id, this.retrySequence()]));
  readonly visibleState = computed<UtilityState>(() => {const state = this.state(); return state.state === 'ready' && (state.snapshot !== this.home.workspace.snapshot() || state.key !== this.requestKey()) ? {state: 'loading', message: 'Preparing current utility observations…'} : state;});
  private readonly cache = new Map<string, ReadyUtilities>();
  private previousSnapshot?: object;
  private previousIntent = '';
  constructor(readonly widget: Signal<HomeUtilityWidget>, readonly active: Signal<boolean>, private readonly comparisons = true) {
    effect(cleanup => {
      const model = this.model(), snapshot = this.home.workspace.snapshot(), active = this.active();
      const intent = this.requestKey();
      const abort = new AbortController(); cleanup(() => abort.abort());
      if (snapshot !== this.previousSnapshot) this.cache.clear();
      if (snapshot !== this.previousSnapshot || intent !== this.previousIntent) this.state.set(this.cache.get(intent) ?? { state: 'loading', message: 'Preparing current utility observations…' });
      this.previousSnapshot = snapshot; this.previousIntent = intent;
      if (!model || !snapshot || !this.home.workspace.isReady()) return;
      if (model.state !== 'ready') { this.state.set({ state: 'unavailable', message: model.message }); return; }
      if (!active) return;
      const identity = { accountGuid: snapshot.account.guid, workspaceRevision: this.home.workspace.revision(), definitionGuid: JSON.stringify(['home-utilities', this.home.owner(), this.home.selectedGuid(), this.widget().id, model.definition]), definitionRevision: 1 };
      const scope = homeUtilityScope(this.home.owner()!, snapshot);
      void (async () => {
        const shared = model.inherit.includes('period') && !this.widget().overrides?.period;
        const resolver = this.registry.dates;
        if (!resolver) throw new Error('Utility date resolution is unavailable.');
        const dates = shared ? await this.dates.resolve(model.definition, identity, abort.signal, true) : await resolver.resolve(model.definition, identity, abort.signal);
        let range = homeUtilityWindow(model.definition, dates);
        if (model.history) range = {start: '0001-01-01', end: '9999-12-31'};
        if (!range) return { state: 'empty' as const, message: 'No eligible saved observations anchor this utility window. Add or review data; no current-date fallback is used.' };
        const count = civilMonthIndex(range.end) - civilMonthIndex(range.start) + 1;
        if (!model.history && (count < 1 || count > 12000 || count * model.meters.length > 250000)) throw new Error('This utility window is too large. Narrow the dates.');
        const prior = civilMonthIndex(range.end) - 12;
        const previousMonth = this.comparisons && prior >= 12 ? civilMonthRange(prior).start : undefined;
        const start = previousMonth && previousMonth < range.start ? previousMonth : range.start;
        const results = await Promise.all(model.definition.sources.map(source => {
          const provider = this.registry.provider(source.kind);
          if (!provider) throw new Error('The utility provider is unavailable.');
          return provider.resolve({ identity: { ...identity, scope, sourceId: source.id, requestId: identity.definitionGuid }, source,
            chart: model.definition.chart!, period: model.history ? {kind: 'all-history'} : { kind: 'fixed', start, end: range.end, basis: 'calendar' }, comparison: { kind: 'none' },
            series: [], dateContext: { calendarDate: dates.calendarDate } }, abort.signal);
        }));
        const evidence = (prefix: string): HomeUtilityEvidence => model.meters.map(meter => ({meterGuid: meter.guid, result: results[model.definition.sources.findIndex(source => source.id === `${prefix}:${meter.guid}`)]}));
        const primary = evidence('usage'), cost = model.measure === 'cost' ? primary : evidence('cost');
        if (model.history) {
          const rows = primary.flatMap(entry => {const resolved = homeUtilityResolved(entry.result); return resolved?.data.kind === 'time-series' ? resolved.data.rows : [];});
          const starts = rows.map(row => row.start).sort(), ends = rows.map(row => row.end).sort();
          if (!starts.length) return {state: 'empty' as const, message: 'No eligible saved emissions history is available.'};
          range = {start: starts[0], end: ends.at(-1)!};
          const months = civilMonthIndex(range.end) - civilMonthIndex(range.start) + 1;
          if (months > 12000 || months * model.meters.length > 250000) throw new Error('This saved history is too large for the Home presentation. Review its sources in Data.');
        }
        let emissions: HomeEmissionInputs | undefined, categoryError: string | undefined;
        if (model.measure === 'emissions') {
          try {const canonical = await this.emissionProjection.acquire(identity, this.home.owner()!, abort.signal);
            const market = model.definition.sources[0].measure === 'market-emissions' ? primary : evidence('alternative');
            emissions = {canonical, market, location: market === primary ? evidence('alternative') : primary};
          } catch (error) {categoryError = error instanceof Error ? error.message : 'Emissions categories are unavailable.';}
        }
        if (primary.every(entry => entry.result.state === 'error') && cost.every(entry => entry.result.state === 'error')) throw new Error('Current utility calculations failed. Retry with current inputs.');
        return { state: 'ready' as const, snapshot, key: intent, range, previousMonth: model.history ? undefined : previousMonth, primary, cost, emissions, categoryError };
      })().then(state => { if (!abort.signal.aborted && snapshot === this.home.workspace.snapshot() && intent === this.requestKey()) {
        if (state.state === 'ready') { this.cache.set(intent, state); while (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!); }
        this.state.set(state);
      } })
        .catch(error => { if (!abort.signal.aborted && snapshot === this.home.workspace.snapshot() && intent === this.requestKey()) this.state.set({ state: 'error', message: error instanceof Error ? error.message : 'Utility calculation failed.' }); });
    });
  }
  retry(): void { this.retrySequence.update(value => value + 1); }
}
