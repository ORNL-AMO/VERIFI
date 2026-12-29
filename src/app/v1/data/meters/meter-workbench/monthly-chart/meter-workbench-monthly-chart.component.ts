import { Component, ElementRef, afterRenderEffect, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { of } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { FacilityMetersWorkspaceService } from '../../facility-meters-workspace.service';
import {
  MeterResultsChartMetric,
  buildMeterDataColumns,
  meterCalendarizationMethodLabel,
  meterDataChartMetrics,
  meterHasLifetimeCost,
  meterMonthlyChartRows,
  preferredMeterCostMetricId,
  preferredMeterUtilityMetricId
} from '../../models';

@Component({
  selector: 'app-meter-workbench-monthly-chart',
  templateUrl: './meter-workbench-monthly-chart.component.html',
  styleUrls: ['./meter-workbench-monthly-chart.component.css'],
  standalone: false
})
export class MeterWorkbenchMonthlyChartComponent {
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly fragment = toSignal(inject(ActivatedRoute, { optional: true })?.fragment ?? of(null));
  private readonly navigation = inject(WorkspaceNavigationService);

  readonly workspace = inject(FacilityMetersWorkspaceService);
  readonly account = this.workspace.account;
  readonly meter = this.workspace.selectedMeter;
  readonly facility = this.workspace.facility;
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
  readonly monthlyRows = computed(() => this.selectedCalendarizedMeter()?.monthlyData ?? []);
  readonly columns = computed(() => buildMeterDataColumns(
    this.selectedCalendarizedMeter(),
    this.account(),
    this.isRECs(),
    this.consumptionLabel(),
    'monthly'
  ));
  readonly chartRows = computed(() => meterMonthlyChartRows(this.monthlyRows()));
  readonly metrics = computed(() => meterDataChartMetrics(this.columns()));
  readonly defaultLeftMetricId = computed(() => preferredMeterUtilityMetricId(this.columns()));
  readonly defaultRightMetricId = computed(() => preferredMeterCostMetricId(this.columns()));
  readonly utilityMetric = computed(() => metricById(this.metrics(), this.defaultLeftMetricId()));
  readonly costMetric = computed(() => meterHasLifetimeCost(this.monthlyRows())
    ? metricById(this.metrics(), this.defaultRightMetricId())
    : undefined);
  readonly fiscalYearStartMonth = computed(() => {
    const currentFacility = this.facility();
    return currentFacility?.fiscalYear === 'nonCalendarYear'
      ? currentFacility.fiscalYearMonth ?? 0
      : 0;
  });
  readonly usesFiscalYearLabels = computed(() => this.facility()?.fiscalYear === 'nonCalendarYear');
  readonly showFiscalYearComparison = computed(() => {
    const state = this.workspace.calendarizationState();
    return state !== 'loading'
      && state !== 'error'
      && this.monthlyRows().length > 0
      && !!this.utilityMetric();
  });

  constructor() {
    let anchor = '';
    afterRenderEffect(() => {
      const fragment = this.fragment(), key = JSON.stringify([this.account()?.guid, this.meter()?.guid, fragment]);
      if (!fragment || !['meter-monthly-chart', 'meter-fiscal-comparison-heading'].includes(fragment) || key === anchor || this.workspace.calendarizationState() !== 'ready') return;
      const target = this.host.querySelector<HTMLElement>(`[id="${fragment}"]`);
      if (target) { anchor = key; target.scrollIntoView?.({ block: 'start' }); target.focus({ preventScroll: true }); }
    });
  }

  openSettings(): void {
    const facility = this.facility();
    const meter = this.meter();
    if (facility && meter) {
      void this.router.navigate(this.navigation.facilityMeterRoute(facility.guid, meter.guid, 'settings'), { fragment: 'meter-reading-settings' });
    }
  }
}

function metricById(
  metrics: readonly MeterResultsChartMetric[],
  metricId: string | undefined
): MeterResultsChartMetric | undefined {
  return metricId ? metrics.find(metric => metric.id === metricId) : undefined;
}
