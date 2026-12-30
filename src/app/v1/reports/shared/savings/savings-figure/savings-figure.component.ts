import { Component, computed, input } from '@angular/core';
import { SavingsChart, savingsChartOption } from '../savings-charts';

@Component({ selector: 'app-savings-figure', standalone: false, templateUrl: './savings-figure.component.html', styleUrls: ['./savings-figure.component.css'] })
export class SavingsFigureComponent {
  readonly chart = input.required<SavingsChart>();
  readonly figureId = input.required<string>();
  readonly showHeading = input(true);
  readonly option = computed(() => savingsChartOption(this.chart()));
  readonly digits = computed(() => this.chart().unit === '$' ? '1.2-2' : '1.4-4');
  readonly dataSeries = computed(() => [...this.chart().series, ...(this.chart().bands ?? [])]);
}
