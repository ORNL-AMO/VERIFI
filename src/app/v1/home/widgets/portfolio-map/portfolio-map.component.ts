import { Component, computed, effect, inject, input, signal } from '@angular/core';
import type { HomeWidget } from '@domain/home/home-dashboard';
import { homeMapPanels, homeMapUtilityWidget, type HomeZipCoordinate } from '@domain/home/home-maps';
import { HomeContext } from '../../context/home-context.service';
import { HomeUtilityRuntime } from '../utilities/home-utility-runtime';
import { HOME_LAND_MAP, HomeMapAssets } from '../../display/home-map-assets.service';
import { homeUtilityValueLabel } from '../utilities/utilities.component';
import { accountPortfolioRoute, accountSettingsRoute } from '@app/v1/routing/workspace-route';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';

export interface HomeMapPoint {readonly name: string; readonly value: number[]}
/** Always update the scale: the shared chart host intentionally merges component options. */
export function homePortfolioMapOption(label: string, unit: string, observed: readonly HomeMapPoint[], missing: readonly HomeMapPoint[]): V1EChartsOption {
  const values = observed.map(point => point.value[2]), min = Math.min(...values), max = Math.max(...values), varied = values.length > 0 && min !== max;
  return {animation: false,
    geo: {map: HOME_LAND_MAP, roam: false, silent: true, itemStyle: {areaColor: 'var(--v1-surface-muted)', borderColor: 'var(--v1-border)'}, emphasis: {disabled: true}},
    tooltip: {trigger: 'item'},
    visualMap: {id: 'metric-scale', type: 'continuous', show: varied, min: values.length ? min : 0, max: values.length ? max : 0, dimension: 2, seriesIndex: varied ? [0] : [], calculable: false, textStyle: {color: 'var(--v1-text)'}, orient: 'horizontal', left: 'center', bottom: 0, inRange: {color: ['var(--v1-chart-series-2)', 'var(--v1-chart-series-1)']}},
    series: [{id: 'observed', name: `${label} (${unit})`, type: 'scatter', coordinateSystem: 'geo', symbolSize: 12, encode: {tooltip: [2]}, data: [...observed]},
      {id: 'unavailable', name: 'Unavailable value', type: 'scatter', coordinateSystem: 'geo', symbol: 'emptyCircle', symbolSize: 12, itemStyle: {color: 'var(--v1-muted)'}, encode: {tooltip: []}, data: [...missing]}]};
}

@Component({selector: 'app-home-portfolio-map', standalone: false, templateUrl: './portfolio-map.component.html', styleUrl: './portfolio-map.component.css'})
export class HomePortfolioMapComponent {
  readonly widget = input.required<Extract<HomeWidget, {kind: 'map'}>>();
  readonly active = input(true);
  readonly home = inject(HomeContext);
  readonly utilityWidget = computed(() => homeMapUtilityWidget(this.widget()));
  private readonly demand = computed(() => this.active() && this.home.owner()?.kind === 'account');
  readonly runtime = new HomeUtilityRuntime(this.utilityWidget, this.demand, false);
  readonly assets = inject(HomeMapAssets);
  readonly coordinates = signal<readonly HomeZipCoordinate[]>([]);
  readonly assetState = signal<'loading' | 'ready' | 'error'>('loading');
  readonly assetError = signal('');
  readonly assetAttempt = signal(0);
  readonly dataRoute = computed(() => accountPortfolioRoute(this.home.workspace.account()?.guid ?? '', 'meters'));
  readonly settingsRoute = computed(() => accountSettingsRoute(this.home.workspace.account()?.guid ?? '', 'goals'));
  readonly current = this.runtime.visibleState;
  readonly hasAcquisitionError = computed(() => {const state = this.current(); return state.state === 'ready' && state.primary.some(entry => entry.result.state === 'error');});
  readonly context = computed(() => {const model = this.runtime.model();
    return model?.state === 'ready' ? `${this.widget().settings.measure} · ${this.widget().settings.measure === 'emissions' ? model.definition.sources[0].measure === 'location-emissions' ? 'location treatment' : 'market treatment' : this.widget().settings.measure === 'energy' ? model.definition.sources[0].settings?.energyTreatment?.kind === 'pinned' ? `${model.definition.sources[0].settings.energyTreatment.value} basis` : 'owner energy basis' : this.widget().settings.measure === 'cost' ? 'recorded cost' : 'separate intake/discharge'}` : this.widget().settings.measure;
  });
  readonly panels = computed(() => {
    const snapshot = this.home.workspace.snapshot(), current = this.current();
    if (!snapshot || this.home.owner()?.kind !== 'account' || !this.home.workspace.isReady()) return [];
    const range = current.state === 'ready' ? current.range : undefined;
    const panels = homeMapPanels(snapshot, this.widget().settings.measure, current.state === 'ready' ? current.primary : [], range, this.coordinates());
    return panels.map(panel => {
      const rows = panel.rows.map(row => ({...row, value: row.metric ? homeUtilityValueLabel(row.metric.total) : 'Unavailable · no resolved utility window',
        coverage: row.metric ? `${row.metric.observed}/${row.metric.expected} meter-month observations${row.metric.excluded ? ` · ${row.metric.excluded} excluded` : ''}` : 'No resolved utility window',
        route: accountPortfolioRoute(snapshot.account.guid, 'meters'), query: {facility: row.facility.guid},
        location: row.coordinate.lat !== undefined && row.coordinate.lon !== undefined ? `${row.coordinate.lat}, ${row.coordinate.lon} degrees · ${row.coordinate.message}` : row.coordinate.message}));
      const observed = rows.flatMap(row => row.coordinate.lat !== undefined && row.coordinate.lon !== undefined && row.metric?.total.state === 'observed' && Number.isFinite(row.metric.total.value)
        ? [{name: row.facility.name, value: [row.coordinate.lon, row.coordinate.lat, row.metric.total.value]}] : []);
      const missing = rows.flatMap(row => row.coordinate.lat !== undefined && row.coordinate.lon !== undefined && row.metric?.total.state !== 'observed' ? [{name: row.facility.name, value: [row.coordinate.lon, row.coordinate.lat]}] : []);
      const values = observed.map(point => point.value[2]), min = Math.min(...values), max = Math.max(...values);
      const option = homePortfolioMapOption(panel.direction || this.widget().settings.measure, panel.unit, observed, missing);
      return {...panel, rows, option, mapped: observed.length + missing.length, observed: observed.length, constant: values.length && min === max ? `${min} ${panel.unit}` : undefined};
    });
  });
  constructor() {effect(cleanup => {
    const eligible = this.demand(); this.assetAttempt();
    if (!eligible) return;
    let canceled = false; cleanup(() => {canceled = true;});
    this.assetState.set('loading');
    void this.assets.load().then(coordinates => {if (!canceled) {this.coordinates.set(coordinates); this.assetState.set('ready');}})
      .catch(error => {if (!canceled) {this.assetState.set('error'); this.assetError.set(error instanceof Error ? error.message : 'Map assets are unavailable.');}});
  });}
  retryAssets(): void {this.assetAttempt.update(value => value + 1);}
}
