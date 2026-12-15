import { Component, Directive, EventEmitter, Input, Output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { HourlyWeatherReading } from '@platform/weather/hourly-weather-data.models';
import { WeatherStationLookupService } from '@platform/weather/weather-station-lookup.service';
import {
  EChartsChartDirective,
  V1EChartsOption,
  V1EChartsPointClickEvent
} from '@app/v1/shared/charts/echarts-chart.directive';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { PredictorWeatherWorkflowState, WeatherStationSelectionPreview } from '../../models';
import { PredictorWeatherWorkflowService, WeatherStationSelectionResult } from '../../predictor-weather-workflow.service';
import { WeatherSourceReadingsSlideoutComponent } from '../weather-source-readings/weather-source-readings-slideout.component';
import {
  WeatherStationSelectorComponent,
  buildStationPreviewChartOption,
  formatStationPreviewTooltip
} from './weather-station-selector.component';

describe('WeatherStationSelectorComponent', () => {
  it('hydrates search silently and preserves a typed query when suggestions refresh', () => {
    configureTestingModule({ imports: [WeatherStationSelectorComponent], providers: [
      { provide: WeatherStationLookupService, useValue: { getStation: vi.fn(), searchLocations: vi.fn(), findStations: vi.fn() } }, workflowProvider()
    ] });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('initialSearch', 'Oak Ridge'); fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.query()).toBe('Oak Ridge'); expect(component.queryControl.pristine).toBe(true);
    component.setQuery('Knoxville');
    fixture.componentRef.setInput('initialSearch', 'Nashville'); fixture.detectChanges();
    expect(component.query()).toBe('Knoxville');
    expect(TestBed.inject(WeatherStationLookupService).searchLocations).not.toHaveBeenCalled();
  });

  it('rejects a station preview when its definitions change before completion', async () => {
    let complete!: (preview: any) => void;
    const prepare = vi.fn(() => new Promise(resolve => { complete = resolve; }));
    configureTestingModule({ imports: [WeatherStationSelectorComponent], providers: [
      { provide: WeatherStationLookupService, useValue: { getStation: vi.fn(), searchLocations: vi.fn(), findStations: vi.fn() } }, workflowProvider(prepare)
    ] });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('previewRange', { start: { year: 2026, month: 1 }, end: { year: 2026, month: 2 } });
    fixture.componentRef.setInput('previewDefinitions', [{ weatherDataType: 'HDD', name: 'Heating', baseTemperature: 60 }]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const selected = vi.fn(); component.stationSelected.subscribe(selected);
    const station = { ID: 'station-a', name: 'Station A' } as any;
    const pending = component.selectStation(station);
    fixture.componentRef.setInput('previewDefinitions', [{ weatherDataType: 'CDD', name: 'Cooling', baseTemperature: 65 }]); fixture.detectChanges();
    complete(stationPreview(station, 0)); await pending;
    component.confirmStation();
    expect(component.stationPreview()).toBeUndefined(); expect(selected).not.toHaveBeenCalled();
  });

  it('does not let station verification cancel a location search and ignores a response after destruction', async () => {
    let verify!: (station: any) => void;
    let locate!: (locations: any[]) => void;
    configureTestingModule({ imports: [WeatherStationSelectorComponent], providers: [
      { provide: WeatherStationLookupService, useValue: {
        getStation: vi.fn(() => new Promise(resolve => { verify = resolve; })),
        searchLocations: vi.fn(() => new Promise(resolve => { locate = resolve; })), findStations: vi.fn()
      } }, workflowProvider()
    ] });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('selectedStationId', 'station-a'); fixture.detectChanges();
    const component = fixture.componentInstance; component.setQuery('Oak Ridge');
    const searching = component.search(); verify({ ID: 'station-a' }); await Promise.resolve();
    locate([{ place_id: 1, display_name: 'Oak Ridge' }]); await searching;
    expect(component.locations()).toHaveLength(1);
    component.setQuery('Knoxville'); const late = component.search(); fixture.destroy();
    locate([{ place_id: 2, display_name: 'Knoxville' }]); await late;
    expect(component.locations()).toHaveLength(0);
  });

  it('opens station selection in a slideout and hides other locations after one is chosen', async () => {
    const location = { place_id: 1, display_name: 'Oak Ridge, TN, United States', addresstype: 'city', lat: '36', lon: '-84' };
    const secondLocation = { place_id: 2, display_name: 'Oak Ridge, NC, United States', addresstype: 'village', lat: '36.1', lon: '-80' };
    const station = { ID: 'station-a', name: 'Oak Ridge', distanceFrom: 2, ratingPercent: 98 };
    const january = { time: new Date(2026, 0, 3), dry_bulb_temp: 50 };
    const february = { time: new Date(2026, 1, 1), dry_bulb_temp: 45 };
    const previewStationSelection = vi.fn(async () => ({
      preview: stationPreview(station as any, 2), hourlyReadings: [january, february], gapHours: 24
    }));
    configureTestingModule({
      imports: [WeatherStationSelectorComponent],
      providers: [
        { provide: WeatherStationLookupService, useValue: {
          searchLocations: vi.fn(async () => [location, secondLocation]), findStations: vi.fn(async () => [station]), getStation: vi.fn()
        } },
        workflowProvider(previewStationSelection)
      ]
    });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('previewRange', { start: { year: 2026, month: 1 }, end: { year: 2026, month: 2 } });
    fixture.componentRef.setInput('previewDefinitions', [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]);
    const selected = vi.fn();
    fixture.componentInstance.stationSelected.subscribe(selected);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-workspace-slideout')).toBeNull();
    fixture.componentInstance.openSelector();
    fixture.componentInstance.setQuery('Oak Ridge');
    await fixture.componentInstance.search();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[aria-label="Location results"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain(secondLocation.display_name);

    await fixture.componentInstance.chooseLocation(location);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[aria-label="Location results"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain(secondLocation.display_name);
    expect(fixture.nativeElement.querySelector('[aria-label="Weather station results"]')).not.toBeNull();
    const icons = fixture.debugElement.queryAll(By.directive(IconComponent)).map(element => element.componentInstance.name);
    expect(icons).toContain('location');
    expect(icons).toContain('cloudRain');

    await fixture.componentInstance.selectStation(station as any);
    fixture.detectChanges();

    expect(fixture.componentInstance.locations()).toEqual([secondLocation, location]);
    expect(fixture.componentInstance.stations()).toEqual([station]);
    expect(previewStationSelection).toHaveBeenCalled();
    expect(selected).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[aria-label="Weather station results"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('2 months have weather source warnings.');
    expect(fixture.nativeElement.querySelector('[role="img"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Inspect hourly source readings');

    const chart = fixture.debugElement.query(By.directive(EChartsStubDirective)).injector.get(EChartsStubDirective);
    const option = fixture.componentInstance.previewChartOption() as unknown as { series: Array<{ name: string }> };
    expect(option.series.at(-1)?.name).toBe('Weather source warnings');

    chart.chartPointClicked.emit({ componentType: 'series', seriesIndex: 0, dataIndex: 0 });
    fixture.detectChanges();

    const sourceReadings = fixture.debugElement.query(By.directive(WeatherSourceReadingsSlideoutStubComponent));
    expect(sourceReadings).not.toBeNull();
    expect(sourceReadings.componentInstance.embedded).toBe(true);
    expect(sourceReadings.componentInstance.month).toEqual({ year: 2026, month: 1 });
    expect(sourceReadings.componentInstance.hourlyReadings).toEqual([january]);
    expect(sourceReadings.componentInstance.sourceGapHours).toBe(24);
    expect(sourceReadings.componentInstance.predictor).toEqual(expect.objectContaining({
      name: 'HDD 60', weatherDataType: 'HDD', weatherStationId: 'station-a'
    }));
    expect(fixture.nativeElement.querySelectorAll('app-workspace-slideout')).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('Hourly source detail');
    expect(fixture.nativeElement.textContent).toContain('Jan 2026 · HDD 60');
    const backToPreview = (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.weather-station-selector__source-detail-heading button')!;
    backToPreview.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-weather-source-readings-slideout')).toBeNull();
    expect(fixture.nativeElement.querySelector('.weather-station-selector__preview-chart')).not.toBeNull();

    const inspectMonth = (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.weather-station-selector__gap-actions button')!;
    inspectMonth.click();
    fixture.detectChanges();
    const keyboardSourceReadings = fixture.debugElement.query(By.directive(WeatherSourceReadingsSlideoutStubComponent));
    expect(keyboardSourceReadings.componentInstance.month).toEqual({ year: 2026, month: 1 });
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.weather-station-selector__source-detail-heading button')!
      .click();
    fixture.detectChanges();

    fixture.componentInstance.confirmStation();
    fixture.detectChanges();

    expect(selected).toHaveBeenCalledWith(station);
    expect(fixture.componentInstance.selectorOpen()).toBe(false);
  });

  it('announces preview phases and lets users cancel without accepting a late result', async () => {
    const location = { place_id: 1, display_name: 'Oak Ridge', addresstype: 'city', lat: '36', lon: '-84' };
    const station = stationPreview({ ID: 'station-a', name: 'Oak Ridge', distanceFrom: 2, ratingPercent: 98 }, 1).station;
    const state = signal<PredictorWeatherWorkflowState>({ status: 'idle', message: '' });
    let resolve!: (result: WeatherStationSelectionResult) => void;
    const previewStationSelection = vi.fn(() => {
      state.set({ status: 'loading', message: 'Loading hourly weather data for this station…' });
      return new Promise<WeatherStationSelectionResult>(done => { resolve = done; });
    });
    const provider = workflowProvider(previewStationSelection, state);
    configureTestingModule({ imports: [WeatherStationSelectorComponent], providers: [
      { provide: WeatherStationLookupService, useValue: { findStations: vi.fn(async () => [station]) } }, provider
    ] });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('previewRange', stationPreview(station, 1).range);
    fixture.componentRef.setInput('previewDefinitions', [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.openSelector();
    await component.chooseLocation(location);
    const pending = component.selectStation(station);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const status = () => root.querySelector('.weather-station-selector__preview [role="status"]')?.textContent;
    expect(status()).toContain('Loading hourly weather data');
    state.set({ status: 'calculating', message: 'Calculating monthly weather values…' });
    fixture.detectChanges();
    expect(status()).toContain('Calculating monthly weather values');

    const cancel = root.querySelector<HTMLButtonElement>('.weather-station-selector__chosen-station button')!;
    expect(cancel.textContent).toContain('Cancel preview');
    expect(cancel.disabled).toBe(false);
    provider.useValue.reset.mockClear();
    cancel.click();
    resolve({ preview: stationPreview(station, 1), hourlyReadings: [], gapHours: 48 });
    await pending;
    fixture.detectChanges();
    expect(provider.useValue.reset).toHaveBeenCalledOnce();
    expect(root.querySelector('[aria-label="Weather station results"]')).not.toBeNull();
    expect(root.querySelector('.weather-station-selector__preview-chart')).toBeNull();
  });

  it('lets the user return to the location list before selecting a station', async () => {
    const location = { place_id: 1, display_name: 'Oak Ridge, TN, United States', addresstype: 'city', lat: '36', lon: '-84' };
    configureTestingModule({
      imports: [WeatherStationSelectorComponent],
      providers: [
        { provide: WeatherStationLookupService, useValue: {
          searchLocations: vi.fn(async () => [location]), findStations: vi.fn(async () => []), getStation: vi.fn()
        } },
        workflowProvider()
      ]
    });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.detectChanges();
    fixture.componentInstance.openSelector();
    fixture.componentInstance.setQuery('Oak Ridge');
    await fixture.componentInstance.search();
    await fixture.componentInstance.chooseLocation(location);
    fixture.componentInstance.changeLocation();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedLocation()).toBeUndefined();
    expect(fixture.nativeElement.querySelector('[aria-label="Location results"]')).not.toBeNull();
  });

  it('keeps a successfully verified saved station available', async () => {
    const station = { ID: 'station-a', name: 'Oak Ridge', distanceFrom: 0, ratingPercent: 99 };
    configureTestingModule({
      imports: [WeatherStationSelectorComponent],
      providers: [
        { provide: WeatherStationLookupService, useValue: {
          searchLocations: vi.fn(), findStations: vi.fn(), getStation: vi.fn(async () => station)
        } },
        workflowProvider()
      ]
    });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('selectedStationId', station.ID);
    fixture.componentRef.setInput('selectedStationName', station.name);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.currentStationUnavailable()).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('saved station is unavailable');
  });

  it('rounds monthly hover values to one decimal place and labels warning points', () => {
    const tooltip = formatStationPreviewTooltip({
      name: 'Jan 2026',
      seriesName: 'HDD 60 (days)',
      marker: '<span></span>',
      value: [Date.UTC(2026, 0, 1), 12.345],
      data: { warning: true }
    });

    expect(tooltip).toContain('HDD 60 (days): 12.3 · weather source warning');
    expect(tooltip).not.toContain('12.345');
  });

  it('ignores clicks on monthly points without source warnings', async () => {
    const preview = stationPreview({ ID: 'station-a', name: 'Oak Ridge' } as any, 0);
    const option = buildStationPreviewChartOption(preview) as unknown as { series: Array<{ name: string }> };
    expect(option.series.at(-1)?.name).toBe('Weather source warnings');

    configureTestingModule({
      imports: [WeatherStationSelectorComponent],
      providers: [
        { provide: WeatherStationLookupService, useValue: {
          searchLocations: vi.fn(), findStations: vi.fn(), getStation: vi.fn()
        } },
        workflowProvider(vi.fn(async () => ({ preview, hourlyReadings: [], gapHours: 48 })))
      ]
    });
    const fixture = TestBed.createComponent(WeatherStationSelectorComponent);
    fixture.componentRef.setInput('previewRange', preview.range);
    fixture.componentRef.setInput('previewDefinitions', [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]);
    fixture.detectChanges();
    await fixture.componentInstance.selectStation(preview.station);
    fixture.componentInstance.inspectPreviewPoint({ componentType: 'series', seriesIndex: 0, dataIndex: 0 });

    expect(fixture.componentInstance.sourceInspection()).toBeUndefined();
  });
});

@Directive({ selector: '[appV1ECharts]', standalone: true })
class EChartsStubDirective {
  @Input('appV1ECharts') option?: V1EChartsOption;
  @Output() readonly chartPointClicked = new EventEmitter<V1EChartsPointClickEvent>();
}

@Component({
  selector: 'app-weather-source-readings-slideout',
  template: '',
  standalone: true
})
class WeatherSourceReadingsSlideoutStubComponent {
  @Input({ required: true }) predictor!: unknown;
  @Input({ required: true }) month!: unknown;
  @Input({ required: true }) monthLabel = '';
  @Input() embedded = false;
  @Input() hourlyReadings?: readonly HourlyWeatherReading[];
  @Input() sourceGapHours?: number | null;
  @Output() readonly closed = new EventEmitter<void>();
}

function configureTestingModule(config: Parameters<typeof TestBed.configureTestingModule>[0]): void {
  TestBed.configureTestingModule(config);
  TestBed.overrideComponent(WeatherStationSelectorComponent, {
    remove: { imports: [EChartsChartDirective, WeatherSourceReadingsSlideoutComponent] },
    add: { imports: [EChartsStubDirective, WeatherSourceReadingsSlideoutStubComponent] }
  });
}

function workflowProvider(previewStationSelection = vi.fn(), state = signal<PredictorWeatherWorkflowState>({ status: 'idle', message: '' })) {
  return {
    provide: PredictorWeatherWorkflowService,
    useValue: {
      state,
      busy: signal(false),
      previewStationSelection,
      reset: vi.fn()
    }
  };
}

function stationPreview(station: any, warningCount: number): WeatherStationSelectionPreview {
  const points = [1, 2].map(month => ({
    month: { year: 2026, month }, monthLabel: month === 1 ? 'Jan 2026' : 'Feb 2026', amount: month * 10, warning: month <= warningCount
  }));
  return {
    station,
    range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 2 } },
    series: [{ key: 'hdd', name: 'HDD 60', weatherDataType: 'HDD', unit: 'days', points }],
    warningMonths: points.filter(point => point.warning).map(point => point.month)
  };
}
