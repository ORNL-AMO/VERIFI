import { Signal, computed, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { IdbFacility } from '@data/models/idbModels/facility';
import { DEFAULT_TIME_PERIOD_PAGE_SIZE, TIME_PERIOD_PAGE_SIZE_OPTIONS } from '@shared/table-pagination';

type MonthSortDirection = 'ascending' | 'descending';

export function showMonthlyFiscalYear(facility: Pick<IdbFacility, 'fiscalYear' | 'fiscalYearMonth' | 'fiscalYearCalendarEnd'> | undefined): boolean {
  return facility?.fiscalYear === 'nonCalendarYear' && (facility.fiscalYearMonth > 0 || facility.fiscalYearCalendarEnd === true);
}

export class FacilityAnalysisMonthlyTablePage<Row extends { readonly row: { readonly date: Date; readonly fiscalYear: number } }> {
  readonly pageSizeOptions = [...TIME_PERIOD_PAGE_SIZE_OPTIONS, 'all'] as const;
  readonly pageSizeControl = new FormControl<number | 'all'>(DEFAULT_TIME_PERIOD_PAGE_SIZE, { nonNullable: true });
  readonly pageSize = toSignal(this.pageSizeControl.valueChanges, { initialValue: this.pageSizeControl.value });
  private readonly direction = signal<MonthSortDirection>('ascending');
  readonly sort = computed(() => ({ id: 'period', direction: this.direction() }));
  readonly showPagination = computed(() => this.rows().length > this.effectivePageSize());
  readonly effectivePageSize = computed(() => {
    const size = this.pageSize();
    return size === 'all' ? Math.max(1, this.rows().length) : size;
  });
  private readonly maxPage = computed(() => Math.max(1, Math.ceil(this.rows().length / this.effectivePageSize())));
  readonly currentPage = linkedSignal({
    source: () => ({ max: this.maxPage(), size: this.pageSize(), direction: this.direction() }),
    computation: (source, previous): number => previous?.source.size === source.size
      && previous.source.direction === source.direction ? Math.min(previous.value, source.max) : 1
  });
  private readonly orderedRows = computed(() => {
    const order = this.direction() === 'ascending' ? 1 : -1;
    const ordered = [...this.rows()].sort((first, second) => order * (new Date(first.row.date).getTime() - new Date(second.row.date).getTime()));
    // The divider is drawn after the row, so identify year changes in display order before paging.
    return ordered.map((view, index) => ({
      ...view,
      isFiscalYearEnd: index + 1 < ordered.length && ordered[index + 1].row.fiscalYear !== view.row.fiscalYear
    }));
  });
  readonly displayedRows = computed(() => {
    const size = this.effectivePageSize();
    const start = (this.currentPage() - 1) * size;
    return this.orderedRows().slice(start, start + size);
  });

  constructor(private readonly rows: Signal<readonly Row[]>) {}

  toggleSort(): void {
    this.direction.update(direction => direction === 'ascending' ? 'descending' : 'ascending');
  }
}
