import { Component, computed, input, signal } from '@angular/core';
import { FormControl } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { PerformanceColumn, PerformanceMetric, PerformanceTableRow } from '../performance-report.view';
import { facilityDetailsView, FacilityDetailsSort } from './facility-details.view';

@Component({ selector: 'app-facility-details', standalone: false,
  templateUrl: './facility-details.component.html', styleUrls: ['./facility-details.component.css'] })
export class FacilityDetailsComponent {
  readonly columns = input.required<readonly PerformanceColumn[]>();
  readonly rows = input.required<readonly PerformanceTableRow[]>();
  readonly totals = input.required<readonly string[]>();
  readonly reportYear = input.required<number>();
  readonly fiscal = input(false);
  readonly searchControl = new FormControl('', { nonNullable: true });
  private readonly search = toSignal(this.searchControl.valueChanges, { initialValue: '' });
  readonly view = computed(() => facilityDetailsView(this.columns(), this.rows(), this.totals(), this.reportYear(), this.fiscal()));
  readonly sort = signal<FacilityDetailsSort>({ field: 'name', descending: false });
  readonly facilityOptions = computed(() => this.rows().map(row => ({ id: row.id, label: row.name })));
  readonly filtered = computed(() => this.view().sortRows('', this.sort(), this.reportYear()).filter(row => !this.search() || row.id === this.search()));
  readonly history = computed(() => {
    const view = this.view(), rows = this.filtered();
    return view.years.map(year => ({ year, label: view.yearLabel(year), totals: view.totals(year),
      rows: rows.map(row => ({ ...row, cells: view.yearlyCells(row, year) })) }));
  });
  readonly annual = computed(() => this.filtered().map(row => ({ ...row, cells: this.view().annualCells(row) })));
  readonly headers = [{ field: 'name', label: 'Facility' }, { field: 'state', label: 'State' }] as const;

  setSort(field: 'name' | 'state' | PerformanceMetric) {
    this.sort.update(current => ({ field, descending: current.field === field ? !current.descending : false }));
  }
}
