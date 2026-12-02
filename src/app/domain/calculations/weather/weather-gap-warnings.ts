import { IdbPredictorData } from '@data/models/idbModels/predictorData';

export const DEFAULT_WEATHER_GAP_HOURS = 12;

export function exceedsWeatherGap(minutes: number, gapHours: number | null): boolean {
  return gapHours !== null && minutes / 60 > gapHours;
}

export function weatherSourceIntervals(times: readonly Date[], start: Date, end: Date) {
  const boundaries = [start, ...times, end];
  return boundaries.slice(1).map((next, index) => {
    const previous = boundaries[index];
    return { start: previous, end: next, minutes: (next.getTime() - previous.getTime()) / 60_000 };
  });
}

/** A null cutoff disables time-gap warnings, not missing-source warnings. */
export function hasWeatherSourceWarning(
  reading: Pick<IdbPredictorData, 'weatherDataWarning' | 'weatherSourceEvidence'>,
  gapHours: number | null = DEFAULT_WEATHER_GAP_HOURS
): boolean {
  const evidence = reading.weatherSourceEvidence;
  return evidence
    ? evidence.missingSource || exceedsWeatherGap(evidence.longestGapMinutes, gapHours)
    : gapHours !== null && !!reading.weatherDataWarning;
}
