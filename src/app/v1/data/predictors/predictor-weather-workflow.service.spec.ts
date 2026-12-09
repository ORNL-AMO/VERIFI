import { WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WeatherStation } from '@data/models/degreeDays';
import { IdbPredictor, getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { Observable, Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { WeatherPredictorActionsService } from './weather-predictor-actions.service';
import { PredictorWeatherWorkflowService } from './predictor-weather-workflow.service';

const actions = {
  createWeatherPredictors: vi.fn(async () => undefined),
  applyWeatherMaintenance: vi.fn(async () => undefined),
  applyWeatherSettings: vi.fn(async () => undefined),
  applyWeatherStationGroup: vi.fn(async () => undefined)
};

describe('PredictorWeatherWorkflowService', () => {

  beforeEach(() => vi.clearAllMocks());

  it('builds and commits a reviewed multi-type generation preview', async () => {
    const service = createService(of([hourlyReading()]));
    const preview = await service.previewGeneration({
      production: false,
      station: { ID: 'station-a', name: 'Oak Ridge' } as any,
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      definitions: [
        { weatherDataType: 'HDD', name: 'HDD', baseTemperature: 60 },
        { weatherDataType: 'relativeHumidity', name: 'Humidity' }
      ]
    });

    expect(preview?.predictors).toHaveLength(2);
    expect(preview?.readings).toHaveLength(2);
    expect(preview?.workspaceRevision).toBe(7);
    await service.commitGeneration(preview!);
    expect(actions.createWeatherPredictors).toHaveBeenCalledWith(preview);
    expect(service.state().status).toBe('idle');
  });

  it('cancels an in-flight weather request without producing a preview', async () => {
    const response = new Subject<any[]>();
    const service = createService(response);
    const result = service.previewGeneration({
      production: false,
      station: { ID: 'station-a', name: 'Oak Ridge' } as any,
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      definitions: [{ weatherDataType: 'HDD', name: 'HDD', baseTemperature: 60 }]
    });

    service.cancel();

    await expect(result).resolves.toBeUndefined();
    expect(service.state().status).toBe('cancelled');
  });

  it('yields the calculation status to the UI and allows cancellation before preparing the preview', async () => {
    const service = createService(of([hourlyReading()]));
    const pending = service.previewStationSelection(
      { ID: 'station-a', name: 'Oak Ridge' } as any,
      { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]
    );

    await Promise.resolve();
    expect(service.state()).toMatchObject({ status: 'calculating', message: expect.stringContaining('Calculating monthly') });
    await Promise.resolve();
    expect(service.state().status).toBe('calculating');
    service.cancel();
    await expect(pending).resolves.toBeUndefined();
    expect(service.state().status).toBe('cancelled');
  });

  it('cancels a multi-month station preview after its first calculation batch', async () => {
    vi.useFakeTimers();
    try {
      const service = createService(of([hourlyReading()]));
      const pending = service.previewStationSelection(
        { ID: 'station-a', name: 'Oak Ridge' } as any,
        { start: { year: 2024, month: 1 }, end: { year: 2026, month: 1 } },
        [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]
      );

      await Promise.resolve();
      await vi.advanceTimersToNextTimerAsync();
      expect(service.state().status).toBe('calculating');

      service.cancel();
      await expect(pending).resolves.toBeUndefined();
      expect(service.state().status).toBe('cancelled');
    } finally {
      vi.useRealTimers();
    }
  });

  it('completes every calculation batch without saving the station', async () => {
    const hourly = [hourlyReading()];
    const service = createService(of(hourly));
    const result = await service.previewStationSelection(
      { ID: 'station-a', name: 'Oak Ridge' } as any,
      { start: { year: 2025, month: 6 }, end: { year: 2026, month: 1 } },
      [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]
    );

    expect(result?.preview.series).toEqual([
      expect.objectContaining({ name: 'HDD 60', unit: 'days' })
    ]);
    expect(result?.preview.series[0].points.map(point => [point.month, point.warning])).toEqual(
      [6, 7, 8, 9, 10, 11, 12].map(month => [{ year: 2025, month }, true])
        .concat([[{ year: 2026, month: 1 }, true]])
    );
    expect(result?.hourlyReadings).toBe(hourly);
    expect(result?.gapHours).toBe(service.gapHours());
    expect(service.state().status).toBe('preview-ready');
    expect(actions.applyWeatherStationGroup).not.toHaveBeenCalled();
  });

  it('uses the requested source cutoff for all predictors when calculation crosses a month boundary', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 0, 31, 23, 59));
      const service = createService(of([hourlyReading()]));
      const start = { year: 2025, month: 8 };
      const end = { year: 2026, month: 2 };
      const pending = service.previewStationSelection(
        { ID: 'station-a', name: 'Oak Ridge' } as any,
        { start, end },
        [
          { weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 },
          { weatherDataType: 'relativeHumidity', name: 'Humidity' }
        ]
      );
      expect(TestBed.inject(HourlyWeatherDataService).load).toHaveBeenCalledWith({
        stationId: 'station-a', range: { start, end: { year: 2026, month: 1 } }
      });

      await vi.advanceTimersToNextTimerAsync();
      expect(service.state().status).toBe('calculating');
      vi.setSystemTime(new Date(2026, 1, 1, 0, 1));
      await vi.runAllTimersAsync();

      const result = await pending;
      expect(result?.preview.series.map(series => series.points.at(-1))).toEqual([
        expect.objectContaining({ month: end, amount: 0, warning: false }),
        expect.objectContaining({ month: end, amount: 0, warning: false })
      ]);
      expect(result?.preview.warningMonths).not.toContainEqual(end);
    } finally {
      vi.useRealTimers();
    }
  });

  it('calculates a station month for each included predictor', async () => {
    const hourlyReadings = [hourlyReading()];
    const service = createService(of(hourlyReadings));
    const result = await service.calculateStationMonth([{
      guid: 'hdd', name: 'HDD 60', predictorType: 'Weather', weatherDataType: 'HDD',
      weatherStationId: 'station-a', weatherStationName: 'Oak Ridge', heatingBaseTemperature: 60
    } as any], { year: 2026, month: 1 });

    expect(result?.values).toEqual([
      expect.objectContaining({ predictorGuid: 'hdd', weatherDataWarning: true })
    ]);
    expect(result?.hourlyReadings).toBe(hourlyReadings);
    expect(service.state().status).toBe('preview-ready');
  });

  it('creates future zeroes without requesting unavailable hourly data', async () => {
    const service = createService(of([]));
    const hourlyWeather = TestBed.inject(HourlyWeatherDataService) as any;
    const future = relativeMonth(1);
    const preview = await service.previewGeneration({
      production: false,
      station: { ID: 'station-a', name: 'Oak Ridge' } as any,
      range: { start: future, end: future },
      definitions: [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]
    });

    expect(hourlyWeather.load).not.toHaveBeenCalled();
    expect(preview?.readings).toEqual([
      expect.objectContaining({ amount: 0, weatherOverride: false, weatherDataWarning: false })
    ]);
  });

  it('rejects a station already owned by another weather workbench', async () => {
    const service = createService(of([hourlyReading()]), [{
      guid: 'existing', predictorType: 'Weather', weatherStationId: 'station-a'
    }]);
    const preview = await service.previewStationGroup({
      station: { ID: 'station-a', name: 'Oak Ridge' } as any,
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      definitions: [{ weatherDataType: 'HDD', name: 'HDD', baseTemperature: 60, production: false }]
    });

    expect(preview).toBeUndefined();
    expect(service.state().error).toContain('already has a workbench');
  });

  it('previews a Setup rename without loading or changing readings', async () => {
    const predictor: IdbPredictor = { ...getNewIdbPredictor('account-a', 'facility-a'),
      predictorType: 'Weather', weatherStationId: 'station-a', weatherDataType: 'HDD', heatingBaseTemperature: 60 };
    const service = createService(of([]), [predictor]);
    const preview = await service.previewStationGroup({
      station: { ID: 'station-a', name: 'Oak Ridge' } as WeatherStation,
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 2 } },
      definitions: [{ predictorGuid: predictor.guid, weatherDataType: 'HDD', name: 'Heating', baseTemperature: 60, production: false }],
      onlyRecalculateChangedDefinitions: true
    }, [predictor], [{ ...getNewIdbPredictorData(predictor), year: 2026, month: 1, amount: 20 }]);

    expect(TestBed.inject(HourlyWeatherDataService).load).not.toHaveBeenCalled();
    expect(preview).toMatchObject({ updatePredictors: [expect.objectContaining({ name: 'Heating' })],
      addReadings: [], updateReadings: [], deleteReadings: [] });
  });

  it('limits Setup recalculation to changed definitions at the same station', async () => {
    const heating: IdbPredictor = { ...getNewIdbPredictor('account-a', 'facility-a'),
      predictorType: 'Weather', weatherStationId: 'station-a', weatherDataType: 'HDD', heatingBaseTemperature: 60 };
    const humidity: IdbPredictor = { ...getNewIdbPredictor('account-a', 'facility-a'),
      predictorType: 'Weather', weatherStationId: 'station-a', weatherDataType: 'relativeHumidity' };
    const service = createService(of([hourlyReading()]), [heating, humidity]);
    const preview = await service.previewStationGroup({
      station: { ID: 'station-a', name: 'Oak Ridge' } as WeatherStation,
      range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      definitions: [
        { predictorGuid: heating.guid, weatherDataType: 'HDD', name: 'Heating', baseTemperature: 65, production: false },
        { predictorGuid: humidity.guid, weatherDataType: 'relativeHumidity', name: 'Humidity', production: false }
      ],
      onlyRecalculateChangedDefinitions: true
    }, [heating, humidity]);

    expect(TestBed.inject(HourlyWeatherDataService).load).toHaveBeenCalledOnce();
    expect(preview?.addReadings.map(reading => reading.predictorId)).toEqual([heating.guid]);
    expect(preview?.updatePredictors).toHaveLength(2);
  });

  it('cancels results from an outdated committed revision without assigning them a newer revision', async () => {
    const response = new Subject<any[]>();
    const service = createService(response);
    const pending = service.previewStationSelection({ ID: 'station-a', name: 'Oak Ridge' } as any,
      { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      [{ weatherDataType: 'HDD', name: 'Heating', baseTemperature: 60 }]);
    (TestBed.inject(AccountWorkspaceStore).revision as WritableSignal<number>).set(8);
    response.next([hourlyReading()]); response.complete();
    await expect(pending).resolves.toBeUndefined();
    expect(service.busy()).toBe(false); expect(service.state().status).toBe('cancelled');
  });

  it('ignores preview completion after the owning facility changes', async () => {
    const response = new Subject<any[]>();
    const service = createService(response);
    const pending = service.previewStationSelection({ ID: 'station-a', name: 'Oak Ridge' } as any,
      { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } },
      [{ weatherDataType: 'HDD', name: 'Heating', baseTemperature: 60 }]);
    (TestBed.inject(AccountWorkspaceStore).selectedFacility as WritableSignal<any>).set({ guid: 'facility-b' });
    response.next([hourlyReading()]); response.complete();
    await expect(pending).resolves.toBeUndefined();
    expect(actions.applyWeatherStationGroup).not.toHaveBeenCalled();
  });
});

function createService(response: Observable<any[]> | Subject<any[]>, predictors: any[] = []): PredictorWeatherWorkflowService {
  TestBed.configureTestingModule({ providers: [
    PredictorWeatherWorkflowService,
    { provide: AccountWorkspaceStore, useValue: {
      account: signal({ guid: 'account-a' }), selectedFacility: signal({ guid: 'facility-a' }), revision: signal(7),
      facilityPredictors: signal(predictors), facilityAnalyses: signal([])
    } },
    { provide: HourlyWeatherDataService, useValue: { load: vi.fn(() => response) } },
    { provide: WeatherPredictorActionsService, useValue: actions }
  ] });
  return TestBed.inject(PredictorWeatherWorkflowService);
}

function hourlyReading(): any {
  return {
    time: new Date(2026, 0, 1, 0), dry_bulb_temp: 50, humidity: 45,
    dew_point_temp: 40, wet_bulb_temp: 45, precipitation: 0
  };
}

function relativeMonth(offset: number): { year: number; month: number } {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}
