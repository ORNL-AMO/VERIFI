import { Directive, Input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { EChartsChartDirective, V1EChartsOption } from '@app/v1/shared/charts/echarts-chart.directive';
import {
  WeatherSourceReadingsSlideoutComponent,
  buildWeatherSourceReadingChart,
  buildWeatherSourceReadingChartOption,
  formatSourceReadingTooltip
} from './weather-source-readings-slideout.component';

describe('WeatherSourceReadingsSlideoutComponent', () => {
  it('maps the predictor source metric and identifies gaps longer than 12 hours', () => {
    const chart = buildWeatherSourceReadingChart(
      predictor('HDD'),
      { year: 2026, month: 1 },
      [
        reading('2026-01-01T00:00:00', { dry_bulb_temp: 40 }),
        reading('2026-01-01T01:00:00', { dry_bulb_temp: 41 }),
        reading('2026-01-02T02:00:00', { dry_bulb_temp: 42 })
      ]
    );

    expect(chart.sourceLabel).toBe('Dry bulb temperature');
    expect(chart.unit).toBe('°F');
    expect(chart.points.map(point => point.value)).toEqual([40, 41, 42]);
    expect(chart.gaps).toHaveLength(2);
    expect(chart.missingValueCount).toBe(0);
  });

  it('shows missing values for the source used by the selected predictor', () => {
    const chart = buildWeatherSourceReadingChart(
      predictor('relativeHumidity'),
      { year: 2026, month: 1 },
      [
        reading('2026-01-01T00:00:00', { dry_bulb_temp: 40, humidity: 45 }),
        reading('2026-01-01T01:00:00', { dry_bulb_temp: 41, humidity: undefined })
      ]
    );

    expect(chart.sourceLabel).toBe('Relative humidity');
    expect(chart.unit).toBe('%');
    expect(chart.points.map(point => point.value)).toEqual([45, null]);
    expect(chart.missingValueCount).toBe(1);
  });

  it('does not count a full-month gap when no timestamp has a usable calculation reading', () => {
    const chart = buildWeatherSourceReadingChart(predictor('HDD'), { year: 2026, month: 1 }, [
      reading('2026-01-03T00:00:00', {}), reading('2026-01-05T00:00:00', {})
    ], 48);
    expect(chart.points.map(point => point.value)).toEqual([null, null]);
    expect(chart.missingValueCount).toBe(2);
    expect(chart.gaps).toEqual([]);
  });

  it('projects the custom cutoff and off state without changing the source points', () => {
    const hourly = [
      reading('2026-01-01T00:00:00', { dry_bulb_temp: 40, humidity: 45 }),
      reading('2026-01-02T00:00:00', { dry_bulb_temp: 41, humidity: undefined })
    ];
    const month = { year: 2026, month: 1 };
    const series = predictor('relativeHumidity');
    const below = buildWeatherSourceReadingChart(series, month, hourly, 23);
    const at = buildWeatherSourceReadingChart(series, month, hourly, 24);
    const off = buildWeatherSourceReadingChart(series, month, hourly, null);
    expect(below.gaps).toHaveLength(2);
    expect(at.gaps).toHaveLength(1);
    expect(off.gaps).toEqual([]);
    expect(off.points).toEqual(below.points);
    expect(off.missingValueCount).toBe(1);
  });

  it('extends the chart through the end of the month for a trailing source-data gap', () => {
    const chart = buildWeatherSourceReadingChart(
      predictor('CDD'),
      { year: 2026, month: 9 },
      [
        reading('2026-09-01T00:00:00', { dry_bulb_temp: 74 }),
        reading('2026-09-05T06:00:00', { dry_bulb_temp: 69 })
      ]
    );
    const option = buildWeatherSourceReadingChartOption(chart) as unknown as {
      xAxis: { max: number };
      series: Array<{ markArea: { data: Array<Array<{ xAxis: number }>> } }>;
    };
    const monthEnd = new Date(2026, 9, 1).getTime();

    expect(chart.gaps.at(-1)?.end.getTime()).toBe(monthEnd);
    expect(option.xAxis.max).toBe(monthEnd);
    expect(option.series[0].markArea.data.at(-1)).toEqual([
      { xAxis: new Date('2026-09-05T06:00:00').getTime() },
      { xAxis: monthEnd }
    ]);
  });

  it('rounds hourly hover values to one decimal place', () => {
    const tooltip = formatSourceReadingTooltip({
      seriesName: 'Dry bulb temperature (°F)',
      marker: '<span></span>',
      value: [new Date(2026, 8, 5, 6).getTime(), 69.456]
    });

    expect(tooltip).toContain('Dry bulb temperature (°F): 69.5');
    expect(tooltip).not.toContain('69.456');
  });

  it('loads the selected station month and renders the accessible time chart', async () => {
    const account = signal({ weatherGapSettings: { enabled: true, thresholdHours: 12 } });
    TestBed.configureTestingModule({
      providers: [{ provide: AccountWorkspaceStore, useValue: { account, selectedFacility: () => undefined } }]
    });
    const load = vi.fn(() => of([
      reading('2026-01-01T00:00:00', { dry_bulb_temp: 40 }),
      reading('2026-01-02T02:00:00', { dry_bulb_temp: 42 })
    ]));
    const fixture = setup(load);
    fixture.componentRef.setInput('predictor', predictor('HDD'));
    fixture.componentRef.setInput('month', { year: 2026, month: 1 });
    fixture.componentRef.setInput('monthLabel', 'Jan 2026');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(load).toHaveBeenCalledWith({
      stationId: 'station-a',
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } }
    });
    expect(fixture.nativeElement.querySelector('[role="img"]')).not.toBeNull();
    const warning = fixture.nativeElement.querySelector('.v1-alert--warning');
    expect(normalizedText(warning)).toBe('Some weather data needed to calculate this predictor is missing. Found 2 gaps longer than 12 hours.');
    expect(fixture.nativeElement.querySelector('caption').textContent).toContain('HDD 55 source readings for Jan 2026');
    const gapDetails = fixture.nativeElement.querySelectorAll('.weather-source-readings__gap-list li');
    expect(gapDetails).toHaveLength(2);
    expect(normalizedText(gapDetails[0])).toContain('Missing data from Jan 1, 2026, 12:00 AM to Jan 2, 2026, 2:00 AM.');
    expect(normalizedText(gapDetails[1])).toContain('Missing data from Jan 2, 2026, 2:00 AM to Feb 1, 2026, 12:00 AM.');

    account.set({ weatherGapSettings: { enabled: false, thresholdHours: 12 } });
    fixture.detectChanges();
    const status = fixture.nativeElement.querySelector('.v1-alert--info');
    expect(normalizedText(status)).toBe('No missing weather data was detected by the enabled checks.');
    expect(fixture.nativeElement.querySelector('.weather-source-readings__gap-list')).toBeNull();
    expect(fixture.nativeElement.querySelector('.v1-alert--warning')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="img"]')).not.toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    { enabled: true, gap: false, missing: 1, warning: true },
    { enabled: true, gap: true, missing: 2, warning: true, detail: ' Found 1 gap longer than 48 hours.' },
    { enabled: true, gap: false, missing: 0, warning: false },
    { enabled: false, gap: true, missing: 1, warning: true }
  ])('only adds gap counts when gaps exceed the configured cutoff (gap=$gap, missing=$missing, enabled=$enabled)', ({
    enabled, gap, missing, warning, detail = ''
  }) => {
    TestBed.configureTestingModule({
      providers: [{
        provide: AccountWorkspaceStore, useValue: {
          account: () => ({ weatherGapSettings: { enabled, thresholdHours: 48 } }),
          selectedFacility: () => undefined
        }
      }]
    });
    const fixture = setup(vi.fn());
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('predictor', predictor('relativeHumidity'));
    fixture.componentRef.setInput('month', { year: 2026, month: 1 });
    fixture.componentRef.setInput('monthLabel', 'Jan 2026');
    fixture.componentRef.setInput('hourlyReadings', Array.from({ length: 31 }, (_, index) => ({
      time: new Date(2026, 0, index + 1), dry_bulb_temp: 40, humidity: index < missing ? undefined : 45
    })).filter((_, index) => !gap || (index !== 9 && index !== 10)));
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector(warning ? '.v1-alert--warning' : '.v1-alert--info');
    expect(normalizedText(alert)).toBe(warning
      ? `Some weather data needed to calculate this predictor is missing.${detail}`
      : 'No missing weather data was detected.');
  });

  it('renders the source detail inline without opening another slideout', async () => {
    const fixture = setup(vi.fn(() => of([
      reading('2026-01-01T00:00:00', { dry_bulb_temp: 40 })
    ])));
    fixture.componentRef.setInput('embedded', true);
    fixture.componentRef.setInput('predictor', predictor('HDD'));
    fixture.componentRef.setInput('month', { year: 2026, month: 1 });
    fixture.componentRef.setInput('monthLabel', 'Jan 2026');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-workspace-slideout')).toBeNull();
    expect(fixture.nativeElement.querySelector('.weather-source-readings')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role="img"]')).not.toBeNull();
  });

  it('shows a retry action when source readings cannot be loaded', async () => {
    const load = vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([reading('2026-01-01T00:00:00', { dry_bulb_temp: 40 })]));
    const fixture = setup(load);
    fixture.componentRef.setInput('predictor', predictor('HDD'));
    fixture.componentRef.setInput('month', { year: 2026, month: 1 });
    fixture.componentRef.setInput('monthLabel', 'Jan 2026');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('could not be loaded');
    const root = fixture.nativeElement as HTMLElement;
    const retry = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('Try again'))!;
    retry.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(load).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[role="img"]')).not.toBeNull();
  });

  it.each([true, false])('warns when no hourly readings are available with gap warnings enabled=%s', async enabled => {
    TestBed.configureTestingModule({
      providers: [{
        provide: AccountWorkspaceStore, useValue: {
          account: () => ({ weatherGapSettings: { enabled, thresholdHours: 12 } }),
          selectedFacility: () => undefined
        }
      }]
    });
    const fixture = setup(vi.fn(() => of([])));
    fixture.componentRef.setInput('predictor', predictor('HDD'));
    fixture.componentRef.setInput('month', { year: 2026, month: 1 });
    fixture.componentRef.setInput('monthLabel', 'Jan 2026');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const warning = fixture.nativeElement.querySelector('.v1-alert--warning');
    expect(warning?.textContent).toContain('No hourly source readings are available');
    expect(fixture.nativeElement.querySelector('.weather-source-readings__gap-list')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role="img"]')).toBeNull();
  });
});

@Directive({ selector: '[appV1ECharts]', standalone: true })
class EChartsStubDirective {
  @Input('appV1ECharts') option?: V1EChartsOption;
}

function setup(load: ReturnType<typeof vi.fn>) {
  TestBed.configureTestingModule({
    imports: [WeatherSourceReadingsSlideoutComponent],
    providers: [{ provide: HourlyWeatherDataService, useValue: { load } }]
  });
  TestBed.overrideComponent(WeatherSourceReadingsSlideoutComponent, {
    remove: { imports: [EChartsChartDirective] },
    add: { imports: [EChartsStubDirective] }
  });
  return TestBed.createComponent(WeatherSourceReadingsSlideoutComponent);
}

function predictor(weatherDataType: IdbPredictor['weatherDataType']): IdbPredictor {
  return {
    guid: 'predictor-a', name: 'HDD 55', predictorType: 'Weather', weatherDataType,
    weatherStationId: 'station-a', weatherStationName: 'Station A'
  } as IdbPredictor;
}

function reading(time: string, values: Record<string, number | undefined>) {
  return { time: new Date(time), ...values };
}

function normalizedText(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}
