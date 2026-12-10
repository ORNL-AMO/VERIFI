import { Component, computed, effect, ElementRef, inject, input, NgZone, OnDestroy, signal, untracked, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { IdbFacility } from '@data/models/idbModels/facility';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { ContributionDirection, ContributionSort, contributionFilterLabel, filterContributions, filteredWaterfall } from './performance-contributions';
import { OverviewContext, overviewPoints, performanceOverview, performanceOverviewChartOption } from './performance-overview.view';

@Component({ selector: 'app-performance-overview', standalone: false, templateUrl: './performance-overview.component.html', styleUrls: ['./performance-overview.component.css'] })
export class PerformanceOverviewComponent implements OnDestroy {
  readonly result = input.required<PerformanceReportResult>();
  readonly facilities = input<readonly IdbFacility[]>([]);
  readonly context = input.required<OverviewContext>();
  readonly rankedPageSize = input(5);
  readonly form = new FormGroup({
    year: new FormControl<number | null>(null),
    graph: new FormControl<'breakdown' | 'ranked'>('breakdown', { nonNullable: true }),
    search: new FormControl('', { nonNullable: true }),
    direction: new FormControl<ContributionDirection>('all', { nonNullable: true }),
    sort: new FormControl<ContributionSort>('magnitude', { nonNullable: true })
  });
  private readonly selections = signal(this.form.getRawValue());
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private observer?: ResizeObserver;
  private reportYear?: number;
  @ViewChild(EChartsChartDirective) chart?: EChartsChartDirective;
  readonly years = computed(() => [...new Set(this.result().facilityTotals.map(row => row.year))]
    .filter(year => Number.isInteger(year) && year >= this.context().baselineYear && year <= this.result().reportYear).sort((a, b) => b - a));
  readonly selectedYear = computed(() => {
    const year = this.selections().year;
    return year !== null && this.years().includes(year) ? year : this.result().reportYear;
  });
  readonly setupYearLabel = computed(() => `${this.context().fiscal ? 'FY ' : ''}${this.result().reportYear}`);
  readonly graph = computed(() => this.selections().graph);
  readonly view = computed(() => performanceOverview(this.result(), this.facilities(), this.context(), this.selectedYear()));
  readonly facilityOptions = computed(() => this.result().annualFacilityData.map(row => ({ id: row.facility.guid,
    label: this.facilities().find(facility => facility.guid === row.facility.guid)?.name ?? row.facility.name })));
  readonly filtered = computed(() => filterContributions(this.view().steps.filter(row => !this.selections().search || row.id === this.selections().search),
    { ...this.selections(), search: '' }));
  readonly waterfall = computed(() => filteredWaterfall(this.view(), this.filtered()));
  readonly filterLabel = computed(() => contributionFilterLabel({ ...this.selections(),
    search: this.facilityOptions().find(option => option.id === this.selections().search)?.label ?? '' }));
  readonly filterSummary = computed(() => `Showing ${this.filtered().length} of ${this.view().steps.filter(row => !row.total).length} facilities`);
  readonly exportLabel = computed(() => `${this.view().period} - ${this.filterSummary()} - ${this.filterLabel()}`.slice(0, 160));
  readonly hasFilters = computed(() => {
    const filters = this.selections();
    return !!filters.search.trim() || filters.direction !== 'all' || filters.sort !== 'magnitude';
  });
  readonly option = computed(() => performanceOverviewChartOption(this.waterfall(), this.width(), `${this.filterSummary()} · ${this.filterLabel()}`));
  readonly height = computed(() => Math.max(384, this.waterfall().steps.length * (this.width() < 760 ? 66 : 58) + 142));
  readonly accessibleSteps = computed(() => this.waterfall().steps.map(step => ({ ...step,
    contribution: step.total ? '—' : `${overviewPoints(step.value, true)} pp`, runningTotal: `${overviewPoints(step.end)}%`,
    included: step.members.join(', ') || 'All included facilities' })));

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.selections.set(this.form.getRawValue()));
    effect(() => {
      const year = this.result().reportYear, years = this.years();
      untracked(() => {
        if (years.length > 1) this.form.controls.year.enable({ emitEvent: false });
        else this.form.controls.year.disable({ emitEvent: false });
        const selected = this.form.controls.year.value;
        if (this.reportYear !== year || selected === null || !years.includes(selected)) {
          this.form.controls.year.setValue(year, { emitEvent: false });
          this.selections.set(this.form.getRawValue());
        }
        this.reportYear = year;
      });
    });
  }
  clearFilters(): void { this.form.patchValue({ search: '', direction: 'all', sort: 'magnitude' }); }
  @ViewChild('waterfallChart', { read: ElementRef })
  set waterfallElement(element: ElementRef<HTMLElement> | undefined) {
    this.observer?.disconnect();
    if (!element || typeof ResizeObserver === 'undefined') return;
    this.observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width()) this.zone.run(() => this.width.set(width));
    });
    this.observer.observe(element.nativeElement);
  }
  ngOnDestroy(): void { this.observer?.disconnect(); }
  downloadPng(): void { this.chart?.downloadPng(`Savings Breakdown by Facility - ${this.exportLabel()}`); }
}
