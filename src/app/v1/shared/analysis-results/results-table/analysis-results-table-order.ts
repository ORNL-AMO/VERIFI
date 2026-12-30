import { Signal, computed, linkedSignal } from '@angular/core';
import { AnalysisResultsTableSort } from './analysis-results-table.models';
import { AnalysisWorkbenchTableView } from './analysis-results-table.view';

const periodAscending: AnalysisResultsTableSort = { id: 'period', direction: 'ascending' };

export class AnalysisResultsTableOrder {
  readonly sort = linkedSignal({
    source: () => this.source().headers,
    computation: (headers, previous): AnalysisResultsTableSort => {
      const current = previous?.value ?? periodAscending;
      return current.id === 'period' || headers.some(header => header.id === current.id) ? current : periodAscending;
    }
  });
  readonly view = computed(() => orderAnalysisResultsTable(this.source(), this.sort()));

  constructor(private readonly source: Signal<AnalysisWorkbenchTableView>) {}

  sortBy(id: string): void {
    const current = this.sort();
    const direction = current.id === id && current.direction === 'ascending' ? 'descending' : 'ascending';
    this.sort.set({ id, direction });
  }
}

function orderAnalysisResultsTable(view: AnalysisWorkbenchTableView, sort: AnalysisResultsTableSort): AnalysisWorkbenchTableView {
  const column = view.headers.findIndex(header => header.id === sort.id);
  const direction = sort.direction === 'ascending' ? 1 : -1;
  const ordered = [...view.rows].sort((first, second) => {
    const periodOrder = first.periodValue - second.periodValue;
    if (column === -1) return periodOrder * direction;
    const left = first.cells[column].value;
    const right = second.cells[column].value;
    if (left === null) return right === null ? periodOrder : 1;
    if (right === null) return -1;
    return (left - right) * direction || periodOrder;
  });
  // Period dividers belong between displayed fiscal years, before the rows are paged.
  if (sort.id !== 'period' && sort.id !== 'fiscalYear') return { ...view, rows: ordered };
  return { ...view, rows: ordered.map((row, index) => ({
    ...row,
    fiscalYearEnd: row.fiscalYear !== undefined && index + 1 < ordered.length && row.fiscalYear !== ordered[index + 1].fiscalYear
  })) };
}
