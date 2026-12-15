import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { FocusMonitor } from '@angular/cdk/a11y';
import { WeatherStation } from '@data/models/degreeDays';
import { WeatherLocation } from '@platform/weather/weather-station-lookup.models';
import { WeatherStationLookupService } from '@platform/weather/weather-station-lookup.service';
import { HourlyWeatherReading, WeatherMonth, WeatherMonthRange } from '@platform/weather/hourly-weather-data.models';
import {
  EChartsChartDirective,
  V1EChartsOption,
  V1EChartsPointClickEvent
} from '@app/v1/shared/charts/echarts-chart.directive';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import {
  WeatherPredictorDefinition,
  WeatherStationSelectionPreview,
  formatWeatherMonth
} from '../../models';
import { PredictorWeatherWorkflowService, WeatherStationSelectionResult } from '../../predictor-weather-workflow.service';
import {
  WeatherSourceReadingPredictor,
  WeatherSourceReadingsSlideoutComponent
} from '../weather-source-readings/weather-source-readings-slideout.component';

interface WeatherPreviewSourceInspection {
  readonly predictor: WeatherSourceReadingPredictor;
  readonly month: WeatherMonth;
  readonly monthLabel: string;
  readonly hourlyReadings: readonly HourlyWeatherReading[];
  readonly gapHours: number | null;
}

@Component({
  selector: 'app-weather-station-selector',
  templateUrl: './weather-station-selector.component.html',
  styleUrls: ['./weather-station-selector.component.css'],
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    EChartsChartDirective,
    IconComponent,
    WorkspaceSlideoutComponent,
    WeatherSourceReadingsSlideoutComponent
  ]
})
export class WeatherStationSelectorComponent implements OnChanges, OnDestroy {
  private readonly stationLookup = inject(WeatherStationLookupService);
  private readonly focusMonitor = inject(FocusMonitor);
  private readonly injector = inject(Injector);
  readonly workflow = inject(PredictorWeatherWorkflowService);
  private lookupToken = 0;
  private verificationToken = 0;
  private destroyed = false;
  private previewFingerprint = '';
  private reviewedFingerprint: string | undefined;
  private readonly disabledState = signal(false);

  @ViewChild('selectorToggle') private readonly selectorToggle?: ElementRef<HTMLButtonElement>;
  @ViewChild('previewChart') private readonly previewChart?: ElementRef<HTMLElement>;
  @ViewChild('stationResults') private readonly stationResults?: ElementRef<HTMLElement>;

  @Input() selectedStationId: string | undefined;
  @Input() selectedStationName: string | undefined;
  @Input() initialSearch = '';
  @Input() contextKey = '';
  @Input() previewRange: WeatherMonthRange | undefined;
  @Input() previewDefinitions: readonly WeatherPredictorDefinition[] = [];
  @Input() disabled = false;
  @Output() stationSelected = new EventEmitter<WeatherStation>();

  readonly queryControl = new FormControl('', { nonNullable: true });
  private readonly querySnapshot = signal('');
  readonly query = this.querySnapshot.asReadonly();
  readonly locations = signal<readonly WeatherLocation[]>([]);
  readonly stations = signal<readonly WeatherStation[]>([]);
  readonly selectedLocation = signal<WeatherLocation | undefined>(undefined);
  readonly searchingLocations = signal(false);
  readonly locationSearchComplete = signal(false);
  readonly searchingStations = signal(false);
  readonly checkingCurrentStation = signal(false);
  readonly error = signal<string | undefined>(undefined);
  readonly currentStationUnavailable = signal(false);
  readonly selectorOpen = signal(false);
  readonly candidateStation = signal<WeatherStation | undefined>(undefined);
  private readonly previewResult = signal<WeatherStationSelectionResult | undefined>(undefined);
  readonly stationPreview = computed(() => this.previewResult()?.preview);
  readonly sourceInspection = signal<WeatherPreviewSourceInspection | undefined>(undefined);
  private readonly queryEnabledEffect = effect(() => {
    const disabled = this.disabledState() || this.searchingLocations() || this.searchingStations();
    untracked(() => disabled ? this.queryControl.disable({ emitEvent: false }) : this.queryControl.enable({ emitEvent: false }));
  });
  readonly previewChartOption = computed<V1EChartsOption | undefined>(() => {
    const preview = this.stationPreview();
    return preview ? buildStationPreviewChartOption(preview) : undefined;
  });
  readonly gapSummary = computed(() => {
    const count = this.stationPreview()?.warningMonths.length ?? 0;
    if (count === 0) return 'No weather source warnings for these months.';
    if (count === 1) return '1 month has a weather source warning.';
    return `${count} months have weather source warnings.`;
  });
  readonly warningMonthChoices = computed(() => {
    const preview = this.stationPreview();
    if (!preview) return [];
    return preview.warningMonths.map(month => {
      return {
        key: `${month.year}-${month.month}`,
        month,
        label: formatWeatherMonth(month)
      };
    });
  });

  constructor() {
    this.queryControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(value => this.querySnapshot.set(value));
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.disabledState.set(this.disabled);
    if (changes['contextKey'] && !changes['contextKey'].firstChange) {
      this.resetSelector();
      this.locations.set([]);
      this.stations.set([]);
      this.selectedLocation.set(undefined);
      this.queryControl.reset(this.initialSearch || '', { emitEvent: false });
      this.querySnapshot.set(this.queryControl.value);
      this.verificationToken++;
      this.checkingCurrentStation.set(false);
      this.currentStationUnavailable.set(false);
    } else if (changes['initialSearch'] && this.queryControl.pristine) {
      this.queryControl.setValue(this.initialSearch || '', { emitEvent: false });
      this.querySnapshot.set(this.queryControl.value);
    }
    const fingerprint = this.currentPreviewFingerprint();
    if (fingerprint !== this.previewFingerprint) {
      this.previewFingerprint = fingerprint;
      if (this.candidateStation()) {
        this.lookupToken++;
        this.workflow.reset();
        this.previewResult.set(undefined);
        this.sourceInspection.set(undefined);
        this.reviewedFingerprint = undefined;
      }
    }
    if (changes['selectedStationId'] || changes['contextKey']) void this.verifyCurrentStation();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.lookupToken++;
    this.verificationToken++;
    if (this.candidateStation()) this.workflow.reset();
  }

  setQuery(value: string): void { this.queryControl.setValue(value); this.queryControl.markAsDirty(); }

  openSelector(): void {
    if (!this.disabled) this.selectorOpen.set(true);
  }

  closeSelector(): void {
    this.resetSelector();
    afterNextRender(() => {
      if (!this.destroyed && this.selectorToggle) this.focusMonitor.focusVia(this.selectorToggle, 'program');
    }, { injector: this.injector });
  }

  private resetSelector(): void {
    this.lookupToken++;
    this.workflow.reset();
    this.searchingLocations.set(false);
    this.searchingStations.set(false);
    this.candidateStation.set(undefined);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.reviewedFingerprint = undefined;
    this.selectorOpen.set(false);
  }

  async search(): Promise<void> {
    const query = this.query().trim();
    if (!query || this.disabled) return;
    const token = ++this.lookupToken;
    this.searchingLocations.set(true);
    this.locationSearchComplete.set(false);
    this.error.set(undefined);
    this.locations.set([]);
    this.stations.set([]);
    this.selectedLocation.set(undefined);
    this.candidateStation.set(undefined);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.workflow.reset();
    try {
      const locations = await this.stationLookup.searchLocations(query);
      if (this.acceptLookup(token)) {
        this.locations.set(sortLocations(locations));
        this.locationSearchComplete.set(true);
      }
    } catch {
      if (this.acceptLookup(token)) this.error.set('Locations could not be loaded. Check the search and try again.');
    } finally {
      if (this.acceptLookup(token)) this.searchingLocations.set(false);
    }
  }

  async chooseLocation(location: WeatherLocation): Promise<void> {
    if (this.disabled) return;
    const token = ++this.lookupToken;
    this.selectedLocation.set(location);
    this.searchingStations.set(true);
    this.error.set(undefined);
    this.stations.set([]);
    this.candidateStation.set(undefined);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.workflow.reset();
    try {
      const stations = await this.stationLookup.findStations({
        latitude: Number(location.lat), longitude: Number(location.lon)
      });
      if (this.acceptLookup(token)) {
        this.stations.set([...stations].sort((first, second) => first.distanceFrom - second.distanceFrom));
      }
    } catch {
      if (this.acceptLookup(token)) this.error.set('Weather stations could not be loaded. Try this location again.');
    } finally {
      if (this.acceptLookup(token)) this.searchingStations.set(false);
    }
  }

  async selectStation(station: WeatherStation): Promise<void> {
    if (this.disabled) return;
    const range = this.previewRange;
    if (!range) {
      this.error.set('Enter a valid start and end month before selecting a station.');
      return;
    }
    if (this.previewDefinitions.length === 0) {
      this.error.set('Add at least one weather predictor before selecting a station.');
      return;
    }
    const token = ++this.lookupToken;
    const fingerprint = this.currentPreviewFingerprint();
    this.error.set(undefined);
    this.candidateStation.set(station);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.reviewedFingerprint = undefined;
    try {
      const result = await this.workflow.previewStationSelection(station, range, this.previewDefinitions);
      if (this.acceptLookup(token) && fingerprint === this.currentPreviewFingerprint()
        && this.candidateStation()?.ID === station.ID && result) {
        this.previewResult.set(result);
        this.reviewedFingerprint = fingerprint;
      }
    } catch {
      if (this.acceptLookup(token)) this.error.set('The station preview could not be loaded. Try again.');
    }
  }

  async retryStationPreview(): Promise<void> {
    const station = this.candidateStation();
    if (station) await this.selectStation(station);
  }

  changeStation(): void {
    if (!this.candidateStation()) return;
    this.lookupToken++;
    this.workflow.reset();
    this.candidateStation.set(undefined);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.reviewedFingerprint = undefined;
    this.error.set(undefined);
    afterNextRender(() => {
      if (!this.destroyed && this.stationResults) this.focusMonitor.focusVia(this.stationResults, 'program');
    }, { injector: this.injector });
  }

  confirmStation(): void {
    const station = this.candidateStation();
    if (!station || !this.stationPreview() || this.disabled
      || this.reviewedFingerprint !== this.currentPreviewFingerprint()) return;
    this.currentStationUnavailable.set(false);
    this.stationSelected.emit(station);
    this.closeSelector();
  }

  inspectPreviewPoint(event: V1EChartsPointClickEvent): void {
    const seriesIndex = event.seriesIndex;
    const dataIndex = event.dataIndex;
    if (seriesIndex === undefined || dataIndex === undefined
      || !Number.isInteger(seriesIndex) || !Number.isInteger(dataIndex)) return;
    this.openSourceInspection(seriesIndex, dataIndex);
  }

  inspectWarningMonth(month: WeatherMonth): void {
    const preview = this.stationPreview();
    if (!preview) return;
    for (let seriesIndex = 0; seriesIndex < preview.series.length; seriesIndex++) {
      const dataIndex = preview.series[seriesIndex].points
        .findIndex(point => point.warning && sameWeatherMonth(point.month, month));
      if (dataIndex >= 0) {
        this.openSourceInspection(seriesIndex, dataIndex);
        return;
      }
    }
  }

  closeSourceInspection(): void {
    this.sourceInspection.set(undefined);
    afterNextRender(() => {
      if (!this.destroyed && this.previewChart) this.focusMonitor.focusVia(this.previewChart, 'program');
    }, { injector: this.injector });
  }

  changeLocation(): void {
    if (this.disabled || this.searchingStations()) return;
    this.selectedLocation.set(undefined);
    this.stations.set([]);
    this.candidateStation.set(undefined);
    this.previewResult.set(undefined);
    this.sourceInspection.set(undefined);
    this.workflow.reset();
    this.error.set(undefined);
  }

  private async verifyCurrentStation(): Promise<void> {
    const stationId = this.selectedStationId;
    this.currentStationUnavailable.set(false);
    if (!stationId) return;
    const token = ++this.verificationToken;
    this.checkingCurrentStation.set(true);
    try {
      const station = await this.stationLookup.getStation(stationId);
      if (!this.destroyed && token === this.verificationToken) this.currentStationUnavailable.set(!station);
    } catch {
      if (!this.destroyed && token === this.verificationToken) this.currentStationUnavailable.set(true);
    } finally {
      if (!this.destroyed && token === this.verificationToken) this.checkingCurrentStation.set(false);
    }
  }

  private acceptLookup(token: number): boolean { return !this.destroyed && token === this.lookupToken; }
  private currentPreviewFingerprint(): string {
    return JSON.stringify([this.contextKey, this.previewRange, this.previewDefinitions]);
  }

  private openSourceInspection(seriesIndex: number, dataIndex: number): void {
    const result = this.previewResult();
    const station = this.candidateStation();
    const series = result?.preview.series[seriesIndex];
    const point = series?.points[dataIndex];
    if (!result || !station || !series || !point?.warning) return;
    const { year, month } = point.month;
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);
    this.sourceInspection.set({
      predictor: {
        name: series.name,
        weatherDataType: series.weatherDataType,
        weatherStationId: station.ID,
        weatherStationName: station.name
      },
      month: point.month,
      monthLabel: point.monthLabel,
      hourlyReadings: result.hourlyReadings.filter(reading => reading.time >= start && reading.time < end),
      gapHours: result.gapHours
    });
  }
}

export function buildStationPreviewChartOption(preview: WeatherStationSelectionPreview): V1EChartsOption {
  const pointCount = preview.series[0]?.points.length ?? 0;
  return {
    tooltip: { trigger: 'axis', formatter: formatStationPreviewTooltip },
    legend: { top: 0, left: 'center', type: 'scroll' },
    grid: { top: 58, right: 24, bottom: pointCount > 12 ? 72 : 38, left: 58, containLabel: true },
    xAxis: {
      type: 'time',
      axisLabel: { formatter: value => new Date(Number(value)).toLocaleDateString('en-US', { month: 'short', year: '2-digit' }) }
    },
    yAxis: { type: 'value', name: 'Monthly value' },
    dataZoom: pointCount > 12
      ? [{ type: 'inside', start: 0, end: 100 }, { type: 'slider', start: 0, end: 100, bottom: 14, height: 24 }]
      : [],
    series: [
      ...preview.series.map(series => ({
        name: `${series.name} (${series.unit})`,
        type: 'line',
        showSymbol: true,
        symbol: 'circle',
        symbolSize: 7,
        connectNulls: false,
        data: series.points.map(point => ({
          name: point.monthLabel,
          value: [Date.UTC(point.month.year, point.month.month - 1, 1), Number.isFinite(point.amount) ? point.amount : null],
          warning: point.warning,
          cursor: point.warning ? 'pointer' : 'default',
          symbol: point.warning ? 'emptyCircle' : 'circle',
          symbolSize: point.warning ? 11 : 7,
          itemStyle: point.warning ? { color: 'var(--v1-warning)', borderWidth: 2 } : undefined
        }))
      })),
      {
        name: 'Weather source warnings',
        type: 'scatter',
        symbol: 'emptyCircle',
        symbolSize: 11,
        itemStyle: { color: 'var(--v1-warning)', borderWidth: 2 },
        silent: true,
        tooltip: { show: false },
        data: []
      }
    ]
  } as V1EChartsOption;
}

export function formatStationPreviewTooltip(params: unknown): string {
  const entries = (Array.isArray(params) ? params : [params])
    .map(stationPreviewTooltipEntry)
    .filter((entry): entry is {
      monthLabel: string;
      seriesName: string;
      marker: string;
      value: number | null;
      warning: boolean;
    } => !!entry);
  if (entries.length === 0) return '';
  const rows = entries.map(entry => {
    const value = entry.value === null ? 'Missing' : formatOneDecimal(entry.value);
    const warning = entry.warning ? ' · weather source warning' : '';
    return `<div>${entry.marker}${escapeHtml(entry.seriesName)}: ${escapeHtml(value + warning)}</div>`;
  }).join('');
  return `<div>${escapeHtml(entries[0].monthLabel)}</div>${rows}`;
}

function sortLocations(locations: readonly WeatherLocation[]): WeatherLocation[] {
  return [...locations].sort((first, second) => {
    const firstUs = first.display_name.includes('United States') ? 0 : 1;
    const secondUs = second.display_name.includes('United States') ? 0 : 1;
    return firstUs - secondUs || first.display_name.localeCompare(second.display_name);
  });
}

function stationPreviewTooltipEntry(param: unknown): {
  monthLabel: string;
  seriesName: string;
  marker: string;
  value: number | null;
  warning: boolean;
} | undefined {
  if (typeof param !== 'object' || param === null || !('value' in param)) return undefined;
  const value = (param as { value?: unknown }).value;
  if (!Array.isArray(value) || value.length < 2) return undefined;
  const data = (param as { data?: unknown }).data;
  const warning = typeof data === 'object' && data !== null && 'warning' in data && data.warning === true;
  return {
    monthLabel: String((param as { name?: unknown }).name ?? ''),
    seriesName: String((param as { seriesName?: unknown }).seriesName ?? ''),
    marker: String((param as { marker?: unknown }).marker ?? ''),
    value: typeof value[1] === 'number' && Number.isFinite(value[1]) ? value[1] : null,
    warning
  };
}

function sameWeatherMonth(first: WeatherMonth, second: WeatherMonth): boolean {
  return first.year === second.year && first.month === second.month;
}

function formatOneDecimal(value: number): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character] ?? character);
}
