import { AfterViewInit, Directive, ElementRef, EventEmitter, Input, HostListener, NgZone, OnChanges, OnDestroy, Output, SimpleChanges, inject } from '@angular/core';
import { echarts, V1EChartsOption } from './echarts';
import type { ECharts } from 'echarts/core';
export type { V1EChartsOption } from './echarts';

export interface V1EChartsDataZoomRange {
  readonly start: number;
  readonly end: number;
}

export interface V1EChartsPointClickEvent {
  readonly componentType?: string;
  readonly seriesId?: string;
  readonly seriesIndex?: number;
  readonly dataIndex?: number;
  readonly name?: string;
  readonly value?: unknown;
  readonly data?: unknown;
}

export interface V1EChartsAxisLabelClickEvent {
  readonly axis: 'x' | 'y';
  readonly axisIndex: number;
  readonly dataIndex: number;
}

@Directive({
  selector: '[appV1ECharts]',
  exportAs: 'appV1ECharts',
  standalone: true
})
export class EChartsChartDirective implements AfterViewInit, OnChanges, OnDestroy {
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private chart: ECharts | undefined;
  private resizeObserver: ResizeObserver | undefined;
  private themeObserver: MutationObserver | undefined;
  private initialRenderFrame: number | undefined;
  private resizeFrame: number | undefined;
  private appliedSize: { width: number; height: number } | undefined;
  private hasRenderedOption = false;
  private usedLegendArray = false;
  private visibilityObserver: IntersectionObserver | undefined;
  private viewInitialized = false;
  private destroyed = false;

  @Input('appV1ECharts') option: V1EChartsOption | undefined;
  @Input() deferUntilVisible = false;
  @Input() entranceAnimation?: 'series' | 'fade';
  @Input() resetTooltipOnOptionChange = false;
  @Output() dataZoomChanged = new EventEmitter<V1EChartsDataZoomRange>();
  @Output() chartPointClicked = new EventEmitter<V1EChartsPointClickEvent>();
  @Output() chartAxisLabelClicked = new EventEmitter<V1EChartsAxisLabelClickEvent>();
  @Output() geoViewportChanged = new EventEmitter<ECharts>();
  @Output() legendSelectionChanged = new EventEmitter<Readonly<Record<string, boolean>>>();

  downloadPng(fileName: string): void {
    if (!this.chart || typeof document === 'undefined') {
      return;
    }
    const imageUrl = this.chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      excludeComponents: ['toolbox', 'dataZoom']
    });
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = v1ChartPngFileName(fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  ngAfterViewInit(): void {
    this.viewInitialized = true;
    this.zone.runOutsideAngular(() => this.initializeWhenVisible());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['deferUntilVisible'] && this.viewInitialized && !this.chart) {
      this.zone.runOutsideAngular(() => this.initializeWhenVisible());
    }
    if (changes['option']) {
      this.applyOption();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.visibilityObserver?.disconnect();
    if (this.initialRenderFrame !== undefined && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.initialRenderFrame);
    }
    if (this.resizeFrame !== undefined) cancelAnimationFrame(this.resizeFrame);
    this.themeObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = undefined;
  }

  @HostListener('window:beforeprint')
  renderForPrint(): void {
    if (!this.option || this.destroyed) return;
    this.zone.runOutsideAngular(() => {
      this.initializeChart();
      if (this.initialRenderFrame !== undefined) { cancelAnimationFrame(this.initialRenderFrame); this.initialRenderFrame = undefined; }
      this.applyOptionNow(false);
      this.chart?.resize();
      this.appliedSize = this.readContentSize();
    });
  }

  @HostListener('window:afterprint')
  restoreAfterPrint(): void { this.zone.runOutsideAngular(() => this.scheduleResize()); }

  private initializeWhenVisible(): void {
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = undefined;
    if (this.chart || this.destroyed) return;
    if (this.deferUntilVisible && typeof IntersectionObserver !== 'undefined') {
      this.visibilityObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.target === this.elementRef.nativeElement && entry.isIntersecting)) this.initializeChart();
      });
      this.visibilityObserver.observe(this.elementRef.nativeElement);
    } else {
      this.initializeChart();
    }
  }

  private initializeChart(): void {
    if (this.chart || this.destroyed) return;
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = undefined;
    const scale = Number(this.elementRef.nativeElement.closest('[data-v1-chart-pixel-ratio-scale]')?.getAttribute('data-v1-chart-pixel-ratio-scale'));
    // Presentation magnifies the same canvas up to its maximum zoom. Allocate enough
    // pixels once, preserving chart interactions and instances through zoom changes.
    const resolution = Number.isFinite(scale) && scale > 1 ? { devicePixelRatio: window.devicePixelRatio * scale } : {};
    this.chart = echarts.init(this.elementRef.nativeElement, undefined, { renderer: 'canvas', ...resolution });
    this.appliedSize = this.readContentSize();
    this.bindDataZoomEvent();
    this.bindClickEvents();
    this.chart.on('georoam', () => this.notifyGeoViewport());
    this.chart.on('legendselectchanged', (event: { selected?: Record<string, boolean> }) => {
      if (event.selected) this.zone.run(() => this.legendSelectionChanged.emit({ ...event.selected }));
    });
    this.observeThemeChanges();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.scheduleResize());
      this.resizeObserver.observe(this.elementRef.nativeElement);
    }
    this.applyOption();
  }

  private scheduleResize(): void {
    if (!this.chart) return;
    if (this.resizeFrame !== undefined) return;
    // Resizing during observer delivery can change layout and enqueue another delivery in the same frame.
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = undefined;
      if (!this.chart) return;
      const size = this.readContentSize();
      if (size.width <= 0 || size.height <= 0
        || (size.width === this.appliedSize?.width && size.height === this.appliedSize?.height)) return;
      this.chart.resize();
      this.appliedSize = size;
      this.notifyGeoViewport();
    });
  }

  private readContentSize(): { width: number; height: number } {
    const host = this.elementRef.nativeElement;
    const style = getComputedStyle(host);
    return {
      width: Math.max(0, host.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)),
      height: Math.max(0, host.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0))
    };
  }

  private applyOption(): void {
    if (!this.chart || !this.option) {
      return;
    }

    if (!this.hasRenderedOption && typeof requestAnimationFrame !== 'undefined') {
      if (this.initialRenderFrame !== undefined) {
        cancelAnimationFrame(this.initialRenderFrame);
      }
      this.initialRenderFrame = requestAnimationFrame(() => {
        this.initialRenderFrame = undefined;
        this.zone.runOutsideAngular(() => this.applyOptionNow());
      });
      return;
    }

    this.zone.runOutsideAngular(() => this.applyOptionNow());
  }

  private applyOptionNow(allowEntrance = true): void {
    if (!this.chart || !this.option) {
      return;
    }

    const isInitialRender = !this.hasRenderedOption;
    const playEntrance = this.entranceAnimation !== undefined && isInitialRender && allowEntrance
      && !window.matchMedia?.('print, (prefers-reduced-motion: reduce)').matches;
    const duration = 420;
    const configured = this.entranceAnimation ? { ...this.option,
      animation: playEntrance && this.entranceAnimation === 'series',
      animationDuration: duration, animationDurationUpdate: 0
    } : this.option;
    const option = this.withThemeDefaults(configured, isInitialRender);
    const usesLegendArray = Array.isArray(option.legend);
    if (!isInitialRender && this.resetTooltipOnOptionChange) {
      // An open axis tooltip can still reference series indices removed by replaceMerge.
      this.chart.dispatchAction({ type: 'hideTip' });
    }
    this.chart.setOption(option, {
      lazyUpdate: false,
      replaceMerge: isInitialRender ? undefined : ['series', 'xAxis', 'yAxis', 'grid', 'dataZoom',
        ...(usesLegendArray || this.usedLegendArray ? ['legend'] : [])]
    });
    this.usedLegendArray = usesLegendArray;
    this.hasRenderedOption = true;
    if (playEntrance && this.entranceAnimation === 'fade') {
      this.elementRef.nativeElement.animate?.([{ opacity: .35 }, { opacity: 1 }], { duration, easing: 'ease-out' });
    }
    this.notifyGeoViewport();
  }

  private notifyGeoViewport(): void {
    const chart = this.chart;
    if (chart && this.geoViewportChanged.observed) this.zone.run(() => this.geoViewportChanged.emit(chart));
  }

  private observeThemeChanges(): void {
    if (typeof MutationObserver === 'undefined') {
      return;
    }
    const themeRoot = this.elementRef.nativeElement.closest('.v1-root');
    if (!themeRoot) {
      return;
    }
    this.themeObserver = new MutationObserver(() => this.applyOption());
    this.themeObserver.observe(themeRoot, { attributes: true, attributeFilter: ['class', 'style'] });
  }

  private withThemeDefaults(option: V1EChartsOption, isInitialRender: boolean): V1EChartsOption {
    const styles = getComputedStyle(this.elementRef.nativeElement);
    const theme = this.readChartTheme(styles);
    const optionRecord = option as Record<string, unknown>;
    const themedOption: Record<string, unknown> = {
      ...optionRecord,
      animation: optionRecord['animation'] ?? true,
      animationDuration: optionRecord['animationDuration'] ?? (isInitialRender ? 900 : 300),
      animationDurationUpdate: optionRecord['animationDurationUpdate'] ?? 300,
      animationEasing: optionRecord['animationEasing'] ?? 'cubicOut',
      animationEasingUpdate: optionRecord['animationEasingUpdate'] ?? 'cubicOut',
      backgroundColor: optionRecord['backgroundColor'] ?? 'transparent',
      color: optionRecord['color'] ?? theme.series,
      textStyle: mergePlain({ color: theme.text, fontFamily: 'Arial, Helvetica, sans-serif' }, optionRecord['textStyle']),
      tooltip: mergePlain({
        className: 'v1-chart-tooltip',
        backgroundColor: theme.surface,
        borderColor: theme.border,
        textStyle: { color: theme.text },
        axisPointer: {
          lineStyle: { color: theme.annotation },
          crossStyle: { color: theme.annotation }
        }
      }, optionRecord['tooltip']),
      legend: Array.isArray(optionRecord['legend'])
        ? optionRecord['legend'].map(legend => mergePlain({ textStyle: { color: theme.muted } }, legend))
        : mergePlain({ textStyle: { color: theme.muted } }, optionRecord['legend'])
    };

    themedOption['toolbox'] = mergePlain(defaultToolbox(theme), optionRecord['toolbox']);

    if ('xAxis' in optionRecord) {
      themedOption['xAxis'] = themeAxis(optionRecord['xAxis'], theme);
    }
    if ('yAxis' in optionRecord) {
      themedOption['yAxis'] = themeAxis(optionRecord['yAxis'], theme);
    }

    return resolveCssVariableReferences(themedOption, styles) as V1EChartsOption;
  }

  private readChartTheme(styles: CSSStyleDeclaration): V1ChartTheme {
    const text = cssVar(styles, '--v1-text', '#17231f');
    const muted = cssVar(styles, '--v1-muted', '#5f6f68');
    const border = cssVar(styles, '--v1-border', '#d7dfda');
    return {
      text,
      muted,
      border,
      surface: cssVar(styles, '--v1-surface', '#ffffff'),
      grid: cssVar(styles, '--v1-chart-grid', border),
      annotation: cssVar(styles, '--v1-chart-annotation', muted),
      series: [
        cssVar(styles, '--v1-chart-series-1', '#f26a21'),
        cssVar(styles, '--v1-chart-series-2', '#1d8f5c'),
        cssVar(styles, '--v1-chart-series-3', '#4156a6'),
        cssVar(styles, '--v1-chart-series-4', '#b87816')
      ]
    };
  }

  private bindDataZoomEvent(): void {
    this.chart?.on('datazoom', event => {
      const range = dataZoomRangeFromEvent(event);
      if (range) {
        this.zone.run(() => this.dataZoomChanged.emit(range));
      }
    });
  }

  private bindClickEvents(): void {
    this.chart?.on('click', event => {
      const { componentType, componentIndex, dataIndex } = event;
      if (event['targetType'] === 'axisLabel' && (componentType === 'xAxis' || componentType === 'yAxis')
        && typeof componentIndex === 'number' && Number.isInteger(dataIndex)) {
        const axis = componentType === 'xAxis' ? 'x' : 'y';
        this.zone.run(() => this.chartAxisLabelClicked.emit({ axis, axisIndex: componentIndex, dataIndex }));
        return;
      }
      if (event.componentType !== 'series') return;
      this.zone.run(() => this.chartPointClicked.emit({
        componentType: event.componentType,
        seriesId: event.seriesId,
        seriesIndex: event.seriesIndex,
        dataIndex: event.dataIndex,
        name: event.name,
        value: event.value,
        data: event.data
      }));
    });
  }
}

interface V1ChartTheme {
  text: string;
  muted: string;
  border: string;
  surface: string;
  grid: string;
  annotation: string;
  series: string[];
}

function cssVar(styles: CSSStyleDeclaration, name: string, fallback: string): string {
  return styles.getPropertyValue(name).trim() || fallback;
}

function mergePlain(defaults: Record<string, unknown>, value: unknown): Record<string, unknown> {
  if (!isPlainRecord(value)) {
    return defaults;
  }
  return deepMerge(defaults, value);
}

function deepMerge(defaults: Record<string, unknown>, overrides: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, value] of Object.entries(overrides)) {
    const defaultValue = merged[key];
    merged[key] = isPlainRecord(defaultValue) && isPlainRecord(value)
      ? deepMerge(defaultValue, value)
      : value;
  }
  return merged;
}

function themeAxis(axis: unknown, theme: V1ChartTheme): unknown {
  if (Array.isArray(axis)) {
    return axis.map(item => themeAxisItem(item, theme));
  }
  return themeAxisItem(axis, theme);
}

function themeAxisItem(axis: unknown, theme: V1ChartTheme): Record<string, unknown> {
  const axisRecord = isPlainRecord(axis) ? axis : {};
  return deepMerge({
    axisLabel: { color: theme.muted },
    axisLine: { lineStyle: { color: theme.border } },
    axisTick: { lineStyle: { color: theme.border } },
    nameTextStyle: { color: theme.muted },
    splitLine: { lineStyle: { color: theme.grid } },
    splitArea: { areaStyle: { color: ['transparent'] } }
  }, axisRecord);
}

function defaultToolbox(theme: V1ChartTheme): Record<string, unknown> {
  return {
    show: false,
    iconStyle: {
      borderColor: theme.muted
    }
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveCssVariableReferences(value: unknown, styles: CSSStyleDeclaration): unknown {
  if (typeof value === 'string') {
    const cssVariable = /^var\((--[\w-]+)(?:,\s*([^)]+))?\)$/.exec(value.trim());
    if (cssVariable) {
      return cssVar(styles, cssVariable[1], cssVariable[2]?.trim() ?? value);
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(item => resolveCssVariableReferences(item, styles));
  }

  if (isPlainRecord(value)) {
    const resolved: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      resolved[key] = resolveCssVariableReferences(item, styles);
    }
    return resolved;
  }

  return value;
}

function dataZoomRangeFromEvent(event: unknown): V1EChartsDataZoomRange | undefined {
  const eventRecord = isPlainRecord(event) ? event : {};
  const batch = Array.isArray(eventRecord['batch'])
    ? eventRecord['batch'].find(isPlainRecord)
    : undefined;
  const source = batch ?? eventRecord;
  const start = Number(source['start']);
  const end = Number(source['end']);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return undefined;
  }
  return { start, end };
}

export function v1ChartPngFileName(fileName: string): string {
  const baseName = fileName.trim().replace(/\.png$/i, '');
  const safeName = baseName.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '') || 'chart';
  return `${safeName}.png`;
}
