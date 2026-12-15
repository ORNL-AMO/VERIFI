import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, computed, inject, input, signal } from '@angular/core';
import { IdbPredictor, WeatherDataType } from '@data/models/idbModels/predictor';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { isUsableWeatherSourceReading, weatherSourceParameter, weatherSourceValue } from '@domain/calculations/weather/weather-data-calculations';
import { DEFAULT_WEATHER_GAP_HOURS, exceedsWeatherGap, weatherSourceIntervals } from '@domain/calculations/weather/weather-gap-warnings';
import {
  HourlyWeatherReading,
  WeatherMonth
} from '@platform/weather/hourly-weather-data.models';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { EChartsChartDirective, V1EChartsOption } from '@app/v1/shared/charts/echarts-chart.directive';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { Subject, firstValueFrom, takeUntil } from 'rxjs';
import { effectiveWeatherGapHours } from '@shared/settings-forms/data-validation-settings';

export interface WeatherSourceReadingPoint {
  readonly time: Date;
  readonly value: number | null;
}

export type WeatherSourceReadingPredictor = Pick<
  IdbPredictor,
  'name' | 'weatherDataType' | 'weatherStationId' | 'weatherStationName'
>;

export interface WeatherSourceGapRange {
  readonly start: Date;
  readonly end: Date;
}

export interface WeatherSourceReadingChart {
  readonly sourceLabel: string;
  readonly unit: string;
  readonly points: readonly WeatherSourceReadingPoint[];
  readonly gaps: readonly WeatherSourceGapRange[];
  readonly readingCount: number;
  readonly missingValueCount: number;
}

@Component({
  selector: 'app-weather-source-readings-slideout',
  templateUrl: './weather-source-readings-slideout.component.html',
  styleUrls: ['./weather-source-readings-slideout.component.css'],
  standalone: true,
  imports: [CommonModule, EChartsChartDirective, IconComponent, WorkspaceSlideoutComponent]
})
export class WeatherSourceReadingsSlideoutComponent implements OnChanges, OnDestroy {
  private readonly hourlyWeather = inject(HourlyWeatherDataService);
  private readonly workspace = inject(AccountWorkspaceStore);
  readonly sourceGapHours = input<number | null>();
  private readonly gapHours = computed(() => {
    const threshold = this.sourceGapHours();
    return threshold === undefined ? effectiveWeatherGapHours(this.workspace.account(), this.workspace.selectedFacility()) : threshold;
  });
  private readonly source = signal<{
    predictor: WeatherSourceReadingPredictor; month: WeatherMonth; readings: readonly HourlyWeatherReading[]
  } | undefined>(undefined);
  private readonly cancelLoad = new Subject<void>();
  private loadRequest = 0;

  @Input({ required: true }) predictor!: WeatherSourceReadingPredictor;
  @Input({ required: true }) month!: WeatherMonth;
  @Input({ required: true }) monthLabel = '';
  @Input() embedded = false;
  @Input() hourlyReadings?: readonly HourlyWeatherReading[];
  @Output() readonly closed = new EventEmitter<void>();

  readonly loading = signal(false);
  readonly error = signal<string | undefined>(undefined);
  readonly chart = computed(() => {
    const source = this.source();
    return source && buildWeatherSourceReadingChart(source.predictor, source.month, source.readings, this.gapHours());
  });
  readonly chartOption = computed<V1EChartsOption | undefined>(() => {
    const chart = this.chart();
    return chart?.readingCount ? buildWeatherSourceReadingChartOption(chart) : undefined;
  });
  readonly hasMissingData = computed(() => {
    const chart = this.chart();
    return !!chart && (chart.readingCount === 0 || chart.gaps.length > 0 || chart.missingValueCount > 0);
  });
  readonly summary = computed(() => {
    const chart = this.chart();
    if (!chart) return '';
    if (chart.readingCount === 0) return 'No hourly source readings are available for this station and month.';
    const hours = this.gapHours();
    if (this.hasMissingData()) {
      const warning = 'Some weather data needed to calculate this predictor is missing.';
      const gapCount = chart.gaps.length;
      return hours !== null && gapCount > 0
        ? `${warning} Found ${gapCount} ${gapCount === 1 ? 'gap' : 'gaps'} longer than ${hours} ${hours === 1 ? 'hour' : 'hours'}.`
        : warning;
    }
    return hours === null
      ? 'No missing weather data was detected by the enabled checks.'
      : 'No missing weather data was detected.';
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['predictor'] || changes['month'] || changes['hourlyReadings']) void this.load();
  }

  ngOnDestroy(): void {
    this.loadRequest++;
    this.cancelLoad.next();
    this.cancelLoad.complete();
  }

  async retry(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    const request = ++this.loadRequest;
    this.cancelLoad.next();
    if (this.hourlyReadings) {
      this.loading.set(false);
      this.error.set(undefined);
      this.source.set({ predictor: this.predictor, month: this.month, readings: this.hourlyReadings });
      return;
    }
    const stationId = this.predictor?.weatherStationId?.trim();
    if (!stationId || !this.month) {
      this.source.set(undefined);
      this.loading.set(false);
      this.error.set('The source readings are unavailable because this predictor does not have a saved weather station.');
      return;
    }
    this.loading.set(true);
    this.error.set(undefined);
    this.source.set(undefined);
    const month = { year: this.month.year, month: this.month.month };
    try {
      const readings = await firstValueFrom(this.hourlyWeather.load({
        stationId,
        range: { start: month, end: month }
      }).pipe(takeUntil(this.cancelLoad)), { defaultValue: undefined });
      if (request !== this.loadRequest || !readings) return;
      this.source.set({ predictor: this.predictor, month: this.month, readings });
    } catch {
      if (request === this.loadRequest) {
        this.error.set('The hourly source readings could not be loaded. Try again.');
      }
    } finally {
      if (request === this.loadRequest) this.loading.set(false);
    }
  }
}

export function buildWeatherSourceReadingChart(
  predictor: Pick<IdbPredictor, 'weatherDataType'>,
  month: WeatherMonth,
  readings: readonly HourlyWeatherReading[],
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS
): WeatherSourceReadingChart {
  const source = weatherSourceMetric(predictor.weatherDataType);
  const parameter = weatherSourceParameter(predictor.weatherDataType);
  const monthStart = new Date(month.year, month.month - 1, 1);
  const monthEnd = new Date(month.year, month.month, 1);
  const monthReadings = readings
    .map(reading => ({ ...reading, time: new Date(reading.time) }))
    .filter(reading => !Number.isNaN(reading.time.getTime())
      && reading.time >= monthStart && reading.time < monthEnd)
    .sort((first, second) => first.time.getTime() - second.time.getTime());
  const calculationTimes = monthReadings.filter(isUsableWeatherSourceReading).map(reading => reading.time);
  const points = monthReadings.map(reading => ({
    time: reading.time,
    value: weatherSourceValue(reading, parameter)
  }));
  return {
    sourceLabel: source.label,
    unit: source.unit,
    points,
    gaps: gapHours === null || calculationTimes.length === 0 ? [] : weatherSourceIntervals(calculationTimes, monthStart, monthEnd)
      .filter(interval => exceedsWeatherGap(interval.minutes, gapHours)),
    readingCount: monthReadings.length,
    missingValueCount: points.filter(point => point.value === null).length
  };
}

export function buildWeatherSourceReadingChartOption(chart: WeatherSourceReadingChart): V1EChartsOption {
  const hasZoom = chart.points.length > 100;
  const displayedTimes = [
    ...chart.points.map(point => point.time.getTime()),
    ...chart.gaps.flatMap(gap => [gap.start.getTime(), gap.end.getTime()])
  ];
  return {
    tooltip: { trigger: 'axis', formatter: formatSourceReadingTooltip },
    grid: { top: 28, right: 24, bottom: hasZoom ? 72 : 38, left: 58, containLabel: true },
    xAxis: {
      type: 'time',
      min: displayedTimes.length > 0 ? Math.min(...displayedTimes) : undefined,
      max: displayedTimes.length > 0 ? Math.max(...displayedTimes) : undefined,
      axisLabel: { formatter: value => new Date(Number(value)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }
    },
    yAxis: { type: 'value', name: `${chart.sourceLabel} (${chart.unit})` },
    dataZoom: hasZoom
      ? [{ type: 'inside', start: 0, end: 100 }, { type: 'slider', start: 0, end: 100, bottom: 14, height: 24 }]
      : [],
    series: [{
      name: `${chart.sourceLabel} (${chart.unit})`,
      type: 'line',
      showSymbol: chart.points.length <= 100,
      symbol: 'circle',
      symbolSize: 5,
      connectNulls: false,
      data: chart.points.map(point => [point.time.getTime(), point.value]),
      markArea: chart.gaps.length > 0 ? {
        silent: true,
        itemStyle: { color: 'var(--v1-warning)', opacity: 0.14 },
        data: chart.gaps.map(gap => [{ xAxis: gap.start.getTime() }, { xAxis: gap.end.getTime() }])
      } : undefined
    }]
  } as V1EChartsOption;
}

export function formatSourceReadingTooltip(params: unknown): string {
  const entries = (Array.isArray(params) ? params : [params])
    .map(sourceTooltipEntry)
    .filter((entry): entry is { timestamp: number; seriesName: string; marker: string; value: number | null } => !!entry);
  if (entries.length === 0) return '';
  const dateLabel = new Date(entries[0].timestamp).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
  });
  const rows = entries.map(entry => {
    const value = entry.value === null ? 'Missing' : formatOneDecimal(entry.value);
    return `<div>${entry.marker}${escapeHtml(entry.seriesName)}: ${escapeHtml(value)}</div>`;
  }).join('');
  return `<div>${escapeHtml(dateLabel)}</div>${rows}`;
}

function weatherSourceMetric(type: WeatherDataType): {
  readonly label: string;
  readonly unit: string;
} {
  const metrics: Record<WeatherDataType, { label: string; unit: string }> = {
    HDD: { label: 'Dry bulb temperature', unit: '°F' },
    CDD: { label: 'Dry bulb temperature', unit: '°F' },
    relativeHumidity: { label: 'Relative humidity', unit: '%' },
    dryBulbTemp: { label: 'Dry bulb temperature', unit: '°F' },
    wetBulbTemp: { label: 'Wet bulb temperature', unit: '°F' },
    dewPointTemp: { label: 'Dew point temperature', unit: '°F' },
    precipitation: { label: 'Precipitation', unit: 'in' }
  };
  return metrics[type] ?? metrics.dryBulbTemp;
}

function sourceTooltipEntry(param: unknown): {
  timestamp: number;
  seriesName: string;
  marker: string;
  value: number | null;
} | undefined {
  if (typeof param !== 'object' || param === null || !('value' in param)) return undefined;
  const value = (param as { value?: unknown }).value;
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const numericValue = typeof value[1] === 'number' && Number.isFinite(value[1]) ? value[1] : null;
  return {
    timestamp: Number(value[0]),
    seriesName: String((param as { seriesName?: unknown }).seriesName ?? ''),
    marker: String((param as { marker?: unknown }).marker ?? ''),
    value: numericValue
  };
}

function formatOneDecimal(value: number): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character] ?? character);
}
