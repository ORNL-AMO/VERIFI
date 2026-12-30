import { CalanderizedMeter } from '@data/models/calanderization';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { buildCalendarizationSummaries } from '@domain/calculations/calanderization/calendarizationExample';
import { getDateFromMeterData } from '@shared/dateHelperFunctions';
import { facilityClosureMonthIndex } from '@shared/facility-closure';
import { makeFinding, StatusEntityRef, StatusFinding } from './status.models';

/** A scheduled future closure does not alter current Todos. */
export function closedReportingMonth(closureMonth: string | undefined, asOf: Date): number | undefined {
  const month = facilityClosureMonthIndex(closureMonth);
  return month !== undefined && month <= asOf.getFullYear() * 12 + asOf.getMonth() ? month : undefined;
}

/** Scope automatic gap repair without restricting manual readings or imports. */
export function readingsThroughClosure<T extends { year: number; month: number }>(
  readings: readonly T[],
  record: Pick<IdbUtilityMeter, 'noLongerInUse' | 'noLongerInUseMonth' | 'noLongerInUseYear'>,
  closureMonth: string | undefined
): readonly T[] {
  const month = facilityClosureMonthIndex(closureMonth);
  if (month === undefined) return readings;
  const finalMonth = finalExpectedMonth(record, month);
  return readings.filter(reading => readingMonth(reading) <= finalMonth);
}

export function closedMeterReportingFindings(
  entity: StatusEntityRef,
  meter: IdbUtilityMeter,
  readings: readonly IdbUtilityMeterData[],
  calendarized: CalanderizedMeter | undefined,
  closingMonth: number
): StatusFinding[] {
  const finalMonth = finalExpectedMonth(meter, closingMonth);
  switch (meter.meterReadingDataApplication) {
    case 'fullYear':
      return closedReportingFindings(entity, 'meter', readings.map(reading => reading.year),
        Math.floor(finalMonth / 12), 'year', meter.ignoreDateStatusChecks);
    case 'backward': {
      // Bill dates can be later than the service months they complete.
      const completeMonths = completeBackwardMonths(meter, readings, calendarized);
      return closedReportingFindings(entity, 'meter', completeMonths, finalMonth, 'service-month', meter.ignoreDateStatusChecks);
    }
    case 'fullMonth':
      return closedReportingFindings(entity, 'meter', readings.map(readingMonth), finalMonth, 'month', meter.ignoreDateStatusChecks);
    default:
      // The existing calendarization setup finding covers an unknown service-date convention.
      return [];
  }
}

export function closedPredictorReportingFindings(
  entity: StatusEntityRef,
  predictor: IdbPredictor,
  data: readonly IdbPredictorData[],
  closingMonth: number
): StatusFinding[] {
  return closedReportingFindings(entity, 'predictor', data.map(readingMonth),
    finalExpectedMonth(predictor, closingMonth), 'month', predictor.ignoreDateStatusChecks);
}

function finalExpectedMonth(record: Pick<IdbUtilityMeter, 'noLongerInUse' | 'noLongerInUseMonth' | 'noLongerInUseYear'>,
  closingMonth: number): number {
  const { noLongerInUse, noLongerInUseYear: year, noLongerInUseMonth: month } = record;
  if (!noLongerInUse || year == null || !Number.isInteger(year) || year < 1
    || month == null || !Number.isInteger(month) || month < 0 || month > 11) return closingMonth;
  return Math.min(closingMonth, year * 12 + month);
}

function completeBackwardMonths(meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[],
  calendarized: CalanderizedMeter | undefined): number[] {
  const observedMonths = new Set((calendarized?.monthlyData ?? [])
    .filter(month => month.hasMeterData === true)
    .map(month => readingMonth({ year: month.year, month: month.monthNumValue + 1 })));
  if (!observedMonths.size) return [];
  const datedReadings = readings.filter(reading => {
    if (!Number.isInteger(readingMonth(reading))) return false;
    const date = getDateFromMeterData(reading);
    return date.getFullYear() === reading.year && date.getMonth() + 1 === reading.month && date.getDate() === reading.day;
  });
  const completeMonths: number[] = [];
  for (const summary of buildCalendarizationSummaries(meter, datedReadings, 'backward')) {
    const year = summary.calanderizedMonth.getFullYear();
    const month = summary.calanderizedMonth.getMonth();
    const monthIndex = year * 12 + month;
    if (!observedMonths.has(monthIndex)) continue;
    const daysApplied = summary.monthReadingSummaries.reduce((total, reading) => total + reading.daysApplied, 0);
    if (daysApplied === new Date(year, month + 1, 0).getDate()) completeMonths.push(monthIndex);
  }
  return completeMonths;
}

function readingMonth(reading: { year: number; month: number }): number {
  const { year, month } = reading;
  return Number.isInteger(year) && year >= 1 && year <= 9999 && Number.isInteger(month) && month >= 1 && month <= 12
    ? year * 12 + month - 1
    : Number.NaN;
}

function closedReportingFindings(
  entity: StatusEntityRef,
  kind: 'meter' | 'predictor',
  periods: readonly number[],
  finalPeriod: number,
  periodType: 'year' | 'month' | 'service-month',
  ignoreDateStatusChecks: boolean | undefined
): StatusFinding[] {
  const format = periodType === 'year' ? String : monthKey;
  const reportingThrough = format(finalPeriod);
  const earliestPeriod = periodType === 'year' ? 1 : 12;
  const observed = [...new Set(periods.filter(period => Number.isInteger(period) && period >= earliestPeriod && period <= finalPeriod))]
    .sort((a, b) => a - b);
  const first = observed[0];
  const latest = observed.at(-1);
  if (latest === undefined) {
    return [makeFinding(`${kind}.data.missing`, 'error', 'completeness', entity, { reportingThrough })];
  }

  const findings: StatusFinding[] = [];
  const observedPeriods = new Set(observed);
  const gaps: string[] = [];
  for (let period = first + 1; period < latest; period++) {
    if (!observedPeriods.has(period)) gaps.push(format(period));
  }
  if (gaps.length > 0) {
    findings.push(makeFinding(`${kind}.data.gap`, 'error', 'completeness', entity,
      { count: gaps.length, periods: gaps, periodType, reportingThrough }));
  }
  if (latest < finalPeriod && !ignoreDateStatusChecks) {
    findings.push(makeFinding(`${kind}.currency.behind-facility`, 'warning', 'currency', entity,
      { latestPeriod: format(latest), reportingThrough }));
  }
  return findings;
}

function monthKey(value: number): string {
  const year = String(Math.floor(value / 12)).padStart(4, '0');
  const month = String(value % 12 + 1).padStart(2, '0');
  return `${year}-${month}`;
}
