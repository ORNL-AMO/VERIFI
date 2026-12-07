import { Component, computed, input } from '@angular/core';
import { PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { utilityHistoryView } from './utility-history.view';

@Component({ selector: 'app-utility-history', standalone: false,
  templateUrl: './utility-history.component.html', styleUrls: ['./utility-history.component.css'] })
export class UtilityHistoryComponent {
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly groupByYear = input(false);
  readonly history = computed(() => utilityHistoryView(this.columns(),
    [...this.rows()].sort((first, second) => first.name.localeCompare(second.name)), this.totals(), this.groupByYear()));
}
