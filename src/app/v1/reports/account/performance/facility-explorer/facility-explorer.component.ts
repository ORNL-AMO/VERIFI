import { Component, computed, effect, ElementRef, HostListener, inject, input, NgZone, OnDestroy, signal, untracked, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { EChartsChartDirective, V1EChartsPointClickEvent } from '@app/v1/shared/charts/echarts-chart.directive';
import { FACILITY_HEATMAP_LAYOUT, FACILITY_METRIC_LABELS, FacilityExplorerInput, FacilityMetric,
  facilityAnnualChangeHeading, facilityAnnualChangeValue, facilityExplorerData, facilityFocusedTrendOption, facilityHeatmapData, facilityHeatmapHeight, facilityHeatmapMinimumWidth, facilityHeatmapOption, facilityMetricValue, facilityPeriod } from './facility-explorer.view';

@Component({ selector: 'app-facility-performance-explorer', standalone: false,
  templateUrl: './facility-explorer.component.html', styleUrls: ['./facility-explorer.component.css'] })
export class FacilityExplorerComponent implements OnDestroy {
  readonly view = input.required<FacilityExplorerInput>();
  readonly showHeatmap = input(true);
  readonly showFocusedTrend = input(true);
  readonly form = new FormGroup({
    metric: new FormControl<FacilityMetric | null>(null),
    search: new FormControl('', { nonNullable: true }),
    facility: new FormControl<string | null>(null)
  });
  private readonly selections = signal(this.form.getRawValue());
  private readonly zone = inject(NgZone);
  private readonly heatmapViewportWidth = signal(0);
  private scrollElement?: HTMLElement;
  private scrollObserver?: ResizeObserver;
  private readonly labelContext = typeof OffscreenCanvas === 'undefined' ? undefined : new OffscreenCanvas(1, 1).getContext('2d');
  private readonly measureLabel = (label: string): number => this.labelContext?.measureText(label).width ?? label.length * 7;
  readonly metricOptions = computed(() => this.view().metrics.map(id => ({ id, label: FACILITY_METRIC_LABELS[id] })));
  readonly metricLabel = computed(() => FACILITY_METRIC_LABELS[this.metric() ?? 'savings']);
  readonly data = computed(() => facilityExplorerData(this.view()));
  readonly heatmapData = computed(() => facilityHeatmapData(this.data()));
  readonly metric = computed(() => {
    const selected = this.selections().metric, view = this.view();
    return selected && view.metrics.includes(selected) ? selected : view.heatmapMetrics?.[0] ?? view.metrics[0];
  });
  readonly heatmapVisible = computed(() => this.showHeatmap()
    && (this.view().heatmapMetrics ?? this.view().metrics).includes(this.metric() ?? 'savings'));
  readonly facilityOptions = computed(() => this.data().rows.map(row => ({ id: row.id, label: row.label })));
  readonly facilityFilter = computed(() => this.selections().search);
  readonly search = computed(() => this.facilityOptions().find(option => option.id === this.facilityFilter())?.label ?? '');
  readonly filtered = computed(() => this.heatmapData().rows.filter(row => !this.facilityFilter() || row.id === this.facilityFilter()));
  readonly facilityCountLabel = computed(() => `${this.filtered().length} ${this.filtered().length === 1 ? 'facility' : 'facilities'}`);
  readonly selected = computed(() => this.data().rows.find(row => row.id === this.selections().facility) ?? this.data().rows[0]);
  readonly title = computed(() => `${this.metricLabel()} by facility and year (${this.metric() === 'contribution' ? 'pp' : '%'})`);
  readonly years = computed(() => this.data().years.map(year => facilityPeriod(year, this.data().fiscal)));
  readonly heatmapYears = computed(() => this.heatmapData().years.map(year => facilityPeriod(year, this.data().fiscal)));
  readonly annualChangeHeading = computed(() => facilityAnnualChangeHeading(this.data().reportYear, this.data().fiscal));
  readonly reportPeriod = computed(() => facilityPeriod(this.data().reportYear, this.data().fiscal));
  readonly heatmapLayout = computed(() => FACILITY_HEATMAP_LAYOUT);
  readonly heatmapWidth = computed(() => facilityHeatmapMinimumWidth({ ...this.heatmapData(), rows: this.filtered() }, this.metric() ?? 'savings', this.measureLabel));
  readonly heatmapNeedsScroll = computed(() => this.heatmapViewportWidth() > 0 && this.heatmapWidth() > this.heatmapViewportWidth() + 1);
  readonly pinnedChangeWidth = computed(() => (Math.max(this.heatmapWidth(), this.heatmapViewportWidth())
    - this.heatmapLayout().left - this.heatmapLayout().right) / (this.data().years.length + 1) + this.heatmapLayout().right);
  readonly heatmapHeight = computed(() => facilityHeatmapHeight(this.filtered().length));
  readonly heatmapOption = computed(() => facilityHeatmapOption(this.heatmapData(), this.filtered(), this.metric() ?? 'savings', this.selected()?.id, this.facilityCountLabel()));
  readonly trendOption = computed(() => this.selected() ? facilityFocusedTrendOption(this.data(), this.selected()!, this.metric() ?? 'savings') : undefined);
  readonly accessibleRows = computed(() => this.filtered().map(row => ({ id: row.id, label: row.label,
    values: row[this.metric() ?? 'savings'].map(value => facilityMetricValue(value, this.metric() ?? 'savings')),
    annualChange: facilityAnnualChangeValue(row.annualChange[this.metric() ?? 'savings']) })));
  readonly accessibleTotals = computed(() => ({
    values: this.heatmapData().totals[this.metric() ?? 'savings'].map(value => facilityMetricValue(value, this.metric() ?? 'savings')),
    annualChange: facilityAnnualChangeValue(this.data().totals.annualChange[this.metric() ?? 'savings']) }));
  readonly focusedValues = computed(() => this.selected()?.[this.metric() ?? 'savings'].map(value => facilityMetricValue(value, this.metric() ?? 'savings')) ?? []);
  readonly corporateValues = computed(() => this.data().corporateSavings.map(value => facilityMetricValue(value, 'savings')));
  readonly hasFilters = computed(() => !!this.facilityFilter());
  @ViewChild('heatmap', { read: EChartsChartDirective }) private heatmap?: EChartsChartDirective;
  @ViewChild('trend', { read: EChartsChartDirective }) private trend?: EChartsChartDirective;
  @ViewChild('heatmapScroll', { read: ElementRef })
  set heatmapScroll(element: ElementRef<HTMLElement> | undefined) {
    this.scrollObserver?.disconnect();
    this.scrollElement = element?.nativeElement;
    if (!this.scrollElement) { this.heatmapViewportWidth.set(0); return; }
    if (typeof ResizeObserver !== 'undefined') {
      this.scrollObserver = new ResizeObserver(() => this.measureHeatmapViewport());
      this.scrollObserver.observe(this.scrollElement);
    } else {
      queueMicrotask(() => this.measureHeatmapViewport());
    }
  }

  constructor() {
    if (this.labelContext) this.labelContext.font = '600 12px Arial, Helvetica, sans-serif';
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.selections.set(this.form.getRawValue()));
    effect(() => {
      const metric = this.metric() ?? 'savings', facility = this.selected()?.id ?? null;
      untracked(() => {
        if (this.form.controls.metric.value !== metric || this.form.controls.facility.value !== facility) {
          this.form.patchValue({ metric, facility }, { emitEvent: false });
          this.selections.set(this.form.getRawValue());
        }
      });
    });
  }
  @HostListener('window:resize')
  measureHeatmapViewport(): void {
    if (!this.scrollElement) return;
    const width = this.scrollElement.clientWidth;
    if (width !== this.heatmapViewportWidth()) this.zone.run(() => this.heatmapViewportWidth.set(width));
  }
  ngOnDestroy(): void { this.scrollObserver?.disconnect(); this.scrollElement = undefined; }
  selectHeatmapFacility(event: V1EChartsPointClickEvent): void {
    if (event.componentType !== 'series' || !Array.isArray(event.value)) return;
    const [year, index] = event.value;
    if (!Number.isInteger(year) || year < 0 || year > this.data().years.length || !Number.isInteger(index) || index < 0) return;
    const row = this.filtered()[index];
    if (row) this.form.controls.facility.setValue(row.id);
  }
  clearFilters(): void { this.form.controls.search.setValue(''); }
  downloadHeatmap(): void {
    this.heatmap?.downloadPng(`${this.title()} - ${this.data().period} - ${this.facilityCountLabel()}${this.search().trim() ? ' - Search ' + this.search().trim() : ''}`);
  }
  downloadTrend(): void { this.trend?.downloadPng(`${this.selected()?.label} - ${this.metricLabel()} trend - ${this.data().period}`); }
}
