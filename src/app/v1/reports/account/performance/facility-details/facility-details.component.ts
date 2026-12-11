import { Component, computed, input } from '@angular/core';
import { PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { performanceMetricTables } from '../performance-metric-tables';

@Component({ selector: 'app-facility-details', standalone: false,
  templateUrl: './facility-details.component.html', styleUrls: ['./facility-details.component.css'] })
export class FacilityDetailsComponent {
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly tables = computed(() => performanceMetricTables(this.columns(), this.rows(), this.totals(), true));
}
