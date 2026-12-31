import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { buildCalendarizationSummaries } from '@domain/calculations/calanderization/calendarizationExample';
import { checkShowSiteToSource, getIsEnergyUnit } from '@shared/sharedHelperFunctions';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { civilDate, monthRange, validCivil } from './utility-periods';
import type { UtilityVisualizationSource } from '../visualization-definition';
import type { VisualizationObservation } from '../visualization-source-provider';

export function readingCivil(reading: IdbUtilityMeterData): string { return `${String(reading.year).padStart(4, '0')}-${String(reading.month).padStart(2, '0')}-${String(reading.day).padStart(2, '0')}`; }
export function utilityInputField(source: UtilityVisualizationSource, meter: IdbUtilityMeter): 'totalCost' | 'totalEnergyUse' | 'totalVolume' {
  if (source.measure.endsWith('emissions') && (meter.source === 'Other' && [5, 6].includes(meter.scope)
    || meter.source === 'Other Fuels' && meter.scope === 2)) return 'totalVolume';
  return source.measure === 'cost' ? 'totalCost' : source.measure === 'consumption' && !['Electricity'].includes(meter.source)
    && !(getIsEnergyUnit(meter.startingUnit) && meter.scope !== 2) ? 'totalVolume' : 'totalEnergyUse';
}

export const INVALID_SITE_TO_SOURCE_FACTOR = 'The meter has an invalid site-to-source multiplier.';

/** An applicable finite zero is measured Source energy, including for VPPA and REC agreements. */
export function utilitySiteToSourceFactor(meter: IdbUtilityMeter): number | undefined {
  if (!checkShowSiteToSource(meter.source, meter.includeInEnergy, meter.scope)) return 1;
  return Number.isFinite(meter.siteToSource) && meter.siteToSource >= 0 ? meter.siteToSource : undefined;
}

/** A finite calendarized value cannot establish that an earlier saved-unit conversion succeeded. */
export function utilityInputUnitError(source: UtilityVisualizationSource, meter: IdbUtilityMeter, projectedUnit?: string): string | undefined {
  if (source.measure === 'cost' || source.measure === 'charge') return undefined;
  const field = utilityInputField(source, meter);
  const volumeEmissions = source.measure.endsWith('emissions') && field === 'totalVolume';
  const mobile = meter.source === 'Other Fuels' && meter.scope === 2;
  const mobileConsumption = source.measure.endsWith('emissions') ? meter.vehicleCategory !== 2 || meter.vehicleCollectionType === 1 : meter.vehicleCollectionType === 1;
  const savedUnit = field === 'totalEnergyUse' ? meter.energyUnit : mobile ? mobileConsumption ? meter.vehicleCollectionUnit : meter.vehicleDistanceUnit : meter.startingUnit;
  const canonicalUnit = field === 'totalEnergyUse' ? 'MMBtu' : volumeEmissions ? mobile ? mobileConsumption ? 'gal' : 'mi' : 'kg' : projectedUnit ?? savedUnit;
  if (!savedUnit || !canonicalUnit) return 'Missing saved unit for the required utility input.';
  const convert = (target: string) => {
    const conversion = new ConvertValue(1, savedUnit, target);
    return !conversion.hasError && Number.isFinite(conversion.convertedValue);
  };
  if (!convert(canonicalUnit) || projectedUnit && !source.measure.endsWith('emissions') && !convert(projectedUnit))
    return `Invalid or incompatible saved ${savedUnit} unit; conversion to ${projectedUnit ?? canonicalUnit} cannot be verified.`;
  return undefined;
}
export function unavailableObservation(reason: string, state: 'missing' | 'excluded' | 'alignment-padding' = 'missing'): VisualizationObservation { return { state, value: null, reason }; }

function retirementMonth(meter: IdbUtilityMeter): string | undefined {
  if (!meter.noLongerInUse || !Number.isInteger(meter.noLongerInUseYear) || !Number.isInteger(meter.noLongerInUseMonth)) return;
  return monthRange(meter.noLongerInUseYear, meter.noLongerInUseMonth).end.slice(0, 7);
}

function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
}

export function unrecordedCalendarizedObservation(meter: IdbUtilityMeter, year: number, month: number): VisualizationObservation {
  const retired = retirementMonth(meter);
  return retired && monthKey(year, month) > retired
    ? unavailableObservation('Retired: no observation expected after retirement.', 'excluded')
    : unavailableObservation('Missing saved meter readings.');
}

interface CalendarizedEvidence {
  readonly observation: VisualizationObservation;
  readonly candidates: readonly IdbUtilityMeterData[];
  readonly appliedDays?: number;
}

type ReadingApplication = NonNullable<IdbUtilityMeter['meterReadingDataApplication']>;

const readingEvidenceIndexes = new WeakMap<readonly IdbUtilityMeterData[], Map<ReadingApplication, ReturnType<typeof indexReadingEvidence>>>();

function indexReadingEvidence(readings: readonly IdbUtilityMeterData[], method: ReadingApplication) {
  const ordered = readings.map(reading => ({ reading, date: readingCivil(reading) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.reading.guid.localeCompare(b.reading.guid));
  const validDates = ordered.every(item => validCivil(item.date));
  const monthsWithDuplicateDates = new Set<string>();
  const batches = new Map<string, IdbUtilityMeterData[]>();
  ordered.forEach(({ date, reading }, index) => {
    if (ordered[index - 1]?.date === date) monthsWithDuplicateDates.add(date.slice(0, 7));
    const key = method === 'fullYear' ? String(reading.year) : method === 'fullMonth' ? date.slice(0, 7) : date;
    const batch = batches.get(key);
    if (batch) batch.push(reading);
    else batches.set(key, [reading]);
  });
  return { ordered: ordered.map(item => item.reading), validDates, monthsWithDuplicateDates, batches };
}

function readingEvidence(readings: readonly IdbUtilityMeterData[], method: ReadingApplication) {
  let indexes = readingEvidenceIndexes.get(readings);
  if (!indexes) {
    indexes = new Map();
    readingEvidenceIndexes.set(readings, indexes);
  }
  let evidence = indexes.get(method);
  if (!evidence) {
    evidence = indexReadingEvidence(readings, method);
    indexes.set(method, evidence);
  }
  return evidence;
}

/** Index a meter's bills once and verify which saved inputs contribute to each month. */
export function prepareCalendarizedObservations(meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[],
  source: UtilityVisualizationSource, requestedMonths?: ReadonlySet<string>): (year: number, month: number, value: number | undefined) => CalendarizedEvidence {
  const method = meter.meterReadingDataApplication ?? 'fullMonth';
  const backwards = method !== 'fullMonth' && method !== 'fullYear';
  const retired = retirementMonth(meter);
  const unitError = utilityInputUnitError(source, meter);
  const field = utilityInputField(source, meter);
  const { ordered, validDates, monthsWithDuplicateDates, batches } = readingEvidence(readings, method);
  const summaries = backwards && validDates && ordered.length >= 4
    ? buildCalendarizationSummaries(meter, ordered, 'backward', {
      includesMonth: requestedMonths && ((year, month) => requestedMonths.has(monthKey(year, month)))
    }) : [];
  const allocations = new Map(summaries.map(summary => {
    const contributions = summary.monthReadingSummaries.map(item => ({ ...item, date: civilDate(item.readDate) }));
    const dates = [...new Set(contributions.filter(item => item.daysApplied > 0).map(item => item.date))].sort();
    return [civilDate(summary.calanderizedMonth).slice(0, 7), {
      candidates: dates.flatMap(date => batches.get(date) ?? []),
      valid: contributions.length > 0 && contributions.every(item => batches.has(item.date) && Number.isFinite(item.daysApplied)),
      days: contributions.reduce((sum, item) => sum + item.daysApplied, 0)
    }] as const;
  }));

  return (year, month, value) => {
    const key = monthKey(year, month), allocation = allocations.get(key);
    const candidates = backwards ? allocation?.candidates ?? []
      : batches.get(method === 'fullYear' ? String(year) : key) ?? [];
    const missing = (reason: string): CalendarizedEvidence => ({ candidates, observation: unavailableObservation(reason) });
    if (retired && key > retired) return { candidates, observation: unavailableObservation('Retired: no observation expected after retirement.', 'excluded') };
    if (!readings.length) return missing('Missing saved meter readings.');
    if (!validDates) return missing('Invalid saved bill date; allocation cannot be verified.');
    if (method === 'fullMonth' ? monthsWithDuplicateDates.has(key) : monthsWithDuplicateDates.size > 0)
      return missing('Duplicate bill dates; allocation cannot be verified.');
    if (backwards && ordered.length < 4) return missing('Backward calendarization requires at least four saved readings.');
    if (backwards && !allocation?.valid) return missing('Billing allocation cannot be verified from existing canonical evidence.');
    if (!candidates.length) return missing('Missing saved observations for this period.');
    if (unitError) return missing(unitError);
    if (candidates.some(reading => typeof reading[field] !== 'number' || !Number.isFinite(reading[field])))
      return missing(`Invalid or missing ${field}; normalized calculation values are unavailable.`);
    if (!Number.isFinite(value)) return missing('Authoritative calculation is unavailable or invalid.');
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    if (allocation && (allocation.days <= 0 || allocation.days > daysInMonth)) return missing('Billing days do not fit within this calendar month.');
    return { candidates, appliedDays: allocation?.days,
      observation: { state: 'observed', value: value!, provenance: candidates.some(reading => reading.isEstimated) ? 'estimated' : 'measured',
        partial: !!allocation && allocation.days < daysInMonth } };
  };
}

export function calendarizedObservation(meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[], source: UtilityVisualizationSource,
  year: number, month: number, value: number | undefined): VisualizationObservation {
  return prepareCalendarizedObservations(meter, readings, source)(year, month, value).observation;
}

export function aggregateUtilityObservations(values: readonly VisualizationObservation[]): VisualizationObservation {
  const observed = values.filter((v): v is Extract<VisualizationObservation, { state: 'observed' }> => v.state === 'observed');
  if (!observed.length) return unavailableObservation([...new Set(values.map(v => v.state === 'observed' ? '' : v.reason))].join(' ') || 'No valid contributions.',
    values.length && values.every(v => v.state === 'excluded') ? 'excluded' : 'missing');
  return { state: 'observed', value: observed.reduce((sum, v) => sum + v.value, 0),
    provenance: observed.some(v => v.provenance === 'estimated') ? 'estimated' : 'measured',
    partial: observed.some(v => v.partial) || values.some(v => v.state !== 'observed' && v.state !== 'excluded') };
}
