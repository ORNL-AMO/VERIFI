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
