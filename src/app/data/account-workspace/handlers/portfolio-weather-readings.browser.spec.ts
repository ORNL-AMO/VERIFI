import { TestBed } from '@angular/core/testing';
import { IndexedDbTestHarness, IndexedDbTestRecord } from '@data/indexedDB/testing/indexed-db-test-harness';
import { IdbPredictor, getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData, getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { PredictorCommandHandler, WeatherReadingRefreshChanges } from './predictor-command-handler.service';

const accountGuid = 'account';
const predictors = ['plant-a', 'plant-b'].map((facilityId, index): IdbPredictor => ({
  ...getNewIdbPredictor(accountGuid, facilityId), id: index + 1, predictorType: 'Weather', weatherStationId: 'airport', weatherDataType: 'relativeHumidity'
}));
const saved = predictors.map((predictor, index): IdbPredictorData => ({
  ...getNewIdbPredictorData(predictor), id: index + 1, month: 1, year: 2025, amount: 25
}));
const historical: IdbPredictorData = { ...getNewIdbPredictorData(predictors[0]), id: 3, month: 12, year: 2024, amount: 30, weatherOverride: true };
const newMonth: IdbPredictorData = { ...getNewIdbPredictorData(predictors[1]), month: 2, year: 2025, amount: 70 };
const refresh = (secondBaseline = saved[1]): WeatherReadingRefreshChanges[] => [
  { predictor: predictors[0], add: [], update: [{ previous: saved[0], reading: { ...saved[0], amount: 40 } }] },
  { predictor: predictors[1], add: [newMonth], update: [{ previous: secondBaseline, reading: { ...saved[1], amount: 50 } }] }
];

describe('Portfolio weather readings transaction in Chromium', () => {
  let harness: IndexedDbTestHarness;
  beforeEach(async () => {
    harness = await IndexedDbTestHarness.create('portfolio-weather-readings');
    await harness.seed({
      facilities: predictors.map((predictor, index) => ({ id: index + 1, guid: predictor.facilityId, accountId: accountGuid })),
      predictor: predictors.map(item => ({ ...item })), predictorData: [...saved, historical].map(item => ({ ...item }))
    });
  });
  afterEach(async () => { await harness.destroy(); });

  it('persists a cross-facility refresh and retains history and predictor settings after reopening', async () => {
    await TestBed.inject(PredictorCommandHandler).refreshWeatherReadings(refresh(), accountGuid);
    await harness.reopen();
    expect(await harness.getAll('predictor')).toEqual(predictors);
    const readings = await harness.getAll<IdbPredictorData & IndexedDbTestRecord>('predictorData');
    expect(readings).toEqual([
      { ...saved[0], amount: 40 }, { ...saved[1], amount: 50 }, historical, { ...newMonth, id: expect.any(Number) }
    ]);
  });

  it('rolls back earlier updates when a later facility has a stale reading', async () => {
    await expect(TestBed.inject(PredictorCommandHandler).refreshWeatherReadings(refresh({ ...saved[1], amount: 10 }), accountGuid))
      .rejects.toThrow('Weather readings changed after review');
    await harness.reopen();
    expect(await harness.getAll('predictorData')).toEqual([...saved, historical]);
  });

  it('rejects the entire refresh when a reviewed zero-change station gains a predictor', async () => {
    const newPredictor = { ...getNewIdbPredictor(accountGuid, predictors[1].facilityId), id: 3,
      predictorType: 'Weather', weatherStationId: predictors[1].weatherStationId, weatherDataType: 'HDD' };
    await harness.seed({ predictor: [newPredictor] });
    const batch = [refresh()[0], { predictor: predictors[1], add: [], update: [] }];

    await expect(TestBed.inject(PredictorCommandHandler).refreshWeatherReadings(batch, accountGuid))
      .rejects.toThrow('The weather station predictors changed');
    await harness.reopen();
    expect(await harness.getAll('predictorData')).toEqual([...saved, historical]);
  });
});
