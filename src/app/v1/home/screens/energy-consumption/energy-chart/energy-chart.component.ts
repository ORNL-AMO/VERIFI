import { formatDate } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import type { EnergyPoint } from '@domain/home/home-energy-consumption';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { heatmapOption, type HeatmapCell } from '@app/v1/visualizations/exploration/exploration-options';
import { HomePrintState } from '../../../display/home-print-state.service';

@Component({
  selector: 'app-energy-chart',
  standalone: false,
  templateUrl: './energy-chart.component.html',
  styleUrl: './energy-chart.component.css'
})
export class EnergyChartComponent {
  readonly kind = input.required<'monthly' | 'annual' | 'source'>();
  readonly points = input.required<readonly EnergyPoint[]>();
  readonly groups = input.required<readonly { id: string; label: string }[]>();
  readonly unit = input.required<string>();
  readonly facilityHeatmap = input(false);
  readonly printing = inject(HomePrintState);
  readonly dataOpen = signal(false);
  updateDataOpen(open: boolean): void {
    if (!this.printing.active()) this.dataOpen.set(open);
  }
  readonly rows = computed(() => this.points().map(point => {
    const label = this.kind() === 'annual' ? 'FY ' + point.key : formatDate(point.range.start, 'MMM yy', 'en-US', 'UTC');
    const hasData = point.values.some(value => value.value !== undefined);
    const partial = hasData && point.values.some(value => value.partial || value.observed < value.expected);
    return { ...point, label, partial };
  }));
  readonly hasValues = computed(() => this.points().some(point => point.values.some(value => value.value !== undefined)));
  readonly partialRows = computed(() => this.rows().some(row => row.partial));
  readonly chartHeight = computed(() => {
    if (this.facilityHeatmap()) return Math.max(240, 135 + Math.min(12, this.groups().length) * 30);
    return this.kind() === 'source' ? Math.max(190, 42 + this.groups().length * 28) : 275;
  });
  readonly option = computed<V1EChartsOption>(() => {
    const kind = this.kind(), rows = this.rows(), groups = this.groups(), unit = this.unit();
    if (this.facilityHeatmap()) return this.annualFacilityOption(rows, groups, unit);
    const categories = kind === 'source'
      ? groups.map((group, index) => group.label + (rows[0]?.values[index].partial ? ' *' : ''))
      : rows.map(row => row.label + (row.partial ? ' *' : ''));
    const valueAxis = { type: 'value' as const, name: unit, nameGap: 12 };
    const categoryAxis = { type: 'category' as const, data: categories, axisLabel: {
      width: kind === 'source' ? 105 : 56, overflow: 'truncate' as const, showMinLabel: true, showMaxLabel: true
    } };
    const bar = (value: EnergyPoint['values'][number] | undefined) => ({
      value: value?.value ?? null,
      ...(value?.partial ? { itemStyle: { decal: { symbol: 'rect', rotation: Math.PI / 4, dashArrayX: [1, 0], dashArrayY: [3, 3] } } } : {})
    });
    const zoom = kind !== 'source' && categories.length > 24;
    return {
      animation: false,
      tooltip: { trigger: 'axis', confine: true },
      legend: kind === 'source' ? undefined : { type: 'scroll', top: 0 },
      grid: { left: kind === 'source' ? 118 : 57, right: 36, top: kind === 'source' ? 20 : 52, bottom: zoom ? 60 : 40 },
      xAxis: kind === 'source' ? valueAxis : categoryAxis,
      yAxis: kind === 'source' ? { ...categoryAxis, inverse: true } : valueAxis,
      ...(zoom ? { dataZoom: [{ type: 'slider' as const, startValue: categories.length - 24, endValue: categories.length - 1, bottom: 7, height: 17 }] } : {}),
      series: kind === 'source' ? [{ type: 'bar', colorBy: 'data', barMaxWidth: 20, data: groups.map((_, index) => bar(rows[0]?.values[index])) }]
        : groups.map((group, index) => ({ id: group.id, name: group.label, type: 'bar', stack: 'energy', stackStrategy: 'samesign',
          barMaxWidth: 38, data: rows.map(row => bar(row.partial && row.values[index].value !== undefined
            ? { ...row.values[index], partial: true } : row.values[index])) }))
    };
  });

  private annualFacilityOption(rows: ReturnType<typeof this.rows>, groups: ReturnType<typeof this.groups>, unit: string): V1EChartsOption {
    const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
    const cells = rows.flatMap((period, column) => {
      const start = formatDate(period.range.start, 'MMM yyyy', 'en-US', 'UTC');
      const end = formatDate(period.range.end, 'MMM yyyy', 'en-US', 'UTC');
      return period.values.map<HeatmapCell>((amount, row) => {
        const value = amount.value ?? null;
        const usage = value === null ? amount.expected ? 'Missing readings' : 'No readings expected' : `${number.format(value)} ${unit}`;
        return {
          column, row, value,
          marker: value === null ? '—' : amount.partial ? '*' : '',
          text: `${groups[row].label} · ${period.label} (${start} – ${end})\n${usage}${amount.partial ? ' · Partial coverage' : ''}\n${amount.observed} / ${amount.expected} meter-months`
        };
      });
    });
    const option = heatmapOption({
      id: 'annual-facility', title: 'Annual use by facility', columns: rows.map(row => row.label),
      rows: groups.map(group => group.label), cells, unit, legend: true, diverging: cells.some(cell => cell.value !== null && cell.value < 0)
    });
    return {
      ...option,
      yAxis: { ...option.yAxis, inverse: true },
      dataZoom: [
        ...(rows.length > 12 ? [{ type: 'slider' as const, xAxisIndex: 0, startValue: rows.length - 12, endValue: rows.length - 1, bottom: 50, height: 14 }] : []),
        ...(groups.length > 12 ? [{ type: 'slider' as const, yAxisIndex: 0, startValue: 0, endValue: 11, right: 5, width: 12 }] : [])
      ]
    };
  }
}
