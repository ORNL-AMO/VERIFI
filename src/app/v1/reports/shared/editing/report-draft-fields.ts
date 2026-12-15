function equal(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }

export function changedReportFields<T extends object>(value: T, saved: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).flatMap(([key, field]) => equal(field, saved?.[key]) ? [] : [[key,
    key === 'analysisTableColumns' ? changedReportFields(field, saved?.[key]) : field]])) as Partial<T>;
}

export function rebaseReportFields<T extends object>(current: T, submitted: T, saved: T): T {
  return Object.fromEntries(Object.entries(saved).map(([key, value]) => [key,
    key === 'analysisTableColumns' ? rebaseReportFields(current[key], submitted[key], value)
      : equal(current[key], submitted[key]) ? value : current[key]])) as T;
}
