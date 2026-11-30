import { Component, computed, input } from '@angular/core';
import type { HomeDimensionPanel } from '@domain/home/home-dimensions';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { homeUtilityValueLabel } from '../utilities/utilities.component';

@Component({selector: 'app-home-utility-chart', standalone: false, templateUrl: './utility-chart.component.html', styleUrl: './utility-chart.component.css'})
export class HomeUtilityChartComponent {
  readonly panels = input.required<readonly HomeDimensionPanel[]>();
  readonly views = computed(() => this.panels().map(panel => ({...panel, option: {
    animation: false, tooltip: {trigger: 'axis'}, legend: {type: 'scroll', top: 0}, grid: {top: 60, bottom: 75, left: 65, right: 24},
    xAxis: {type: 'category', data: panel.rows.map(row => row.label), axisLabel: {width: 100, overflow: 'truncate', rotate: 20}},
    yAxis: {type: 'value', name: panel.unit},
    series: panel.series.map((series, index) => ({id: series.id, name: series.label, type: 'bar', stack: 'contributions', stackStrategy: 'samesign',
      data: panel.rows.map(row => {const value = row.cells[index].metric.total; return value.state === 'observed' && Number.isFinite(value.value) ? value.value : null;})}))
  } as V1EChartsOption, rows: panel.rows.map(row => ({...row, values: row.cells.map(cell => ({value: homeUtilityValueLabel(cell.metric.total), coverage: `${cell.metric.observed}/${cell.metric.expected} meter-month observations${cell.metric.excluded ? ` · ${cell.metric.excluded} excluded` : ''}`}))}))})));
}
