import { HomeUtilityRuntime } from '../home-utility-runtime';
import { homeCategoryRows, homeDimensionPanels } from '@domain/home/home-dimensions';
import { homeUtilityMeters } from '@domain/home/home-utilities';
import { Component, computed, input } from '@angular/core';
import { homeWaterFacilities, homeUtilityRows, type HomeUtilityRow, type HomeUtilityWidget } from '@domain/home/home-utilities';
import type { VisualizationObservation } from '@domain/visualizations/visualization-source-provider';
import { accountPortfolioRoute, accountSettingsRoute, facilityMeterRoute } from '@app/v1/routing/workspace-route';

export function homeUtilityValueLabel(value: VisualizationObservation): string {
  return value.state === 'observed' && Number.isFinite(value.value)
    ? `${value.value.toLocaleString('en-US', { maximumFractionDigits: 2 })}${value.partial ? ' (partial)' : ''}`
    : `Unavailable${value.state === 'observed' ? '' : ` · ${value.reason}`}`;
}

@Component({ selector: 'app-home-utilities', standalone: false, templateUrl: './utilities.component.html', styleUrl: './utilities.component.css' })
export class HomeUtilitiesComponent {
  readonly widget = input.required<HomeUtilityWidget>();
  readonly active = input(true);
  private readonly runtime = new HomeUtilityRuntime(this.widget, this.active);
  readonly home = this.runtime.home;
  readonly printing = this.runtime.printing;
  readonly state = this.runtime.state;
  readonly model = this.runtime.model;
  readonly requestKey = this.runtime.requestKey;
  readonly retrySequence = this.runtime.retrySequence;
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
  readonly visibleState = this.runtime.visibleState;
  readonly comparisons = computed(() => { const widget = this.widget(); return widget.kind === 'table' && widget.settings.view === 'utility-summary'; });
  retry(): void {this.runtime.retry();}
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
