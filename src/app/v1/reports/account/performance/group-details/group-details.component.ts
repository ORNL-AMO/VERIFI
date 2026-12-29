import { Component, computed, input } from '@angular/core';
import { PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { performanceMetricTables } from '../performance-metric-tables';

@Component({ selector: 'app-group-details', standalone: false,
  templateUrl: './group-details.component.html', styleUrls: ['./group-details.component.css'] })
export class GroupDetailsComponent {
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly tables = computed(() => performanceMetricTables(this.columns(), this.rows(), this.totals(), true));
}
