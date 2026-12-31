import type { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { validCivil } from './utility-periods';
import { readingCivil } from './utility-quality';

// Committed readings and their per-meter groups are immutable across requests.
const readingIndexes = new WeakMap<readonly IdbUtilityMeterData[], ReadonlyMap<string, readonly IdbUtilityMeterData[]>>();
const readingMonthIndexes = new WeakMap<readonly IdbUtilityMeterData[], readonly string[]>();

export function indexUtilityReadings(readings: readonly IdbUtilityMeterData[]): ReadonlyMap<string, readonly IdbUtilityMeterData[]> {
  const cached = readingIndexes.get(readings);
  if (cached) return cached;
  const byMeter = new Map<string, IdbUtilityMeterData[]>();
  for (const reading of readings) {
    const meterReadings = byMeter.get(reading.meterId);
    if (meterReadings) meterReadings.push(reading);
    else byMeter.set(reading.meterId, [reading]);
  }
  readingIndexes.set(readings, byMeter);
  return byMeter;
}

export function utilityReadingMonths(readings: readonly IdbUtilityMeterData[]): readonly string[] {
  const cached = readingMonthIndexes.get(readings);
  if (cached) return cached;
  const months = [...new Set(readings.map(readingCivil).filter(validCivil).map(date => date.slice(0, 7)))].sort();
  readingMonthIndexes.set(readings, months);
  return months;
}
