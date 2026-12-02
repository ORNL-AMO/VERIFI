import { HourlyWeatherReading } from '@platform/weather/hourly-weather-data.models';
import { getDetailedDataForMonth, getWeatherSourceEvidence, hasWeatherDataWarning } from './weather-data-calculations';
import { hasWeatherSourceWarning } from './weather-gap-warnings';

describe('weather data calculations', () => {
  it.each([
    ['no missing readings', [], 720],
    ['month start', [0, 1], 1440],
    ['between readings', [10], 1440],
    ['month end', [61], 1440]
  ] as const)('measures the longest gap at %s', (_position, missingIndices: readonly number[], longestGapMinutes) => {
    const hourly = Array.from({ length: 62 }, (_, i) => reading(new Date(2026, 0, 1, i * 12), 50))
      .filter((_row, i) => !missingIndices.includes(i));
    const weatherSourceEvidence = getWeatherSourceEvidence(hourly, 0, 2026, 'HDD');
    const saved = { weatherDataWarning: true, weatherSourceEvidence };
    expect(weatherSourceEvidence).toEqual({ longestGapMinutes, missingSource: false });
    expect(hasWeatherSourceWarning(saved, longestGapMinutes / 60)).toBe(false);
    expect(hasWeatherSourceWarning(saved, 12)).toBe(longestGapMinutes > 720);
    expect(hasWeatherSourceWarning(saved, null)).toBe(false);
  });

  it('keeps independently known missing source warnings when gap warnings are off', () => {
    const weatherSourceEvidence = getWeatherSourceEvidence([], 0, 2026, 'HDD');
    expect(hasWeatherSourceWarning({ weatherDataWarning: true, weatherSourceEvidence }, null)).toBe(true);
    expect(hasWeatherSourceWarning({ weatherDataWarning: true }, null)).toBe(false);
  });

  it.each([
    ['HDD', { dry_bulb_temp: null }],
    ['CDD', { dry_bulb_temp: undefined }],
    ['dryBulbTemp', { dry_bulb_temp: null }],
    ['relativeHumidity', { humidity: null }],
    ['wetBulbTemp', { wet_bulb_temp: null }],
    ['dewPointTemp', { dew_point_temp: undefined }],
    ['precipitation', { precipitation: null }]
  ] as const)('warns for missing %s values with gaps off, but not for zero or a missing value outside the month', (selection, missing) => {
    const complete = reading(new Date(2026, 0, 1, 0), 0);
    const partial = { ...reading(new Date(2026, 0, 1, 1), 0), ...missing };
    const warns = (hourly: HourlyWeatherReading[]) => hasWeatherSourceWarning({
      weatherDataWarning: true, weatherSourceEvidence: getWeatherSourceEvidence(hourly, 0, 2026, selection)
    }, null);
    expect(warns([complete, partial])).toBe(true);
    expect(warns([complete, { ...partial, time: new Date(2026, 1, 1) }])).toBe(false);
  });

  it('calculates degree days without mutating hourly input dates', () => {
    const firstTime = new Date(2026, 0, 1, 0, 0);
    const secondTime = new Date(2026, 0, 1, 12, 0);
    const readings: HourlyWeatherReading[] = [reading(firstTime, 50), reading(secondTime, 70)];

    const result = getDetailedDataForMonth(readings, 0, 2026, 65, 65, 'ABC', 'Station');

    expect(result[0].heatingDegreeDay).toBe(0);
    expect(result[1].heatingDegreeDay).toBe(2.5);
    expect(readings[0].time).toBe(firstTime);
    expect(readings[1].time).toBe(secondTime);
  });

  it.each([
    ['HDD', [], true],
    ['CDD', [{ gapInData: true }], true],
    ['relativeHumidity', [{ gapInData: false, relativeHumidity: Number.NaN }], true],
    ['relativeHumidity', [{ gapInData: false, relativeHumidity: 50 }], false]
  ] as const)('reports source warnings for %s', (type, values, expected) => {
    expect(hasWeatherDataWarning(values as any, type)).toBe(expected);
  });
});

function reading(time: Date, dryBulb: number): HourlyWeatherReading {
  return {
    time,
    dry_bulb_temp: dryBulb,
    humidity: 50,
    wet_bulb_temp: 45,
    dew_point_temp: 40,
    precipitation: 0
  };
}
