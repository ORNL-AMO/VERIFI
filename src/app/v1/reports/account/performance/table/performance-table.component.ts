import { Component, computed, input, signal } from '@angular/core';
import { PerformanceColumn, PerformanceTableRow, sortPerformanceRows } from '../performance-report.view';

@Component({ selector: 'app-performance-table', standalone: false, templateUrl: './performance-table.component.html', styleUrls: ['./performance-table.component.css'] })
export class PerformanceTableComponent {
  readonly label = input.required<string>();
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly nameHeader = input('Name');
  readonly showUtility = input(false);
  readonly sort = signal({ field: 'name', descending: false });
  readonly sorted = computed(() => sortPerformanceRows(this.rows(), this.sort().field, this.sort().descending));
  readonly headings = computed(() => {
    const headings: { label: string; count: number }[] = [];
    for (const column of this.columns()) {
      const last = headings[headings.length - 1];
      if (last?.label === column.group) last.count++;
      else headings.push({ label: column.group, count: 1 });
    }
    return headings;
  });
  setSort(field: string): void { this.sort.update(current => ({ field, descending: current.field === field ? !current.descending : false })); }
}
