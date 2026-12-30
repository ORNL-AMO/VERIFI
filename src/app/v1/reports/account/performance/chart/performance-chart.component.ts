import { AfterViewInit, Component, computed, ElementRef, inject, input, NgZone, OnDestroy, signal, ViewChild } from '@angular/core';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { PerformanceChartView, performanceChartLayout, performanceChartOption } from '../performance-report.view';

@Component({ selector: 'app-performance-chart', standalone: false, templateUrl: './performance-chart.component.html', styleUrls: ['./performance-chart.component.css'] })
export class PerformanceChartComponent implements AfterViewInit, OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private readonly legendContext = typeof OffscreenCanvas === 'undefined' ? undefined : new OffscreenCanvas(1, 1).getContext('2d');
  private readonly measureLegendLabel = (label: string): number => {
    if (!this.legendContext) return label.length * 7.5;
    this.legendContext.font = '12px Arial, Helvetica, sans-serif';
    return this.legendContext.measureText(label).width;
  };
  private observer?: ResizeObserver;
  @ViewChild(EChartsChartDirective) chart?: EChartsChartDirective;
  readonly view = input.required<PerformanceChartView>();
  readonly layout = computed(() => performanceChartLayout(this.view(), this.width(), this.measureLegendLabel));
  readonly option = computed(() => performanceChartOption(this.view(), this.width(), this.measureLegendLabel));
  ngAfterViewInit(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width()) this.zone.run(() => this.width.set(width));
    });
    this.observer.observe(this.element.nativeElement);
  }
  ngOnDestroy(): void { this.observer?.disconnect(); }
  downloadPng(): void { this.chart?.downloadPng(this.view().title); }
}
