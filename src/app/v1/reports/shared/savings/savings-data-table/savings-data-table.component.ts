import { Component, computed, input, signal } from '@angular/core';
import { SavingsDataTable } from '../savings-document';

@Component({ selector: 'app-savings-data-table', standalone: false,
  templateUrl: './savings-data-table.component.html', styleUrls: ['./savings-data-table.component.css'] })
export class SavingsDataTableComponent {
  readonly table = input.required<SavingsDataTable>();
  readonly showHeading = input(true);
  readonly sort = signal({ column: 0, ascending: true });
  readonly rows = computed(() => {
    const table = this.table(), { column, ascending } = this.sort();
    const rows = table.rows.map((cells, index) => ({ cells, styles: table.cellStyles?.[index] ?? [],
      group: table.rowGroupKeys?.[index],
      values: table.sortValues?.[index] ?? cells, total: !!table.totalsRow && index === table.rows.length - 1 }));
    const ordered = rows.sort((a, b) => {
      if (a.total || b.total) return Number(a.total) - Number(b.total);
      const left = a.values[column], right = b.values[column];
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      const order = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
      return ascending ? order : -order;
    });
    return ordered.map((row, index) => ({ ...row,
      startsGroup: index > 0 && row.group !== undefined && row.group !== ordered[index - 1].group }));
  });

  sortBy(column: number): void {
    this.sort.update(current => ({ column, ascending: current.column === column ? !current.ascending : true }));
  }
}
