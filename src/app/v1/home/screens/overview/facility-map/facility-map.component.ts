import { formatCurrency, formatNumber } from '@angular/common';
import { Component, ElementRef, LOCALE_ID, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { FacilityTotalColumn, ObservedUtilityTotal } from '@domain/home/home-facility-totals';
import { homeMapCoordinate, homeMapZipLookup } from '@domain/home/home-maps';
import { facilityRoute } from '@app/v1/routing/workspace-route';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import type { ECharts } from 'echarts/core';
import { HOME_FACILITY_MAP, HomeMapAssets, type HomeFacilityMapData } from '../../../display/home-map-assets.service';

const ZOOM_STEP = 1.4;
const PAN_STEP = 40;
const directions: Readonly<Partial<Record<string, readonly [number, number]>>> = {
  ArrowLeft: [PAN_STEP, 0], ArrowRight: [-PAN_STEP, 0], ArrowUp: [0, PAN_STEP], ArrowDown: [0, -PAN_STEP]
};

@Component({
  selector: 'app-home-facility-map',
  standalone: false,
  templateUrl: './facility-map.component.html',
  styleUrl: './facility-map.component.css'
})
export class HomeFacilityMapComponent {
  readonly facilities = input.required<readonly Readonly<IdbFacility>[]>();
  readonly selectedFacilityGuid = input<string>();
  readonly accountCountry = input<string>();
  readonly metric = input.required<FacilityTotalColumn>();
  readonly periodLabel = input<string>();
  readonly totals = input<ReadonlyMap<string, ObservedUtilityTotal>>();
  readonly peerTotalsFailed = input(false);
  readonly retryPeerTotals = output<void>();

  private readonly assets = inject(HomeMapAssets);
  private readonly locale = inject(LOCALE_ID);
  private readonly attempt = signal(0);
  private readonly canvas = viewChild<ElementRef<HTMLDivElement>>('mapCanvas');
  private chart?: ECharts;
  private readonly viewport = signal<{ key: string; points: ReadonlyMap<string, { x: number; y: number }> } | undefined>(undefined);
  readonly hovered = signal<string | undefined>(undefined);
  readonly focused = signal<string | undefined>(undefined);
  readonly map = signal<(Omit<HomeFacilityMapData, 'coordinates'> & { lookup: ReturnType<typeof homeMapZipLookup> }) | 'error' | undefined>(undefined);

  private readonly geography = computed(() => {
    const map = this.map();
    if (!map || map === 'error') return undefined;
    const locations = this.facilities().flatMap(facility => {
      const { lat, lon } = homeMapCoordinate(facility.country || this.accountCountry(), facility.zip, map.lookup);
      return lat === undefined || lon === undefined ? [] : [{ facility, lat, lon }];
    });
    if (!locations.length) return undefined;
    const byPosition = new Map<string, typeof locations>();
    for (const location of locations) {
      const key = JSON.stringify([location.lon, location.lat]);
      const group = byPosition.get(key);
      if (group) group.push(location);
      else byPosition.set(key, [location]);
    }
    const sharedLocations = [...byPosition.values()].filter(group => group.length > 1).map(group => group.map(({ facility }) => ({
      guid: facility.guid, name: facility.name || 'Unnamed facility', route: facilityRoute(facility.guid)
    })));

    const longitudes = locations.map(point => point.lon);
    const latitudes = locations.map(point => point.lat);
    const west = Math.min(...longitudes), east = Math.max(...longitudes);
    const south = Math.min(...latitudes), north = Math.max(...latitudes);
    const center: [number, number] = [(west + east) / 2, (north + south) / 2];
    const width = Math.max(20, (east - west) * 1.35);
    const height = Math.max(12, (north - south) * 1.35);
    const option: V1EChartsOption = {
      animation: false,
      tooltip: { show: false },
      geo: {
        map: HOME_FACILITY_MAP, roam: true, roamTrigger: 'global', scaleLimit: { min: .2, max: 8 },
        boundingCoords: [[center[0] - width / 2, center[1] + height / 2], [center[0] + width / 2, center[1] - height / 2]],
        left: 0, top: 0, width: '100%', height: '100%', preserveAspect: 'contain',
        aspectScale: Math.max(.1, Math.cos(center[1] * Math.PI / 180)),
        itemStyle: { areaColor: 'var(--v1-surface-muted)', borderColor: 'var(--v1-border)' },
        label: { show: false }, emphasis: { disabled: true, label: { show: false } },
        regions: map.lakeNames.map(name => ({ name, itemStyle: { areaColor: 'var(--facility-map-water)', borderColor: 'var(--v1-chart-annotation)', borderWidth: .45 } }))
      },
      series: [
        { id: 'state-borders', type: 'lines', coordinateSystem: 'geo', polyline: true, silent: true,
          lineStyle: { color: 'var(--v1-muted)', width: .85, opacity: .55 }, data: map.stateBoundaries.map(coords => ({ coords })) },
        { id: 'country-borders', type: 'lines', coordinateSystem: 'geo', polyline: true, silent: true,
          lineStyle: { color: 'var(--v1-muted)', width: 1.05, opacity: .65 }, data: map.countryBoundaries.map(coords => ({ coords })) }
      ]
    };
    const key = JSON.stringify(locations.map(({ facility, lon, lat }) => [facility.guid, lon, lat]));
    return { key, locations, option, sharedLocations };
  });

  readonly view = computed(() => {
    const geography = this.geography();
    if (!geography) return undefined;
    const totals = this.totals();
    const metric = this.metric();
    const selectedGuid = this.selectedFacilityGuid();
    const max = Math.max(0, ...geography.locations.map(({ facility }) => Math.abs(totals?.get(facility.guid)?.value ?? 0)));
    const viewport = this.viewport();
    const markers = geography.locations.flatMap(({ facility }) => {
      const position = viewport?.key === geography.key ? viewport.points.get(facility.guid) : undefined;
      if (!position) return [];
      const total = totals?.get(facility.guid);
      const magnitude = Math.abs(total?.value ?? 0);
      const ratio = max > 0 ? magnitude / max : 0;
      // The area above the minimum readable size is proportional to the total.
      const size = Math.sqrt(20 ** 2 + ratio * (44 ** 2 - 20 ** 2));
      const formatted = total ? (metric.kind === 'cost' ? formatCurrency(total.value, this.locale, '$', 'USD', '1.0-0')
        : `${formatNumber(total.value, this.locale, '1.0-0')} ${metric.unit}`.trim()) : 'No total available';
      const name = facility.name || 'Unnamed facility';
      const label = `${name} · ${formatted}${total?.partial ? ' · Partial' : ''}`;
      const place = [facility.city, facility.state].filter(Boolean).join(', ') || `ZIP ${facility.zip}`;
      return [{ guid: facility.guid, ...position, size, iconSize: Math.round(size * .63), name, place, label, selected: facility.guid === selectedGuid,
        metric: metric.label, formatted, partial: total?.partial, missing: !total, route: facilityRoute(facility.guid) }];
    });
    const active = this.hovered() ?? this.focused();
    return { key: geography.key, option: geography.option, markers, sharedLocations: geography.sharedLocations, tooltip: markers.find(marker => marker.guid === active),
      unmapped: this.facilities().length - geography.locations.length };
  });

  constructor() {
    effect(cleanup => {
      const canvas = this.canvas()?.nativeElement;
      if (!canvas) return;
      const wheel = (event: WheelEvent) => {
        event.stopPropagation();
        if ((!event.ctrlKey && !event.metaKey) || event.deltaY === 0) return;
        event.preventDefault();
        const bounds = canvas.getBoundingClientRect();
        const delta = event.deltaMode === 0 ? event.deltaY : event.deltaY * 20;
        this.zoomBy(Math.exp(-Math.max(-100, Math.min(100, delta)) * .003), event.clientX - bounds.left, event.clientY - bounds.top);
      };
      canvas.addEventListener('wheel', wheel, { capture: true, passive: false });
      cleanup(() => canvas.removeEventListener('wheel', wheel, true));
    });
    effect(cleanup => {
      this.attempt();
      let canceled = false;
      cleanup(() => { canceled = true; });
      this.map.set(undefined);
      void this.assets.loadFacilityMap().then(({ coordinates, ...features }) => {
        if (!canceled) this.map.set({ ...features, lookup: homeMapZipLookup(coordinates) });
      }).catch(() => { if (!canceled) this.map.set('error'); });
    });
  }

  projectMarkers(chart: ECharts): void {
    const geography = this.geography();
    if (!geography) return;
    this.chart = chart;
    const width = chart.getWidth(), height = chart.getHeight();
    const points = new Map<string, { x: number; y: number }>();
    for (const { facility, lon, lat } of geography.locations) {
      const [x, y] = chart.convertToPixel({ geoIndex: 0 }, [lon, lat]) ?? [];
      if (x >= 0 && x <= width && y >= 0 && y <= height) points.set(facility.guid, { x, y });
    }
    this.viewport.set({ key: geography.key, points });
  }

  zoom(inward: boolean): void {
    this.zoomBy(inward ? ZOOM_STEP : 1 / ZOOM_STEP);
  }

  private zoomBy(zoom: number, x?: number, y?: number): void {
    const chart = this.chart;
    if (!chart || chart.isDisposed()) return;
    chart.dispatchAction({ type: 'geoRoam', geoIndex: 0, zoom, originX: x ?? chart.getWidth() / 2, originY: y ?? chart.getHeight() / 2 });
  }

  resetView(): void {
    const chart = this.chart;
    if (!chart || chart.isDisposed()) return;
    chart.setOption({ geo: { center: ['50%', '50%'], zoom: 1 } });
    this.projectMarkers(chart);
  }

  mapKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.hovered.set(undefined);
      this.focused.set(undefined);
      return;
    }
    const canvas = this.canvas()?.nativeElement;
    if (!canvas || canvas.ownerDocument.activeElement !== canvas || event.ctrlKey || event.metaKey || event.altKey) return;
    const pan = directions[event.key];
    if (pan) {
      event.preventDefault();
      if (this.chart && !this.chart.isDisposed()) this.chart.dispatchAction({ type: 'geoRoam', geoIndex: 0, dx: pan[0], dy: pan[1] });
    } else if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault();
      this.zoom(event.key !== '-');
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.resetView();
    }
  }

  retry(): void { this.attempt.update(attempt => attempt + 1); }
}
