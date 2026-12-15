import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import {
  buildWeatherGenerationPreview,
  buildWeatherStationMonthCalculation,
  buildWeatherStationSelectionPreview
} from './weather-generation.models';
import {
  validateWeatherMonthRange,
  weatherFutureMonthCount,
  weatherLastTwoYearsRange,
  weatherSourceRangeThroughPresent
} from './weather-range.models';
import {
  buildWeatherMaintenancePreview,
  buildWeatherStationGroupPreview
} from './weather-reconciliation.models';
import { defaultWeatherPredictorName } from './weather-presentation.models';

describe('predictor weather models', () => {
  it('uses established generated predictor names', () => {
    expect(defaultWeatherPredictorName('HDD', 60)).toBe('HDD Generated (60F)');
    expect(defaultWeatherPredictorName('relativeHumidity')).toBe('Relative Humidity');
  });

  it('uses 24 inclusive calendar months for the last-two-years range', () => {
    expect(weatherLastTwoYearsRange(new Date(2026, 8, 25))).toEqual({
      start: { year: 2024, month: 9 },
      end: { year: 2026, month: 8 }
    });
    expect(weatherLastTwoYearsRange(new Date(2026, 0, 2))).toEqual({
      start: { year: 2024, month: 1 },
      end: { year: 2025, month: 12 }
    });
  });

  it('builds distinct station-preview series and counts warning months once', () => {
    const preview = buildWeatherStationSelectionPreview(
      { ID: 'station-a', name: 'Station A' } as any,
      { start: { year: 2026, month: 1 }, end: { year: 2026, month: 2 } },
      [
        { weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 },
        { weatherDataType: 'HDD', name: 'HDD 65', baseTemperature: 65 }
      ],
      []
    );

    expect(preview.series.map(series => [series.name, series.unit])).toEqual([
      ['HDD 60', 'days'], ['HDD 65', 'days']
    ]);
    expect(preview.series.every(series => series.points.length === 2)).toBe(true);
    expect(preview.warningMonths).toEqual([{ year: 2026, month: 1 }, { year: 2026, month: 2 }]);
  });

  it('keeps individual monthly amounts and missing-source evidence across a year boundary', () => {
    const station = { ID: 'station-a', name: 'Station A' } as any;
    const start = { year: 2023, month: 12 }, end = { year: 2024, month: 2 };
    const source = [
      { time: new Date(2023, 10, 30, 23), dry_bulb_temp: 50, precipitation: 8 },
      { time: new Date(2023, 11, 31, 23), dry_bulb_temp: 50, precipitation: 2 },
      { time: new Date(2024, 0, 1), dry_bulb_temp: 55, precipitation: 3 },
      { time: new Date(2024, 0, 2), dry_bulb_temp: 55 },
      { time: new Date(2024, 2, 1), dry_bulb_temp: 60, precipitation: 5 }
    ];
    const preview = buildWeatherStationSelectionPreview(
      station, { start, end }, [{ weatherDataType: 'precipitation', name: 'Rain' }], source, null
    );
    expect(preview.series[0].points.map(point => [point.amount, point.weatherSourceEvidence?.missingSource]))
      .toEqual([[2, false], [3, true], [0, true]]);
    expect(preview.warningMonths).toEqual([{ year: 2024, month: 1 }, end]);
  });

  it('calculates one month for every predictor and retains source-gap warnings', () => {
    const hdd = weatherPredictor();
    const humidity = {
      ...weatherPredictor(), guid: 'humidity', name: 'Humidity', weatherDataType: 'relativeHumidity' as const
    };
    const values = buildWeatherStationMonthCalculation(
      [hdd, humidity],
      { year: 2026, month: 1 },
      [{ time: new Date(2026, 0, 1, 0), dry_bulb_temp: 50, humidity: 45 }]
    );

    expect(values.map(value => value.predictorGuid)).toEqual(['predictor-a', 'humidity']);
    expect(values.every(value => Number.isFinite(value.amount))).toBe(true);
    expect(values.every(value => value.weatherDataWarning)).toBe(true);
  });

  it('stores future range months as refreshable calculated zeroes without warnings', () => {
    const firstFuture = relativeMonth(1);
    const secondFuture = relativeMonth(2);
    const range = { start: firstFuture, end: secondFuture };

    expect(validateWeatherMonthRange(range)).toBeUndefined();
    expect(weatherFutureMonthCount(range)).toBe(2);
    expect(weatherSourceRangeThroughPresent(range)).toBeUndefined();

    const preview = buildWeatherGenerationPreview({
      production: false,
      station: { ID: 'station-a', name: 'Station A' } as any,
      range,
      definitions: [{ weatherDataType: 'HDD', name: 'HDD 60', baseTemperature: 60 }]
    }, [], 'account-a', 'facility-a', 3);

    expect(preview.readings).toHaveLength(2);
    expect(preview.readings).toEqual([
      expect.objectContaining({ amount: 0, weatherOverride: false, weatherDataWarning: false }),
      expect.objectContaining({ amount: 0, weatherOverride: false, weatherDataWarning: false })
    ]);
    expect(preview.warningMonths).toEqual([]);
  });

  it('caps source requests at the current month for ranges that extend into the future', () => {
    expect(weatherSourceRangeThroughPresent({
      start: { year: 2026, month: 1 },
      end: { year: 2026, month: 12 }
    }, new Date(2026, 5, 15))).toEqual({
      start: { year: 2026, month: 1 },
      end: { year: 2026, month: 6 }
    });
  });

  it('adds range extensions and preserves manual overrides during source refresh', () => {
    const predictor = weatherPredictor();
    const readings = [reading('manual', 2026, 2, 99, true), reading('calculated', 2026, 3, 10, false)];
    const preview = buildWeatherMaintenancePreview(
      predictor,
      readings,
      { range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 3 } }, sourceCheck: 'all' },
      [],
      4
    );

    expect(preview.rows.map(row => [row.key, row.kind])).toEqual([
      ['2026-01', 'added'], ['2026-02', 'preserved-override'], ['2026-03', 'changed']
    ]);
    expect(preview.add).toHaveLength(1);
    expect(preview.update).toEqual([expect.objectContaining({ guid: 'calculated', amount: 0 })]);
  });

  it('saves source evidence during a refresh even when the amount and visible warning do not change', () => {
    const predictor = weatherPredictor();
    const month = { year: 2026, month: 1 };
    const original = { ...reading('old', month.year, month.month, 0, false), weatherDataWarning: true };
    const preview = buildWeatherMaintenancePreview(
      predictor, [original], { range: { start: month, end: month }, sourceCheck: 'all' },
      [], 4
    );
    expect(preview.update).toEqual([expect.objectContaining({
      guid: original.guid, amount: 0, weatherDataWarning: true,
      weatherSourceEvidence: { longestGapMinutes: 0, missingSource: true }
    })]);
    expect(preview.warningCount).toBe(1);
    expect(preview.rows[0].warningChanged).toBe(false);
    expect(original).not.toHaveProperty('weatherSourceEvidence');
  });

  it('blocks ambiguous duplicate months', () => {
    const predictor = weatherPredictor();
    expect(() => buildWeatherMaintenancePreview(
      predictor,
      [reading('a', 2026, 1, 1, false), reading('b', 2026, 1, 2, false)],
      { range: { start: { year: 2026, month: 1 }, end: { year: 2026, month: 1 } }, sourceCheck: 'all' },
      [],
      1
    )).toThrow('duplicate');
  });

  it('reviews station-group updates while preserving manual overrides and deleting removed outputs', () => {
    const hdd = { ...weatherPredictor(), id: 1 };
    const humidity = {
      ...weatherPredictor(), id: 2, guid: 'humidity', name: 'Humidity', weatherDataType: 'relativeHumidity' as const
    };
    const preview = buildWeatherStationGroupPreview(
      {
        sourceGroupKey: 'station:station-a',
        station: { ID: 'station-b', name: 'Station B' } as any,
        range: { start: { year: 2026, month: 2 }, end: { year: 2026, month: 2 } },
        definitions: [{
          predictorGuid: hdd.guid, weatherDataType: 'HDD', name: 'HDD 65',
          baseTemperature: 65, production: false
        }]
      },
      [hdd, humidity],
      [reading('manual', 2026, 2, 99, true), {
        ...reading('humidity-reading', 2026, 2, 45, false), predictorId: 'humidity', id: 3
      }],
      [],
      'account-a',
      'facility-a',
      9
    );

    expect(preview.updatePredictors).toEqual([
      expect.objectContaining({ guid: 'predictor-a', weatherStationId: 'station-b', heatingBaseTemperature: 65, unit: 'days' })
    ]);
    expect(preview.deletePredictors.map(item => item.guid)).toEqual(['humidity']);
    expect(preview.deleteReadings).toEqual([expect.objectContaining({ guid: 'humidity-reading' })]);
    expect(preview.updateReadings).toEqual([]);
  });
});

function weatherPredictor() {
  return {
    ...getNewIdbPredictor('account-a', 'facility-a'),
    guid: 'predictor-a',
    predictorType: 'Weather' as const,
    weatherDataType: 'HDD' as const,
    weatherStationId: 'station-a',
    weatherStationName: 'Station A',
    heatingBaseTemperature: 60
  };
}

function reading(guid: string, year: number, month: number, amount: number, weatherOverride: boolean): IdbPredictorData {
  return {
    id: month,
    guid,
    accountId: 'account-a',
    facilityId: 'facility-a',
    predictorId: 'predictor-a',
    createdDate: new Date(),
    modifiedDate: new Date(),
    year,
    month,
    amount,
    weatherOverride,
    weatherDataWarning: false
  };
}

function relativeMonth(offset: number): { year: number; month: number } {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}
