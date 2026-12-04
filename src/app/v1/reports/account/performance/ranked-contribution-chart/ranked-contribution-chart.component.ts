import { AfterViewInit, Component, computed, ElementRef, inject, input, linkedSignal, NgZone, OnDestroy, signal, ViewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { overviewPoints, PerformanceOverviewView } from '../overview/performance-overview.view';
import { ContributionDirection, ContributionSort, rankedContributionOption, rankedContributions } from './ranked-contribution-chart.view';

@Component({ selector: 'app-ranked-contribution-chart', standalone: false, templateUrl: './ranked-contribution-chart.component.html', styleUrls: ['./ranked-contribution-chart.component.css'] })
export class RankedContributionChartComponent implements AfterViewInit, OnDestroy {
  readonly view = input.required<PerformanceOverviewView>();
  readonly pageSize = 10;
  readonly form = new FormGroup({
    search: new FormControl('', { nonNullable: true }),
    direction: new FormControl<ContributionDirection>('all', { nonNullable: true }),
    sort: new FormControl<ContributionSort>('magnitude', { nonNullable: true })
  });
  private readonly changes = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private observer?: ResizeObserver;
  @ViewChild(EChartsChartDirective) chart?: EChartsChartDirective;
  readonly facilities = computed(() => this.view().steps.filter(step => !step.total));
  readonly filtered = computed(() => {
    const filters = this.changes();
    return rankedContributions(this.facilities(), filters.search ?? '', filters.direction ?? 'all', filters.sort ?? 'magnitude');
  });
  readonly page = linkedSignal(() => { this.filtered(); return 1; });
  readonly pageView = computed(() => {
    const rows = this.filtered(), total = rows.length, page = Math.max(1, Math.min(this.page(), Math.ceil(total / this.pageSize) || 1));
    const offset = (page - 1) * this.pageSize, visible = rows.slice(offset, offset + this.pageSize);
    const summary = `Showing ${total ? offset + 1 : 0}–${Math.min(offset + this.pageSize, total)} of ${total} facilities`
      + (total === this.facilities().length ? '' : ` (filtered from ${this.facilities().length})`);
    return { rows: visible, offset, summary };
  });
  readonly option = computed(() => rankedContributionOption(this.pageView().rows, this.facilities(), this.view().period,
    this.pageView().summary, this.pageView().offset, this.width()));
  readonly height = computed(() => Math.max(320, this.pageView().rows.length * (this.width() < 600 ? 58 : 50) + 118));
  readonly accessibleRows = computed(() => this.pageView().rows.map((row, index) => ({ ...row,
    rank: this.pageView().offset + index + 1, impact: `${overviewPoints(row.value, true)} pp` })));
  readonly hasFilters = computed(() => {
    const filters = this.changes();
    return !!filters.search?.trim() || filters.direction !== 'all' || filters.sort !== 'magnitude';
  });

  clearFilters(): void { this.form.reset(); }
  downloadPng(): void { this.chart?.downloadPng(`Ranked Facility Contributions - page ${this.page()}`); }
  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width()) this.zone.run(() => this.width.set(width));
    });
    this.observer.observe(this.element.nativeElement);
  }
  ngOnDestroy(): void { this.observer?.disconnect(); }
}
