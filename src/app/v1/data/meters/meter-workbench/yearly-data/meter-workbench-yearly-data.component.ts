import { FormControl } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { of } from 'rxjs';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { MeterResultsChartRow } from '@app/v1/shared/charts/metric-results-chart.models';
import { yearlyMeterData } from './yearly-meter-data';
import { Component, ElementRef, ViewChild, afterRenderEffect, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { FacilityMetersWorkspaceService } from '../../facility-meters-workspace.service';
import {
  MeterDataColumn,
  MeterYearlyDataColumnId,
  buildMeterDataColumns,
  buildMeterYearlyDataRows,
  meterCalendarizationMethodLabel,
  meterDataChartMetrics,
  meterHasLifetimeCost,
  meterWorkbenchTab,
  preferredMeterCostMetricId,
  preferredMeterUtilityMetricId
} from '../../models';

type YearlyDataSortDirection = 'asc' | 'desc';

@Component({
  selector: 'app-meter-workbench-yearly-data',
  templateUrl: './meter-workbench-yearly-data.component.html',
  styleUrls: ['./meter-workbench-yearly-data.component.css'],
  standalone: false
})
export class MeterWorkbenchYearlyDataComponent {
  private readonly store = inject(AccountWorkspaceStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly fragment = toSignal(this.route?.fragment ?? of(null));
  private readonly params = toSignal(this.route?.queryParamMap ?? of(null));
  readonly yearToDate = new FormControl(false, { nonNullable: true });
  readonly ytd = toSignal(this.yearToDate.valueChanges, { initialValue: false });
  private readonly copyTableService = inject(CopyTableService);
  private readonly router = inject(Router);
  private readonly navigation = inject(WorkspaceNavigationService);

  readonly tab = meterWorkbenchTab('yearly');
  readonly workspace = inject(FacilityMetersWorkspaceService);
  readonly account = this.workspace.account;
  readonly meter = this.workspace.selectedMeter;
  readonly facility = this.workspace.facility;
  readonly copyingTable = signal(false);
  readonly sortColumn = signal<MeterYearlyDataColumnId>('year');
  readonly sortDirection = signal<YearlyDataSortDirection>('desc');
  readonly selectedCalendarizedMeter = computed(() => {
    const selectedMeter = this.meter();
    return selectedMeter
      ? this.workspace.calendarizedMeters().find(calendarizedMeter => calendarizedMeter.meter.guid === selectedMeter.guid)
      : undefined;
  });
  readonly isRECs = computed(() => {
    const selectedMeter = this.meter();
    return selectedMeter?.source === 'Electricity' && (selectedMeter.agreementType === 4 || selectedMeter.agreementType === 6);
  });
  readonly consumptionLabel = computed(() => this.meter()?.scope === 2 ? 'Distance' : 'Consumption');
  readonly calendarizationMethodLabel = computed(() => meterCalendarizationMethodLabel(this.meter()?.meterReadingDataApplication));
  readonly rows = computed(() => buildMeterYearlyDataRows(this.selectedCalendarizedMeter()?.monthlyData ?? []));
  readonly hasLifetimeCost = computed(() => meterHasLifetimeCost(this.rows()));
  readonly columns = computed(() => (buildMeterDataColumns(
    this.selectedCalendarizedMeter(),
    this.account(),
    this.isRECs(),
    this.consumptionLabel(),
    'yearly'
  ) as Array<MeterDataColumn<MeterYearlyDataColumnId>>)
    .filter(column => column.id !== 'energyCost' || this.hasLifetimeCost()));
  readonly yearlyData = computed(() => yearlyMeterData(this.store.snapshot(), this.selectedCalendarizedMeter(), this.facility(), this.metrics(), this.ytd()));
  readonly chartRows = computed(() => this.yearlyData().rows);
  readonly sortedRows = computed(() => [...this.chartRows()].sort((first, second) => {
    const column = this.sortColumn();
    const result = column === 'year' ? Number(first.periodKey) - Number(second.periodKey) : Number(first.values[column] ?? 0) - Number(second.values[column] ?? 0);
    return this.sortDirection() === 'asc' ? result : -result;
  }));
  readonly contextLabel = computed(() => this.ytd() ? this.yearlyData().context?.label ?? 'No eligible saved month is available for Year to Date.' : 'Full year');
  readonly metrics = computed(() => meterDataChartMetrics(this.columns()));
  readonly defaultLeftMetricId = computed(() => preferredMeterUtilityMetricId(this.columns()));
  readonly defaultRightMetricId = computed(() => preferredMeterCostMetricId(this.columns()));

  constructor() {
    effect(() => { this.yearToDate.setValue(this.params()?.get('yearlyMode') === 'year-to-date'); });
    let anchor = '';
    afterRenderEffect(() => {
      const key = JSON.stringify([this.account()?.guid, this.meter()?.guid, this.fragment()]);
      if (this.fragment() === 'meter-yearly-chart' && key !== anchor && this.workspace.calendarizationState() === 'ready') {
        const target = this.host.querySelector<HTMLElement>('#meter-yearly-chart');
        if (target) { anchor = key; target.scrollIntoView?.({ block: 'start' }); target.focus({ preventScroll: true }); }
      }
    });
  }

  @ViewChild('yearlyDataTable', { static: false }) yearlyDataTable?: ElementRef<HTMLTableElement>;

  requestSort(column: MeterYearlyDataColumnId): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update(direction => direction === 'desc' ? 'asc' : 'desc');
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('desc');
    }
  }

  openSettings(): void {
    const facility = this.facility();
    const meter = this.meter();
    if (facility && meter) {
      void this.router.navigate(this.navigation.facilityMeterRoute(facility.guid, meter.guid, 'settings'), { fragment: 'meter-reading-settings' });
    }
  }

  copyTable(): void {
    if (!this.yearlyDataTable) {
      return;
    }
    this.copyingTable.set(true);
    setTimeout(() => {
      this.copyTableService.copyTable(this.yearlyDataTable);
      this.copyingTable.set(false);
    }, 200);
  }

  columnValue(row: MeterResultsChartRow, column: MeterDataColumn<MeterYearlyDataColumnId>): string {
    if (column.id === 'year') return row.periodLabel;
    const value = row.values[column.id];
    return value === null || value === undefined ? '—' : new Intl.NumberFormat('en-US', { maximumFractionDigits: column.currency ? 2 : 1, style: column.currency ? 'currency' : 'decimal', ...(column.currency ? { currency: 'USD' } : {}) }).format(value);
  }
}
