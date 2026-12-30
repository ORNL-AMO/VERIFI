import type { VisualizationPeriod } from '../visualizations/visualization-definition';
import type { VisualizationSourceResolution } from '../visualizations/visualization-source-provider';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import { fiscalRange, fiscalYear, validCivil, type UtilityCalendar } from '../visualizations/utility/utility-periods';
import { homeUtilityResolved } from './home-utilities';

export interface HomeMonthRange { readonly start: string; readonly end: string }

export function validHomeFiscalCalendar(calendar: UtilityCalendar | undefined): calendar is UtilityCalendar {
  return calendar?.fiscalYear === 'calendarYear' || calendar?.fiscalYear === 'nonCalendarYear'
    && Number.isInteger(calendar.fiscalYearMonth) && calendar.fiscalYearMonth >= 0 && calendar.fiscalYearMonth < 12
    && typeof calendar.fiscalYearCalendarEnd === 'boolean';
}

export function homeObservedUtilityMonths(results: readonly (VisualizationSourceResolution | undefined)[]): number[] {
  const months = new Set<number>();
  for (const result of results) {
    const data = homeUtilityResolved(result)?.data;
    if (data?.kind !== 'time-series') continue;
    for (const row of data.rows) {
      if (Object.values(row.values).some(value => value.state === 'observed')) months.add(civilMonthIndex(row.start));
    }
  }
  return [...months].sort((a, b) => a - b);
}

export function homeFiscalYears(calendar: UtilityCalendar | undefined, months: readonly number[]) {
  if (!validHomeFiscalCalendar(calendar)) return { state: 'error' as const, message: 'Check the fiscal calendar in owner Settings.' };
  const years = [...new Set(months.map(month => fiscalYear(civilMonthRange(month).start, calendar)))].filter(year => {
    const range = fiscalRange(year, calendar);
    return validCivil(range.start) && validCivil(range.end);
  }).sort((a, b) => b - a);
  return { state: 'ready' as const, years };
}

export function homeFiscalWindow(calendar: UtilityCalendar, year: number, months: readonly number[], calendarDate: string) {
  const range = fiscalRange(year, calendar);
  if (!validCivil(range.start) || !validCivil(range.end)) return undefined;
  if (calendarDate < range.start || calendarDate > range.end) return { range, inProgress: false };

  const current = civilMonthIndex(calendarDate);
  // Keep gaps in elapsed months and include this month once calendarized data is available for it.
  const through = months.includes(current) ? current : current - 1;
  return { range: through >= civilMonthIndex(range.start) ? { start: range.start, end: civilMonthRange(through).end } : undefined, inProgress: true };
}

export function homeMeasuredRange(calendar: UtilityCalendar | undefined, months: readonly number[], calendarDate: string, period?: VisualizationPeriod): {
  range?: HomeMonthRange; fiscalYear?: number; inProgress?: boolean; periodIssue?: string;
} {
  if (period?.kind === 'fiscal-year') {
    const window = validHomeFiscalCalendar(calendar) ? homeFiscalWindow(calendar, period.year, months, calendarDate) : undefined;
    return window ? { ...window, fiscalYear: period.year } : { periodIssue: 'The fiscal-year dates could not be resolved. Check the selected year and the fiscal calendar in owner Settings.' };
  }
  if (period?.kind === 'fixed') {
    return validCivil(period.start) && validCivil(period.end) && period.start <= period.end ? { range: period }
      : { periodIssue: 'Choose a valid start and end month in the page’s Settings.' };
  }
  const latest = period?.kind === 'rolling' && period.anchor === 'calendar'
    ? civilMonthIndex(calendarDate) - 1 : months.at(-1);
  if (latest === undefined || latest < 12) return {};
  const first = period?.kind === 'all-history' ? months[0] : Math.max(12, latest - 11);
  return { range: { start: civilMonthRange(first).start, end: civilMonthRange(latest).end } };
}
