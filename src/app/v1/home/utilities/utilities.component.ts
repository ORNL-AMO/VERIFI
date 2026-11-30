import { HomeEmissionsProjection } from '../home-emissions.service';
import { homeCategoryRows, homeDimensionPanels, type HomeEmissionInputs } from '@domain/home/home-dimensions';
import { homeUtilityMeters, homeUtilityResolved } from '@domain/home/home-utilities';
import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { HomeContext } from '../home-context.service';
import { HomeBrowseSession } from '../home-browse-session.service';
import { HomePrintState } from '../home-print-state.service';
import { HomeDateContext } from '../home-date-context.service';
import { homeUtilityDefinition, homeUtilityScope, homeWaterFacilities, homeUtilityRows, homeUtilityWindow, type HomeUtilityRow, type HomeUtilityEvidence, type HomeUtilityWidget } from '@domain/home/home-utilities';
import { civilMonthIndex, civilMonthRange } from '@domain/visualizations/visualization-periods';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import type { VisualizationObservation } from '@domain/visualizations/visualization-source-provider';
import { accountPortfolioRoute, accountSettingsRoute, facilityMeterRoute } from '@app/v1/routing/workspace-route';

interface ReadyUtilities {
  readonly state: 'ready'; readonly snapshot: AccountWorkspaceSnapshot; readonly key: string; readonly range: { start: string; end: string }; readonly previousMonth?: string;
  readonly primary: HomeUtilityEvidence; readonly cost?: HomeUtilityEvidence; readonly emissions?: HomeEmissionInputs; readonly categoryError?: string;
}
type UtilityState = ReadyUtilities | { readonly state: 'loading' | 'empty' | 'error' | 'unavailable'; readonly message: string };
export function homeUtilityValueLabel(value: VisualizationObservation): string {
  return value.state === 'observed' && Number.isFinite(value.value)
    ? `${value.value.toLocaleString('en-US', { maximumFractionDigits: 2 })}${value.partial ? ' (partial)' : ''}`
    : `Unavailable${value.state === 'observed' ? '' : ` · ${value.reason}`}`;
}

@Component({ selector: 'app-home-utilities', standalone: false, templateUrl: './utilities.component.html', styleUrl: './utilities.component.css' })
export class HomeUtilitiesComponent {
  readonly widget = input.required<HomeUtilityWidget>();
  readonly active = input(true);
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
  readonly settingsRoute = computed(() => accountSettingsRoute(this.home.workspace.account()?.guid ?? '', 'goals'));
  readonly dataRoute = computed(() => { const account = this.home.workspace.account(); return account ? accountPortfolioRoute(account.guid, 'meters') : ['/v1']; });
  readonly dataQuery = computed(() => { const owner = this.home.owner(); return owner?.kind === 'facility' && !this.home.workspace.account()?.isSingleFacilityCompany ? { facility: owner.guid } : {}; });
  readonly context = computed(() => {
    const model = this.model();
    if (model?.state !== 'ready') return '';
    const energy = model.definition.sources.find(s => s.kind === 'utility' && s.measure === 'energy');
    const treatment = energy?.settings?.energyTreatment;
    return `${this.home.ownerName()} · ${model.measure === 'emissions' ? model.definition.sources[0].kind === 'utility' && model.definition.sources[0].measure === 'location-emissions' ? 'Location emissions' : 'Market emissions' : model.measure === 'energy' ? `${treatment?.kind === 'pinned' ? treatment.value : 'owner'} energy basis` : model.measure === 'water' ? 'Intake and discharge remain separate' : 'Recorded spending (USD)'}`;
  });
  readonly rows = computed(() => {
    const state = this.state(), snapshot = this.home.workspace.snapshot(), owner = this.home.owner(), widget = this.widget();
    if (state.state !== 'ready' || state.snapshot !== snapshot || state.key !== this.requestKey() || !snapshot || !owner) return [];
    const grouping = widget.kind === 'summary' ? 'total' : widget.settings.view === 'utility-summary' ? 'source' : 'detail';
    return this.present(homeUtilityRows(snapshot, owner, widget.settings.measure, state.primary, state.cost, state.range, grouping));
  });
  readonly totals = computed(() => {
    const state = this.state(), snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    return state.state === 'ready' && state.snapshot === snapshot && state.key === this.requestKey() && snapshot && owner && this.widget().kind !== 'summary'
      ? this.present(homeUtilityRows(snapshot, owner, this.widget().settings.measure, state.primary, state.cost, state.range, 'total')) : [];
  });
  readonly waterFacilities = computed(() => {
    const state = this.state(), snapshot = this.home.workspace.snapshot(), owner = this.home.owner(), widget = this.widget();
    if (state.state !== 'ready' || state.snapshot !== snapshot || state.key !== this.requestKey() || !snapshot || owner?.kind !== 'account' || widget.kind !== 'table' || widget.settings.view !== 'utility-detail' || widget.settings.measure !== 'water') return undefined;
    return homeWaterFacilities(snapshot, state.primary, state.cost, state.range).map(row => ({...row,
      route: accountPortfolioRoute(snapshot.account.guid, 'meters'), query: {facility: row.facility.guid},
      intakeValue: homeUtilityValueLabel(row.intake.total), dischargeValue: homeUtilityValueLabel(row.discharge.total), costValue: homeUtilityValueLabel(row.cost.total)}));
  });
  readonly subtypeRows = computed(() => {
    const state = this.visibleState(), owner = this.home.owner(), widget = this.widget();
    return state.state === 'ready' && owner && widget.kind === 'table' && widget.settings.view === 'utility-summary' && widget.settings.measure === 'water'
      ? this.present(homeUtilityRows(state.snapshot, owner, 'water', state.primary, state.cost, state.range, 'subtype')) : [];
  });
  readonly categoryRows = computed(() => {
    const state = this.visibleState(), owner = this.home.owner(), widget = this.widget();
    return state.state === 'ready' && owner && state.emissions && widget.kind === 'table' && widget.settings.view === 'utility-summary' && widget.settings.measure === 'emissions'
      ? homeCategoryRows(state.emissions, homeUtilityMeters(state.snapshot, owner, 'emissions'), state.range).map(row => ({...row,
        marketValues: [row.market.total, row.market.latest, row.market.previous, row.market.average, row.market.previousDelta, row.market.averageDelta].map(homeUtilityValueLabel),
        locationValues: [row.location.total, row.location.latest, row.location.previous, row.location.average, row.location.previousDelta, row.location.averageDelta].map(homeUtilityValueLabel)})) : [];
  });
  readonly panels = computed(() => { const state = this.visibleState(), widget = this.widget(), owner = this.home.owner();
    return state.state === 'ready' && widget.kind === 'utility-chart' && owner ? homeDimensionPanels(state.snapshot, owner, widget.settings, state.primary, state.range, state.emissions) : [];
  });
  readonly hasAcquisitionError = computed(() => { const state = this.state(); return state.state === 'ready' && [...state.primary, ...state.cost ?? []].some(entry => entry.result.state === 'error'); });
  readonly visibleState = computed<UtilityState>(() => { const state = this.state(); return state.state === 'ready' && (state.snapshot !== this.home.workspace.snapshot() || state.key !== this.requestKey()) ? {state: 'loading', message: 'Preparing current utility observations…'} : state; });
  readonly comparisons = computed(() => { const widget = this.widget(); return widget.kind === 'table' && widget.settings.view === 'utility-summary'; });
  private readonly cache = new Map<string, ReadyUtilities>();
  private previousSnapshot?: object;
  private previousIntent = '';
  constructor() {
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
        const previousMonth = prior >= 12 ? civilMonthRange(prior).start : undefined;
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
      })().then(state => { if (!abort.signal.aborted && snapshot === this.home.workspace.snapshot()) {
        if (state.state === 'ready') { this.cache.set(intent, state); while (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!); }
        this.state.set(state);
      } })
        .catch(error => { if (!abort.signal.aborted && snapshot === this.home.workspace.snapshot()) this.state.set({ state: 'error', message: error instanceof Error ? error.message : 'Utility calculation failed.' }); });
    });
  }
  retry(): void { this.retrySequence.update(value => value + 1); }
  private present(rows: readonly HomeUtilityRow[]) {
    const measure = this.widget().settings.measure, account = this.home.workspace.account();
    const name = measure === 'cost' ? 'Recorded cost' : measure === 'energy' ? 'Measured energy' : measure === 'water' ? 'Water consumption' : 'Emissions';
    return rows.flatMap(row => [
      { ...row, metric: row.usage, metricLabel: name, id: `${row.id}:usage` },
      ...(measure === 'cost' ? [] : [{ ...row, metric: row.cost, metricLabel: 'Recorded cost', id: `${row.id}:cost` }])
    ]).map(row => ({ ...row, route: row.meterGuid && row.facilityGuid ? facilityMeterRoute(row.facilityGuid, row.meterGuid)
      : account ? accountPortfolioRoute(account.guid, 'meters') : ['/v1'],
      query: row.facilityGuid && !row.meterGuid && !account?.isSingleFacilityCompany ? { facility: row.facilityGuid } : {},
      values: [row.metric.total, row.metric.latest, row.metric.previous, row.metric.average, row.metric.previousDelta, row.metric.averageDelta].map(homeUtilityValueLabel),
      comparisonValues: [row.metric.latest, row.metric.previous, row.metric.average, row.metric.previousDelta, row.metric.averageDelta].map(homeUtilityValueLabel),
      coverage: `${row.metric.observed} / ${row.metric.expected} meter-month observations${row.metric.excluded ? ` · ${row.metric.excluded} excluded` : ''}` }));
  }
}
