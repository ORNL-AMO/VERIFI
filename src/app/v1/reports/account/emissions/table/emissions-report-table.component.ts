import { Component, computed, input, signal } from '@angular/core';
import { EmissionsTable } from '../emissions-report.view';

@Component({ selector: 'app-emissions-report-table', standalone: false,
  templateUrl: './emissions-report-table.component.html', styleUrl: './emissions-report-table.component.css' })
export class EmissionsReportTableComponent {
  readonly table = input.required<EmissionsTable>();
  readonly accessibleOnly = input(false);
  readonly sort = signal<{ column: number; direction: 'ascending' | 'descending' } | undefined>(undefined);
  readonly columns = computed(() => {
    const table = this.table(), sort = this.sort(), groupStarts = new Set<number>();
    let offset = 1;
    for (const group of table.columnGroups ?? []) {
      groupStarts.add(offset);
      offset += group.span;
    }
    return table.columns.map((label, index) => ({ label: table.columnHeadings?.[index] ?? label,
      accessibleLabel: label, index, groupStart: groupStarts.has(index),
      sort: sort?.column === index ? sort.direction : 'none' }));
  });
  readonly headerColumns = computed(() => this.table().columnGroups?.length ? this.columns().slice(1) : this.columns());
  readonly rows = computed(() => {
    const sort = this.sort(), rows = this.table().rows;
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const left = a[sort.column]?.value, right = b[sort.column]?.value;
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? (Number.isFinite(left) ? left : -Infinity) - (Number.isFinite(right) ? right : -Infinity)
        : String(left ?? '').localeCompare(String(right ?? ''));
      return sort.direction === 'ascending' ? comparison : -comparison;
    });
  });
  sortBy(column: number): void {
    this.sort.update(current => ({ column, direction: current?.column === column && current.direction === 'ascending' ? 'descending' : 'ascending' }));
  }
}
