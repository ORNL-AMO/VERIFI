import { AfterViewInit, Component, computed, ElementRef, inject, input, linkedSignal, NgZone, OnDestroy, signal, ViewChild } from '@angular/core';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { overviewPoints, PerformanceContributionStep, PerformanceOverviewView } from '../overview/performance-overview.view';
import { rankedContributionOption } from './ranked-contribution-chart.view';

@Component({ selector: 'app-ranked-contribution-chart', standalone: false, templateUrl: './ranked-contribution-chart.component.html', styleUrls: ['./ranked-contribution-chart.component.css'] })
export class RankedContributionChartComponent implements AfterViewInit, OnDestroy {
  readonly view = input.required<PerformanceOverviewView>();
  readonly rows = input.required<readonly PerformanceContributionStep[]>();
  readonly filterLabel = input('All facilities');
  readonly exportLabel = input('');
  readonly pageSize = input(5);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private observer?: ResizeObserver;
  @ViewChild(EChartsChartDirective) chart?: EChartsChartDirective;
  readonly facilities = computed(() => this.view().steps.filter(step => !step.total));
  readonly page = linkedSignal(() => { this.rows(); this.view(); this.pageSize(); return 1; });
  readonly pageView = computed(() => {
    const rows = this.rows(), size = this.pageSize(), total = rows.length,
      page = Math.max(1, Math.min(this.page(), Math.ceil(total / Math.max(1, size)) || 1));
    const offset = (page - 1) * size, visible = rows.slice(offset, offset + size);
    const summary = `Showing ${visible.length ? offset + 1 : 0}–${Math.min(offset + size, total)} of ${total} facilities`
      + (total === this.facilities().length ? '' : ` (filtered from ${this.facilities().length})`);
    return { rows: visible, offset, summary };
  });
  readonly option = computed(() => rankedContributionOption(this.pageView().rows, this.facilities(), this.view().period,
    `${this.pageView().summary} · ${this.filterLabel()}`, this.pageView().offset, this.width()));
  readonly height = computed(() => Math.max(296, this.pageView().rows.length * (this.width() < 600 ? 58 : 50) + 94));
  readonly accessibleRows = computed(() => this.pageView().rows.map((row, index) => ({ ...row,
    rank: this.pageView().offset + index + 1, impact: `${overviewPoints(row.value, true)} pp` })));
  downloadPng(): void { this.chart?.downloadPng(`Ranked Facility Contributions - ${this.exportLabel() || this.view().period} - page ${this.page()}`); }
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
