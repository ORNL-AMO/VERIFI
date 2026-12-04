import { Component, computed, ElementRef, inject, input, NgZone, OnDestroy, signal, ViewChild } from '@angular/core';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { overviewPoints, PerformanceOverviewView, performanceOverviewChartOption } from './performance-overview.view';

@Component({ selector: 'app-performance-overview', standalone: false, templateUrl: './performance-overview.component.html', styleUrls: ['./performance-overview.component.css'] })
export class PerformanceOverviewComponent implements OnDestroy {
  readonly view = input.required<PerformanceOverviewView>();
  readonly showMetrics = input(true);
  readonly showWaterfall = input(true);
  readonly showRanked = input(true);
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private observer?: ResizeObserver;
  @ViewChild(EChartsChartDirective) chart?: EChartsChartDirective;
  readonly option = computed(() => performanceOverviewChartOption(this.view(), this.width()));
  readonly height = computed(() => Math.max(360, this.view().steps.length * (this.width() < 760 ? 66 : 58) + 118));
  readonly accessibleSteps = computed(() => this.view().steps.map(step => ({ ...step,
    contribution: step.total ? '—' : `${overviewPoints(step.value, true)} pp`, runningTotal: `${overviewPoints(step.end)}%`,
    included: step.members.join(', ') || 'All included facilities' })));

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
  downloadPng(): void { this.chart?.downloadPng('Savings Breakdown by Facility'); }
}
