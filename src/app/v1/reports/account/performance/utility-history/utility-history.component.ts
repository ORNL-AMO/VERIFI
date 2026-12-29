import { Component, computed, input } from '@angular/core';
import { PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { performanceMetricTables } from '../performance-metric-tables';

@Component({ selector: 'app-utility-history', standalone: false,
  templateUrl: './utility-history.component.html', styleUrls: ['./utility-history.component.css'] })
export class UtilityHistoryComponent {
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly tables = computed(() => performanceMetricTables(this.columns(), this.rows(), this.totals()));
}
