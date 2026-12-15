import { Component, computed, input, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ALL_TABLE_ROWS_PAGE_SIZE, DEFAULT_TIME_PERIOD_PAGE_SIZE, EXTENDED_TIME_PERIOD_PAGE_SIZE_OPTIONS } from '@shared/table-pagination';
import { SavingsTable, savingsTableMarkers } from '../savings-document';

@Component({ selector: 'app-savings-results-table', standalone: false, templateUrl: './savings-results-table.component.html',
  styleUrls: ['./savings-results-table.component.css'] })
export class SavingsResultsTableComponent {
  readonly table = input.required<SavingsTable>();
  readonly unit = input.required<string>();
  readonly category = input.required<'energy' | 'water'>();
  readonly scope = input.required<string>();
  readonly sizes = EXTENDED_TIME_PERIOD_PAGE_SIZE_OPTIONS;
  readonly all = ALL_TABLE_ROWS_PAGE_SIZE;
  readonly pageSizeControl = new FormControl(DEFAULT_TIME_PERIOD_PAGE_SIZE, { nonNullable: true });
  readonly pageSize = toSignal(this.pageSizeControl.valueChanges, { initialValue: DEFAULT_TIME_PERIOD_PAGE_SIZE });
  readonly page = signal(1);
  private readonly sort = signal<{ id: string; direction: 'ascending' | 'descending' }>({ id: 'period', direction: 'ascending' });
  readonly ordering = computed(() => {
    const sort = this.sort();
    return sort.id === 'period' || this.table().view.headers.some(header => header.id === sort.id)
      ? sort : { id: 'period', direction: 'ascending' as const };
  });
  readonly activePage = computed(() => Math.min(this.page(), Math.max(1, Math.ceil(this.table().view.rows.length / this.pageSize()))));
  readonly markers = computed(() => savingsTableMarkers(this.table()));
  readonly missing = computed(() => this.table().view.rows.some(row => row.missing || row.cells.some(cell => cell.missing)));
  readonly shown = computed(() => {
    const table = this.table();
    const allRows = table.view.rows, finalRow = allRows.at(-1);
    const latest = table.period === 'annual' && finalRow?.latestMonth ? finalRow : undefined;
    const sortable = latest ? allRows.slice(0, -1) : allRows;
    const { id, direction } = this.ordering(), sign = direction === 'ascending' ? 1 : -1;
    const column = table.view.headers.findIndex(header => header.id === id);
    const ordered = column < 0 ? (sign === 1 ? sortable : [...sortable].reverse()) : [...sortable].sort((a, b) => {
      const first = a.cells[column].value, second = b.cells[column].value;
      if (first === null) return second === null ? 0 : 1;
      return second === null ? -1 : (first - second) * sign;
    });
    if (table.period === 'annual') return { ...table.view, rows: latest ? [...ordered, latest] : ordered };
    const start = (this.activePage() - 1) * this.pageSize();
    const rows = ordered.slice(start, start + this.pageSize());
    return { ...table.view, rows: id === 'period' && sign === 1 ? rows : rows.map(row => ({ ...row, fiscalYearEnd: false })) };
  });

  constructor() {
    this.pageSizeControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.page.set(1));
  }

  sortBy(id: string): void {
    const current = this.ordering();
    this.sort.set({ id, direction: current.id === id && current.direction === 'ascending' ? 'descending' : 'ascending' });
    this.page.set(1);
  }
}
