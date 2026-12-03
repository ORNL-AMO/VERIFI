import { Component, computed, input, signal, viewChild, type ElementRef } from '@angular/core';
import type { TreemapSeriesOption } from 'echarts/charts';
import type { FacilityTotalColumn, HomeMeterGroupTotal } from '@domain/home/home-facility-totals';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import type { V1EChartsPointClickEvent } from '@app/v1/shared/charts/echarts-chart.directive';
import { buildInventoryChartStyles } from '@app/v1/shared/charts/inventory-chart-styles';
import { compositionPercent } from '@app/v1/visualizations/composition/composition.models';

type Tile = NonNullable<TreemapSeriesOption['data']>[number] & { facilityGuid: string; description: string };
const amount = (group: HomeMeterGroupTotal) => group.observation.state === 'observed' ? group.observation.value : 0;
const FACILITY_HUES = [26, 150, 216, 282, 350, 187, 54, 315, 98, 238, 10, 168];

@Component({
  selector: 'app-home-utility-treemap',
  standalone: false,
  templateUrl: './utility-treemap.component.html',
  styleUrl: './utility-treemap.component.css'
})
export class HomeUtilityTreemapComponent {
  readonly accountGuid = input.required<string>();
  readonly facilities = input.required<readonly { guid: string; name: string }[]>();
  readonly facilityGuid = input<string>();
  readonly metric = input.required<FacilityTotalColumn>();
  readonly periodLabel = input<string>();
  readonly groups = input<ReadonlyMap<string, readonly HomeMeterGroupTotal[]>>();
  readonly loading = input(false);
  readonly failed = input(false);
  private readonly drilldown = signal<{ account: string; facility: string } | undefined>(undefined);
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');

  readonly rows = computed(() => {
    const groups = this.groups();
    return this.facilities().map(facility => {
      const entries = groups?.get(facility.guid) ?? [];
      return { ...facility, name: facility.name || 'Unnamed facility', groups: entries,
        positive: entries.reduce((sum, group) => sum + Math.max(0, amount(group)), 0) };
    });
  });
  readonly focused = computed(() => {
    const drilldown = this.drilldown();
    const guid = this.facilityGuid() ?? (drilldown?.account === this.accountGuid() ? drilldown.facility : undefined);
    return this.rows().find(row => row.guid === guid);
  });
  readonly visibleRows = computed(() => {
    const focused = this.focused();
    return focused ? [focused] : this.rows();
  });
  private readonly facilityStyles = computed(() => buildInventoryChartStyles(this.facilities().map(facility => facility.guid)));

  readonly option = computed<V1EChartsOption | undefined>(() => {
    const rows = this.visibleRows(), focused = this.focused();
    const total = rows.reduce((sum, row) => sum + row.positive, 0);
    if (!Number.isFinite(total) || total <= 0) return undefined;
    const metric = this.metric();
    const displayValue = (value: number) => metric.kind === 'cost'
      ? value.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
      : `${value.toLocaleString(undefined, { maximumFractionDigits: 0 })} ${metric.unit}`;
    const tile = (id: string, name: string, value: number, facilityGuid: string, color: string, note = ''): Tile => {
      const percent = value / total * 100;
      const hoverShare = percent < 1 ? '<1%' : `${percent.toLocaleString(undefined, { maximumFractionDigits: 0 })}%`;
      return {
        id, name, value, facilityGuid, itemStyle: { color }, cursor: focused ? 'default' : 'pointer',
        label: { formatter: `${name}\n${compositionPercent(percent)}` },
        description: `${name}\n${displayValue(value)}\n${hoverShare} of displayed total${note}`
      };
    };
    const byFacility = new Map(rows.map(row => [row.guid, row]));
    const data = [...this.facilityStyles()].flatMap<Tile>(([guid, style]) => {
      const row = byFacility.get(guid);
      if (!row || row.positive <= 0) return [];
      const hue = FACILITY_HUES[style.slot] ?? (style.slot * 137.508) % 360;
      const color = (lightness = 80) => `hsl(${hue}, 65%, ${lightness}%)`;
      const groupLightness = [80, 74, 86];
      return focused
        ? row.groups.filter(group => amount(group) > 0).map((group, index) => tile(group.id, group.name, amount(group), guid,
          color(groupLightness[index % groupLightness.length]),
          group.observation.state === 'observed' && group.observation.partial ? '\nPartial coverage' : ''))
        : [tile(guid, row.name, row.positive, guid, color())];
    });
    return {
      animation: false,
      tooltip: { renderMode: 'richText', confine: true, formatter: param => {
        const point = (Array.isArray(param) ? param[0] : param).data as Tile | undefined;
        return point?.description ?? '';
      } },
      series: [{ type: 'treemap', nodeClick: false, roam: false, breadcrumb: { show: false }, sort: 'desc',
        left: 0, right: 0, top: 0, bottom: 0, data,
        label: { show: true, color: '#182329', opacity: 1, textBorderWidth: 0, overflow: 'truncate',
          fontSize: focused ? 12 : 14, fontWeight: focused ? 500 : 600, lineHeight: 18, padding: [4, 7] },
        itemStyle: { borderWidth: 0, gapWidth: focused ? 3 : 6, borderColor: 'var(--v1-surface)' } }]
    };
  });

  explore(guid?: string): void {
    if (this.facilityGuid()) return;
    this.drilldown.set(guid ? { account: this.accountGuid(), facility: guid } : undefined);
    this.heading()?.nativeElement.focus();
  }

  clicked(event: V1EChartsPointClickEvent): void {
    if (this.focused() || !event.data || typeof event.data !== 'object' || !('facilityGuid' in event.data)) return;
    if (typeof event.data.facilityGuid === 'string') this.explore(event.data.facilityGuid);
  }
}
