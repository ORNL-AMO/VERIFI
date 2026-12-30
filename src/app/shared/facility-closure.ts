/** Returns the calendar month index for a stored YYYY-MM closure date. */
export function facilityClosureMonthIndex(value: string | undefined): number | undefined {
  if (typeof value !== 'string' || value.length !== 7) return undefined;

  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match || match[1] === '0000') return undefined;

  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

export function isFacilityClosureMonth(value: string | undefined): boolean {
  return facilityClosureMonthIndex(value) !== undefined;
}

export function readingMonthIndex(reading: { year: number; month: number }): number {
  const { year, month } = reading;
  return Number.isInteger(year) && year >= 1 && year <= 9999 && Number.isInteger(month) && month >= 1 && month <= 12
    ? year * 12 + month - 1
    : Number.NaN;
}

/** Retain the last saved period as the gap boundary, even when reporting ended earlier. */
export function missingPeriodsThrough(orderedPeriods: readonly number[], through = Number.POSITIVE_INFINITY): number[] {
  if (orderedPeriods.length < 2) return [];

  const present = new Set(orderedPeriods);
  const end = Math.min(through, orderedPeriods.at(-1)! - 1);
  const gaps: number[] = [];
  for (let period = orderedPeriods[0] + 1; period <= end; period++) {
    if (!present.has(period)) gaps.push(period);
  }
  return gaps;
}
