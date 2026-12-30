import { Signal, computed, linkedSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { DEFAULT_TIME_PERIOD_PAGE_SIZE, TIME_PERIOD_PAGE_SIZE_OPTIONS } from '@shared/table-pagination';
import { AnalysisResultsTableOrder } from './analysis-results-table-order';
import { AnalysisWorkbenchTableView } from './analysis-results-table.view';

export function showMonthlyFiscalYear(settings: Pick<IdbAccount | IdbFacility, 'fiscalYear' | 'fiscalYearMonth' | 'fiscalYearCalendarEnd'> | undefined): boolean {
  return settings?.fiscalYear === 'nonCalendarYear' && (settings.fiscalYearMonth > 0 || settings.fiscalYearCalendarEnd === true);
}

export class AnalysisResultsMonthlyTablePage {
  readonly pageSizeOptions = [...TIME_PERIOD_PAGE_SIZE_OPTIONS, 'all'] as const;
  readonly pageSizeControl = new FormControl<number | 'all'>(DEFAULT_TIME_PERIOD_PAGE_SIZE, { nonNullable: true });
  readonly pageSize = toSignal(this.pageSizeControl.valueChanges, { initialValue: this.pageSizeControl.value });
  readonly ordering: AnalysisResultsTableOrder;
  readonly showPagination = computed(() => this.rowCount() > this.effectivePageSize());
  readonly rowCount = computed(() => this.source().rows.length);
  readonly effectivePageSize = computed(() => {
    const size = this.pageSize();
    return size === 'all' ? Math.max(1, this.rowCount()) : size;
  });
  private readonly maxPage = computed(() => Math.max(1, Math.ceil(this.rowCount() / this.effectivePageSize())));
  readonly currentPage = linkedSignal({
    source: () => ({ max: this.maxPage(), size: this.pageSize(), sort: this.ordering.sort() }),
    computation: (source, previous): number => previous?.source.size === source.size
      && previous.source.sort === source.sort ? Math.min(previous.value, source.max) : 1
  });
  readonly view = computed(() => {
    const sorted = this.ordering.view();
    const size = this.effectivePageSize();
    const start = (this.currentPage() - 1) * size;
    return { ...sorted, rows: sorted.rows.slice(start, start + size) };
  });

  constructor(private readonly source: Signal<AnalysisWorkbenchTableView>) {
    this.ordering = new AnalysisResultsTableOrder(source);
  }
}
