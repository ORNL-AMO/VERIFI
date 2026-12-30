import { formatDate, formatNumber } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import type { EnergyPoint } from '@domain/home/home-energy-consumption';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { heatmapOption, type HeatmapCell } from '@app/v1/visualizations/exploration/exploration-options';
import { HomePrintState } from '../../../display/home-print-state.service';

const formatEnergyValue = (value: number) => formatNumber(value, 'en-US', '1.0-0');
const heatmapRowHeight = 16;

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
    return { ...point, label };
  }));
  readonly hasValues = computed(() => this.points().some(point => point.values.some(value => value.value !== undefined)));
  readonly includesAnnualAllocation = computed(() => this.points().some(point => point.values.some(value => value.includesAnnualAllocation)));
  readonly closed = computed(() => this.points().some(point => point.values.some(value => value.closed))
    && this.points().every(point => point.values.every(value => value.expected === 0)));
  readonly openYear = computed(() => this.rows().find(row => row.inProgress));
  private readonly heatmapLayout = computed(() => {
    const showYearSlider = this.points().length > 12;
    const top = 8, bottom = showYearSlider ? 78 : 46;
    const yearLabelSpace = 20;
    return { top, bottom, showYearSlider, height: top + bottom + yearLabelSpace + this.groups().length * heatmapRowHeight };
  });
  readonly chartHeight = computed(() => {
    if (this.facilityHeatmap()) return this.heatmapLayout().height;
    return this.kind() === 'source' ? Math.max(190, 42 + this.groups().length * 28) : 275;
  });
  readonly option = computed<V1EChartsOption>(() => {
    const kind = this.kind(), rows = this.rows(), groups = this.groups(), unit = this.unit();
    if (this.facilityHeatmap()) return this.annualFacilityOption(rows, groups, unit);
    const categories = kind === 'source' ? groups.map(group => group.label) : rows.map(row => row.label);
    const valueAxis = { type: 'value' as const, name: unit, nameGap: 12, minInterval: 1, axisLabel: { formatter: formatEnergyValue } };
    const categoryAxis = { type: 'category' as const, data: categories, axisLabel: {
      width: kind === 'source' ? 105 : 56, overflow: 'truncate' as const, showMinLabel: true, showMaxLabel: true
    } };
    const zoom = kind !== 'source' && categories.length > 24;
    return {
      animation: false,
      tooltip: { trigger: 'axis', confine: true, valueFormatter: value => typeof value === 'number' ? formatEnergyValue(value) : '—' },
      legend: kind === 'source' ? undefined : { type: 'scroll', top: 0 },
      grid: { left: kind === 'source' ? 118 : 57, right: 36, top: kind === 'source' ? 20 : 52, bottom: zoom ? 60 : 40 },
      xAxis: kind === 'source' ? valueAxis : categoryAxis,
      yAxis: kind === 'source' ? { ...categoryAxis, inverse: true } : valueAxis,
      ...(zoom ? { dataZoom: [{ type: 'slider' as const, startValue: categories.length - 24, endValue: categories.length - 1, bottom: 7, height: 17 }] } : {}),
      series: kind === 'source' ? [{ type: 'bar', colorBy: 'data', barMaxWidth: 20, data: groups.map((_, index) => ({ value: rows[0]?.values[index]?.value ?? null })) }]
        : groups.map((group, index) => ({ id: group.id, name: group.label, type: 'bar', stack: 'energy', stackStrategy: 'samesign',
          barMaxWidth: 38, data: rows.map(row => ({ value: row.values[index].value ?? null })) }))
    };
  });

  private annualFacilityOption(rows: ReturnType<typeof this.rows>, groups: ReturnType<typeof this.groups>, unit: string): V1EChartsOption {
    const cells = rows.flatMap((period, column) => {
      const start = formatDate(period.range.start, 'MMM yyyy', 'en-US', 'UTC');
      const end = formatDate(period.range.end, 'MMM yyyy', 'en-US', 'UTC');
      return period.values.map<HeatmapCell>((amount, row) => {
        const value = amount.value ?? null;
        const usage = value === null ? amount.closed ? 'No reporting expected' : 'No measured value'
          : `${formatEnergyValue(value)} ${unit}${amount.includesAnnualAllocation ? '\nIncludes annual allocation after closure' : ''}`;
        return {
          column, row, value,
          marker: value === null ? '—' : '',
          text: `${groups[row].label} · ${period.label} (${start} – ${end})\n${usage}`
        };
      });
    });
    const option = heatmapOption({
      id: 'annual-facility', title: 'Annual use by facility', columns: rows.map(row => row.label),
      rows: groups.map(group => group.label), cells, unit, legend: true, diverging: cells.some(cell => cell.value !== null && cell.value < 0),
      formatScaleValue: formatEnergyValue, sequentialColors: ['#d5eeea', '#92d1ca', '#4aaea6', '#20847f', '#125b5a']
    });
    const { top, bottom, showYearSlider } = this.heatmapLayout();
    const yAxis = Array.isArray(option.yAxis) ? option.yAxis[0] : option.yAxis;
    const facilityAxis = yAxis?.type === 'category' ? yAxis : undefined;
    return {
      ...option,
      grid: { ...option.grid, top, bottom },
      yAxis: { ...facilityAxis, type: 'category', inverse: true,
        axisLabel: { ...facilityAxis?.axisLabel, interval: 0, lineHeight: heatmapRowHeight } },
      dataZoom: showYearSlider
        ? [{ type: 'slider', xAxisIndex: 0, startValue: rows.length - 12, endValue: rows.length - 1, bottom: 50, height: 14 }]
        : []
    };
  }
}
