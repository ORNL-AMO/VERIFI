import { utilityYearToDate, utilityYearToDateRange } from './utility-year-to-date';
import { monthlyPatternsCalendar } from '../visualization-monthly-patterns';
import { isCompositionChart } from '../visualization-composition';
import { resolveUtilityComposition } from './utility-composition';
import { visualizationInterval } from '../visualization-interval';
import { civilMonthIndex } from '../visualization-periods';
import { emptyMonthlySource } from '../visualization-monthly-combination';
import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { CalanderizedMeter, MonthlyData } from '@data/models/calanderization';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import type { SubregionEmissions } from '@data/models/eGridEmissions';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { meterHasEnergyUse } from '@shared/sharedHelperFunctions';
import type { UtilityVisualizationSource } from '../visualization-definition';
import type { ResolvedVisualizationPeriod, VisualizationData, VisualizationObservation, VisualizationSourceRequest, VisualizationSourceResolution } from '../visualization-source-provider';
import { utilityChartSupport } from './utility-capabilities';
import { describeUtilityBuckets, utilityMeterEligible } from './utility-catalog';
import { civilDate, fiscalRange, fiscalYear, monthRange, overlaps, parseCivil, resolveUtilityRanges, validCivil } from './utility-periods';
import {
  aggregateUtilityObservations, INVALID_SITE_TO_SOURCE_FACTOR, prepareCalendarizedObservations, readingCivil, unrecordedCalendarizedObservation,
  unavailableObservation, utilityInputField, utilityInputUnitError, utilitySiteToSourceFactor
} from './utility-quality';
import { resolveUtilitySelection, utilityBuckets, utilityOwner, utilitySeriesId } from './utility-selection';
import { utilityEmissionsInputError } from './native/emissions-inputs';

type TimeSeriesRow = Extract<VisualizationData, { kind: 'time-series' }>['rows'][number];

/** Runtime attestation from the authoritative projection, independent of display-only meter flags. */
export interface UtilityProjectionEvidence {
  readonly includeEmissions: boolean;
  /** The catalog actually used for these canonical values, not a replacement catalog attached afterward. */
  readonly emissionsRates?: readonly SubregionEmissions[];
}

/** Delay unit and basis conversion until the required calendarized rows are known. */
export type ProjectUtilityMeters = (meters: readonly CalanderizedMeter[]) => {
  readonly meters: readonly CalanderizedMeter[];
  readonly evidence?: UtilityProjectionEvidence;
};

/** Resolve authoritative monthly values using already-projected meters or a deferred display projection. */
export function resolveCalendarizedUtility(snapshot: AccountWorkspaceSnapshot, request: VisualizationSourceRequest,
  meters: readonly CalanderizedMeter[], projectionEvidence?: UtilityProjectionEvidence, project?: ProjectUtilityMeters): VisualizationSourceResolution {
  const identity = request.identity;
  const unsupported = (message: string): VisualizationSourceResolution => ({ identity, state: 'unsupported', message });
  if (snapshot.account.guid !== identity.accountGuid || request.source.kind !== 'utility' || request.source.id !== identity.sourceId) return unsupported('Resolve utility data in its owning account and source identity.');
  const source = request.source;
  if (isCompositionChart(request.chart)) return resolveUtilityComposition(snapshot, request, monthly => resolveCalendarizedUtility(snapshot, monthly, meters, projectionEvidence, project));
  const support = utilityChartSupport(source, request.chart);
  if (source.dataMode !== 'calendarized' || support.state !== 'supported') return unsupported(support.state === 'unsupported' ? support.reasons.join(' ') : 'Choose calendarized data.');
  const interval = visualizationInterval(request.chart);
  const isYtd = request.chart.kind === 'time-series' && request.chart.yearToDate === true;
  if (isYtd && (interval !== 'yearly' || request.period.kind !== 'all-history' || request.comparison.kind !== 'none')) return unsupported('Year to Date requires yearly utility data, all history and no extra comparison.');
  if (interval === 'native') return unsupported('Choose Monthly or Yearly for calendarized utility data.');
  if (!source.selection || source.selection.kind === 'fixed' && !source.selection.guids.length) return unsupported('Select meters or meter groups before previewing.');
  const selection = resolveUtilitySelection(snapshot, identity.scope, source);
  if (selection.missing.length) return { identity, state: 'missing-source', references: selection.missing, message: 'Repair the saved utility selection before previewing.' };
  const owner = utilityOwner(snapshot, identity.scope);
  if (!owner) return unsupported('The owner fiscal and unit settings are unavailable.');
  const canonicalByMeter = indexCanonicalMeters(meters);
  const ytdAnchor = isYtd ? request.dateContext.latestDataDate ?? latestUtilityHistoryMonth(snapshot, selection.meters,
    project ? project(selection.meters.flatMap(meter => canonicalByMeter.get(meter.guid) ?? [])).meters : meters) : undefined;
  if (isYtd && !ytdAnchor) return { identity, state: 'empty', periods: [], message: 'No eligible saved month is available for Year to Date.' };
  const ytd = ytdAnchor ? utilityYearToDate(ytdAnchor, owner) : undefined;
  const eligible = selection.meters.filter(meter => utilityMeterEligible(meter, source));
  if (!eligible.length) return emptyMonthlySource(request, 'No selected meters expose this utility measure.', [], selection.references);
  const buckets = utilityBuckets(snapshot, source, eligible);
  const metadata = describeUtilityBuckets(snapshot, identity.scope, source, buckets);
  if (metadata.length !== buckets.length) return unsupported('Selected totals have incompatible or unavailable units. Choose compatible meters, a common supported unit, or separate meter series.');
  if (source.measure === 'consumption' && buckets.some(bucket => new Set(bucket.meters.map(meter => meter.source)).size > 1))
    return unsupported('A consumption total cannot combine different utility meanings. Group by meter or utility source.');
  if (canonicalByMeter.size !== meters.length) return unsupported('Duplicate canonical meter results prevent a safe utility projection.');
  const readingsByMeter = indexReadings(snapshot.meterData);
  const warnings = new Set<string>();
  for (const meter of selection.meters.filter(meter => !utilityMeterEligible(meter, source))) warnings.add(`${meter.name} (${meter.guid}) is excluded because this measure does not apply to its utility source.`);
  const diagnostics = new Map<string, { label: string; reason: string; periods: Set<string> }>();
  const record = (meter: IdbUtilityMeter, key: string, reason: string) => {
    const id = `${meter.guid}:${reason}`;
    const diagnostic = diagnostics.get(id) ?? { label: `${meter.name} (${meter.guid})`, reason, periods: new Set<string>() };
    diagnostic.periods.add(key); diagnostics.set(id, diagnostic);
  };
  try {
    const histories = eligible.map(meter => {
      const canonical = canonicalByMeter.get(meter.guid);
      const readings = readingsByMeter.get(meter.guid) ?? noReadings;
      const index = canonical?.monthlyData.length ? indexCalendarizedMonths(canonical.monthlyData) : undefined;
      return { meter, canonical, readings, index, keys: index?.keys ?? readingMonths(readings) };
    });
    if (histories.some(history => history.index?.invalid)) return unsupported('Canonical utility results contain an invalid period.');
    let firstMonth: string | undefined, lastMonth: string | undefined;
    if (request.period.kind === 'all-history' || request.period.kind === 'latest-saved-year') {
      for (const { keys } of histories) {
        if (keys.length && (!firstMonth || keys[0] < firstMonth)) firstMonth = keys[0];
        if (keys.length && (!lastMonth || keys.at(-1)! > lastMonth)) lastMonth = keys.at(-1);
      }
    }
    if (!firstMonth && request.period.kind === 'all-history' && !request.dateContext.monthlyRange) return { identity, state: 'empty', periods: [], message: 'No saved utility history is available.' };
    const history = firstMonth && lastMonth ? { start: `${firstMonth}-01`, end: monthRange(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5)) - 1).end } : undefined;
    let ranges = request.dateContext.monthlyRange ? [{ ...request.dateContext.monthlyRange, role: 'primary' as const, basis: 'calendar' as const }] : resolveUtilityRanges(request.period, request.comparison, owner, request.dateContext, history);
    if (interval === 'yearly' && request.period.kind === 'all-history') {
      const basis = owner.fiscalYear === 'nonCalendarYear' ? 'fiscal' : 'calendar';
      if (request.comparison.kind === 'previous-year' && request.comparison.basis !== basis) return unsupported('Choose a comparison year with the same calendar or fiscal basis as the yearly source.');
      ranges = ranges.map(range => ({ ...range, basis }));
    }
    if (interval === 'yearly' && new Set(ranges.map(range => range.basis)).size > 1) return unsupported('Yearly comparisons require matching calendar or fiscal interval meaning.');
    const months: { key: string; year: number; month: number; start: string; end: string; role: 'primary' | 'comparison'; basis: 'calendar' | 'fiscal' }[] = [];
    for (const range of ranges) {
      let start = range.start, end = range.end;
      if (interval === 'yearly') {
        const calendar = range.basis === 'fiscal' ? owner : { fiscalYear: 'calendarYear' as const, fiscalYearMonth: 0, fiscalYearCalendarEnd: true };
        start = fiscalRange(fiscalYear(range.start, calendar), calendar).start;
        end = fiscalRange(fiscalYear(range.end, calendar), calendar).end;
      }
      const first = parseCivil(start), last = parseCivil(end);
      const count = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1;
      if (count > 12000 || months.length + count > 12000 || (months.length + count) * eligible.length > 250000) {
        let observedHistoryByMeter: Map<string, ReturnType<typeof observedHistoryForMeter>> | undefined;
        if (request.dateContext.includeObservedMonthsOnLimit) {
          const fullProjection = project ? indexCanonicalMeters(project(histories.flatMap(history => history.canonical ?? [])).meters) : canonicalByMeter;
          observedHistoryByMeter = new Map(histories.map(({ meter, readings, keys }) => [meter.guid,
            observedHistoryForMeter(snapshot, source, meter, fullProjection.get(meter.guid), readings, keys)]));
        }
        return { identity, state: 'unsupported', message: 'This utility projection is too large. Narrow the date interval or meter selection.',
          projectionLimit: { observedHistoryByMeter } };
      }
      for (let index = 0; index < count; index++) {
        const date = new Date(first.getFullYear(), first.getMonth() + index, 1, 12), bounds = monthRange(date.getFullYear(), date.getMonth());
        const window = ytd ? utilityYearToDateRange(fiscalYear(bounds.start, owner), owner, ytd) : undefined;
        if (overlaps(bounds, { start, end }) && (!window || bounds.start >= window.start && bounds.end <= window.end && bounds.start <= ytd!.anchor)) months.push({ key: bounds.start.slice(0, 7), year: date.getFullYear(), month: date.getMonth(), ...bounds, role: range.role, basis: range.basis });
      }
    }
    if (!months.length) return { identity, state: 'empty', periods: [], message: 'No utility periods can be resolved from this saved history.' };
    const requestedKeys = [...new Set(months.map(month => month.key))];
    const selectedKeys = new Set(requestedKeys);
    const bounded = project?.(histories.flatMap(({ canonical, index }) => canonical ? [{
      ...canonical, monthlyData: index ? requestedKeys.flatMap(key => index.duplicates.get(key) ?? index.months.get(key) ?? []) : []
    }] : []));
    const projectedByMeter = bounded ? indexCanonicalMeters(bounded.meters) : canonicalByMeter;
    const projectionByMeter = new Map(histories.map(({ meter, readings, keys }) => [meter.guid, projectMeter(snapshot, source, meter,
      projectedByMeter.get(meter.guid), readings, record, selectedKeys, bounded?.evidence ?? projectionEvidence, keys)]));
    const monthlyRows: (TimeSeriesRow & { basis: 'calendar' | 'fiscal' })[] = months.map(month => {
      const values: Record<string, VisualizationObservation> = {};
      for (const bucket of buckets) {
        const contributions = bucket.meters.map(meter => {
          const observation = projectionByMeter.get(meter.guid)?.get(month.key)
            ?? unrecordedCalendarizedObservation(meter, month.year, month.month);
          if (observation.state !== 'observed') record(meter, month.key, observation.reason);
          return observation;
        });
        values[utilitySeriesId(source.id, bucket.key)] = combineObservations(contributions);
      }
      return { periodKey: month.key, start: month.start, end: month.end, role: month.role, basis: month.basis, values };
    });
    let rows: readonly TimeSeriesRow[] = monthlyRows.map(({ basis: _basis, ...row }) => row);
    let periods: ResolvedVisualizationPeriod[];
    if (interval === 'yearly') {
      const annual = new Map<string, { period: ResolvedVisualizationPeriod; rows: TimeSeriesRow[] }>();
      for (const row of monthlyRows) {
        const calendar = row.basis === 'fiscal' ? owner : { fiscalYear: 'calendarYear' as const, fiscalYearMonth: 0, fiscalYearCalendarEnd: true };
        const year = fiscalYear(row.start, calendar), bounds = ytd ? utilityYearToDateRange(year, calendar, ytd) : fiscalRange(year, calendar), key = `${row.role}:${bounds.start}:${bounds.end}`;
        const item = annual.get(key) ?? { period: { ...bounds, role: row.role!, basis: row.basis, interval: 'yearly', ...(row.basis === 'fiscal' ? { fiscalYear: year } : {}),
          ...(identity.scope.kind === 'facility' ? { facilityGuid: identity.scope.facilityGuid } : {}) }, rows: [] };
        item.rows.push(row); annual.set(key, item);
      }
      rows = [...annual.values()].map(item => ({ periodKey: item.period.basis === 'fiscal' ? `FY${item.period.fiscalYear}` : item.period.start.slice(0, 4),
        start: item.period.start, end: item.period.end, role: item.period.role,
        values: Object.fromEntries(metadata.map(series => [series.id, combineObservations(item.rows.map(row => row.values[series.id]))])) }));
      periods = [...annual.values()].map(item => item.period);
    } else periods = ranges.map(range => {
      const matching = months.filter(month => month.role === range.role);
      return { role: range.role, start: matching[0].start, end: matching[matching.length - 1].end, basis: range.basis, interval: 'monthly',
        ...(identity.scope.kind === 'facility' ? { facilityGuid: identity.scope.facilityGuid } : {}) };
    });
    for (const period of periods) {
      const requested = ranges.find(range => range.role === period.role);
      if (requested && (period.start < requested.start || period.end > requested.end)) warnings.add(`${period.role === 'primary' ? 'Primary' : 'Comparison'} values retain whole ${period.interval} observations overlapping the requested dates; amounts are not prorated. Actual intervals are listed in Source data.`);
    }
    for (const diagnostic of diagnostics.values()) warnings.add(`${diagnostic.label}: ${diagnostic.reason} Periods: ${compressPeriods([...diagnostic.periods].sort())}.`);
    const provenance = [...new Set(rows.flatMap(row => Object.values(row.values).flatMap(observation => observation.state === 'observed' ? [observation.provenance] : [])))];
    const selectedResource = source.selection?.kind === 'fixed' ? source.selection.guids[0] : undefined;
    const resourceFacility = source.selectionMode === 'meter' ? selection.meters.find(meter => meter.guid === selectedResource)?.facilityId
      : source.selectionMode === 'group' ? snapshot.meterGroups.find(group => group.guid === selectedResource && group.accountId === snapshot.account.guid)?.facilityId : undefined;
    const calendarOwner = resourceFacility ? snapshot.facilities.find(item => item.guid === resourceFacility && item.accountId === snapshot.account.guid) : owner;
    const selectedMeters = new Set(selection.meters.map(meter => meter.guid));
    const patternCalendar = request.chart.kind === 'monthly-patterns' && calendarOwner ? monthlyPatternsCalendar(calendarOwner,
      'facilityId' in calendarOwner || identity.scope.kind === 'facility' || resourceFacility ? 'facility' : 'account',
      meters.filter(item => selectedMeters.has(item.meter.guid)).flatMap(item => item.monthlyData.map(row => `${row.year}-${String(row.monthNumValue + 1).padStart(2, '0')}-01`))) : undefined;
    return { identity, state: 'ready', resolved: { data: { kind: 'time-series', rows },
      ...(ytd ? { yearToDate: ytd } : {}),
      ...(patternCalendar ? { monthlyPatternsCalendar: patternCalendar } : {}),
      alignment: { kind: interval === 'monthly' ? 'civil-month' : periods.some(period => period.basis === 'fiscal') ? 'fiscal-interval' : 'civil-year',
        key: interval === 'monthly' ? 'YYYY-MM' : periods.some(period => period.basis === 'fiscal') ? `fiscal:${owner.fiscalYearMonth}:${owner.fiscalYearCalendarEnd}` : 'YYYY' },
      series: metadata, periods, references: selection.references, provenance,
      quality: { partial: rows.some(row => Object.values(row.values).some(observation => observation.state === 'observed' ? observation.partial : observation.state !== 'excluded')), warnings: [...warnings] } } };
  } catch (error) { return unsupported(error instanceof Error ? error.message : 'This utility projection is unavailable.'); }
}

// These indexes contain only immutable inputs, so a revision can reuse them whenever
// the underlying canonical months or stored readings are still current.
const canonicalIndexes = new WeakMap<readonly CalanderizedMeter[], ReadonlyMap<string, CalanderizedMeter>>();
const readingIndexes = new WeakMap<readonly IdbUtilityMeterData[], ReadonlyMap<string, readonly IdbUtilityMeterData[]>>();
const calendarizedMonthIndexes = new WeakMap<readonly MonthlyData[], CalendarizedMonths>();
const readingMonthIndexes = new WeakMap<readonly IdbUtilityMeterData[], readonly string[]>();
const noReadings: readonly IdbUtilityMeterData[] = [];

interface CalendarizedMonths {
  readonly months: ReadonlyMap<string, MonthlyData>;
  readonly duplicates: ReadonlyMap<string, readonly MonthlyData[]>;
  readonly keys: readonly string[];
  readonly invalid: boolean;
}

function indexCanonicalMeters(meters: readonly CalanderizedMeter[]) {
  let index = canonicalIndexes.get(meters);
  if (!index) {
    index = new Map(meters.map(meter => [meter.meter.guid, meter]));
    canonicalIndexes.set(meters, index);
  }
  return index;
}

function calendarizedMonthKey(month: MonthlyData): string {
  return `${month.year}-${String(month.monthNumValue + 1).padStart(2, '0')}`;
}

function indexCalendarizedMonths(rows: readonly MonthlyData[]): CalendarizedMonths {
  const cached = calendarizedMonthIndexes.get(rows);
  if (cached) return cached;
  const months = new Map<string, MonthlyData>();
  const duplicates = new Map<string, MonthlyData[]>();
  let invalid = false;
  for (const row of rows) {
    const key = calendarizedMonthKey(row);
    const first = months.get(key), matches = duplicates.get(key);
    if (matches) matches.push(row);
    else if (first) duplicates.set(key, [first, row]);
    else months.set(key, row);
    invalid ||= !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(key) || row.year < 100;
  }
  const index = { months, duplicates, keys: [...months.keys()].sort(), invalid };
  calendarizedMonthIndexes.set(rows, index);
  return index;
}

function readingMonths(readings: readonly IdbUtilityMeterData[]): readonly string[] {
  const cached = readingMonthIndexes.get(readings);
  if (cached) return cached;
  const months = [...new Set(readings.map(readingCivil).filter(validCivil).map(date => date.slice(0, 7)))].sort();
  readingMonthIndexes.set(readings, months);
  return months;
}

function indexReadings(readings: readonly IdbUtilityMeterData[]) {
  const cached = readingIndexes.get(readings);
  if (cached) return cached;
  const byMeter = new Map<string, IdbUtilityMeterData[]>();
  for (const reading of readings) {
    const meter = byMeter.get(reading.meterId);
    if (meter) meter.push(reading);
    else byMeter.set(reading.meterId, [reading]);
  }
  readingIndexes.set(readings, byMeter);
  return byMeter;
}

/** Find available months without expanding every selected meter over the portfolio's entire history. */
export function observedCalendarizedUtilityMonths(snapshot: AccountWorkspaceSnapshot, scope: VisualizationSourceRequest['identity']['scope'],
  sources: readonly UtilityVisualizationSource[], meters: readonly CalanderizedMeter[]): readonly number[] {
  const canonical = indexCanonicalMeters(meters);
  if (canonical.size !== meters.length) throw new Error('Duplicate canonical meter results prevent a safe utility projection.');
  const readings = indexReadings(snapshot.meterData), observed = new Set<number>();
  for (const source of sources) {
    const selection = resolveUtilitySelection(snapshot, scope, source);
    for (const meter of selection.meters.filter(meter => utilityMeterEligible(meter, source))) {
      // Availability follows canonical inputs and stays stable when changing display units or energy basis.
      const { months } = observedHistoryForMeter(snapshot, { ...source, settings: undefined }, meter, canonical.get(meter.guid), readings.get(meter.guid) ?? noReadings);
      for (const month of months) observed.add(month);
    }
  }
  return [...observed].sort((a, b) => a - b);
}

function observedHistoryForMeter(snapshot: AccountWorkspaceSnapshot, source: UtilityVisualizationSource, meter: IdbUtilityMeter,
  projected: CalanderizedMeter | undefined, readings: readonly IdbUtilityMeterData[], originalKeys?: readonly string[]) {
  const months: number[] = [];
  if (!projected) return { months };
  const keys = new Set(originalKeys ?? indexCalendarizedMonths(projected.monthlyData).keys);
  const values = projectMeter(snapshot, source, meter, projected, readings, () => {}, keys);
  const annualShares = meter.meterReadingDataApplication === 'fullYear' ? new Map<number, number>() : undefined;
  for (const [key, value] of values) {
    if (value.state !== 'observed') continue;
    const month = civilMonthIndex(`${key}-01`), year = Math.floor(month / 12);
    months.push(month);
    if (annualShares && !annualShares.has(year)) annualShares.set(year, value.value);
  }
  return { months, annualShares };
}

function projectMeter(snapshot: AccountWorkspaceSnapshot, source: UtilityVisualizationSource, meter: IdbUtilityMeter, projected: CalanderizedMeter | undefined,
  readings: readonly IdbUtilityMeterData[], record: (meter: IdbUtilityMeter, key: string, reason: string) => void,
  selectedKeys: ReadonlySet<string>, projectionEvidence?: UtilityProjectionEvidence, originalKeys?: readonly string[]) {
  const observations = new Map<string, VisualizationObservation>();
  const ownershipInvalid = readings.some(reading => reading.accountId !== snapshot.account.guid || reading.facilityId !== meter.facilityId);
  const monthly = projected ? indexCalendarizedMonths(projected.monthlyData) : undefined;
  const actualKeys = (originalKeys ?? (monthly?.keys.length ? monthly.keys : readingMonths(readings))).filter(key => selectedKeys.has(key));
  if (monthly?.invalid && actualKeys.some(key => !validCivil(`${key}-01`))) throw new Error('Canonical utility results contain an invalid period.');
  const inspect = prepareCalendarizedObservations(meter, readings, source, selectedKeys);
  const inputField = utilityInputField(source, meter);
  const usesOtherEnergyCoverage = meter.source === 'Other' && meterHasEnergyUse(meter)
    && (source.measure === 'energy' || source.measure === 'consumption' && inputField === 'totalEnergyUse');
  // Unit ownership is supplied by the request's already-projected meter, not the ambient workspace.
  const from = source.measure === 'energy' ? projected?.energyUnit : source.measure === 'consumption' ? projected?.consumptionUnit : undefined;
  const savedUnitError = utilityInputUnitError(source, meter, from);
  const quantity = from && new ConvertValue(undefined, '', '').getUnit(from)?.measure;
  const pinned = quantity && source.settings?.quantityUnits?.[quantity] || (source.settings?.unit?.kind === 'pinned' ? source.settings.unit.value : undefined);
  if (!savedUnitError && pinned && from) {
    const conversion = new ConvertValue(1, from, pinned);
    if (conversion.hasError || !Number.isFinite(conversion.convertedValue)) throw new Error(`Cannot convert ${from} to ${pinned}. Choose compatible units.`);
  }
  if (source.measure === 'cost' && pinned && pinned !== 'USD') throw new Error('Costs use canonical USD; currency conversion is unavailable.');
  if (source.measure.endsWith('emissions') && pinned && pinned !== 'tonne CO2e') throw new Error('Emissions retain canonical tonne CO2e units.');
  if (source.measure === 'energy' && projected) {
    const requested = source.settings?.energyTreatment?.kind === 'pinned' ? source.settings.energyTreatment.value === 'source' : projected.energyIsSource;
    if (requested !== projected.energyIsSource) throw new Error('The canonical energy projection does not match the requested site/source treatment.');
  }
  const factorError = source.measure === 'energy' && projected?.energyIsSource && utilitySiteToSourceFactor(meter) === undefined
    ? INVALID_SITE_TO_SOURCE_FACTOR : undefined;
  const inputError = savedUnitError ?? factorError;
  for (const key of actualKeys) {
    const year = Number(key.slice(0, 4)), month = Number(key.slice(5)) - 1;
    const data = monthly?.months.get(key);
    let value = data ? measureValue(data, source) : undefined;
    if (!savedUnitError && pinned && from && from !== pinned && typeof value === 'number') {
      const conversion = new ConvertValue(value, from, pinned);
      value = !conversion.hasError ? conversion.convertedValue : undefined;
    }
    const evidence = inspect(year, month, value);
    let observation = ownershipInvalid ? unavailableObservation('Saved readings contradict their meter ownership.')
      : monthly?.duplicates.has(key) ? unavailableObservation('Duplicate canonical monthly results cannot be safely aggregated.')
      : evidence.observation;
    if (inputError && observation.state !== 'excluded') observation = unavailableObservation(inputError);
    const candidates = evidence.candidates;
    if (observation.state === 'observed' && !meter.canBeNegative && source.measure !== 'cost'
      && candidates.some(reading => reading[inputField] < 0)) observation = unavailableObservation('Negative usage is invalid for this meter.');
    if (observation.state === 'observed' && usesOtherEnergyCoverage && data?.hasMeterData === false) {
      observation = unavailableObservation('The canonical calculation could not verify the recorded energy for this month.');
    }
    if (observation.state !== 'excluded' && source.measure.endsWith('emissions')) {
      const emissionsError = emissionsInputError(snapshot, meter, candidates, source, year, projectionEvidence);
      if (emissionsError) observation = unavailableObservation(emissionsError);
    }
    if (data?.readingType === 'mixed') record(meter, key, 'Mixed measured and estimated bill contributions.');
    else if (data?.readingType === 'estimated') record(meter, key, 'Estimated saved bill contributions.');
    if (meter.noLongerInUse) record(meter, key, 'Retired meter: historical observations retained.');
    if (observation.state !== 'observed') record(meter, key, observation.reason);
    observations.set(key, observation);
  }
  return observations;
}

function measureValue(month: MonthlyData, source: UtilityVisualizationSource): number | undefined {
  return source.measure === 'energy' ? month.energyUse : source.measure === 'consumption' ? month.energyConsumption
    : source.measure === 'cost' ? month.energyCost : source.measure === 'location-emissions' ? month.totalWithLocationEmissions
      : source.measure === 'market-emissions' ? month.totalWithMarketEmissions : undefined;
}

function combineObservations(values: readonly VisualizationObservation[]): VisualizationObservation {
  if (values.length && values.every(value => value.state === 'excluded')) return unavailableObservation([...new Set(values.map(value => value.state === 'excluded' ? value.reason : ''))].join(' '), 'excluded');
  return aggregateUtilityObservations(values);
}

function emissionsInputError(snapshot: AccountWorkspaceSnapshot, meter: IdbUtilityMeter, readings: readonly IdbUtilityMeterData[],
  source: UtilityVisualizationSource, year: number, projectionEvidence?: UtilityProjectionEvidence): string | undefined {
  if (projectionEvidence?.includeEmissions !== true)
    return 'Emissions were not included in the authoritative meter projection.';
  return utilityEmissionsInputError(snapshot, meter, readings, { measure: source.measure === 'market-emissions' ? 'market-emissions' : 'location-emissions',
    year, emissionsRates: projectionEvidence.emissionsRates ?? snapshot.customEmissions });
}

function compressPeriods(keys: readonly string[]): string {
  const output: string[] = [];
  let first: string | undefined, last: string | undefined;
  const ordinal = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5));
  const flush = () => { if (first) output.push(first === last ? first : `${first} through ${last}`); };
  for (const key of keys) {
    if (!first) first = last = key;
    else if (ordinal(key) === ordinal(last!) + 1) last = key;
    else { flush(); first = last = key; }
  }
  flush(); return output.join(', ');
}

/** Meter-level evidence: changing displayed measures or hidden traces cannot move the cutoff. */
export function latestUtilityHistoryMonth(snapshot: AccountWorkspaceSnapshot, selected: readonly IdbUtilityMeter[], projections: readonly CalanderizedMeter[]): string | undefined {
  let latest: string | undefined;
  const readingsByMeter = indexReadings(snapshot.meterData);
  const counts = new Map<string, number>();
  for (const item of projections) counts.set(item.meter.guid, (counts.get(item.meter.guid) ?? 0) + 1);
  const canonicalByMeter = indexCanonicalMeters(projections);
  for (const meter of selected) {
    if (meter.accountId !== snapshot.account.guid || !snapshot.facilities.some(facility => facility.guid === meter.facilityId && facility.accountId === snapshot.account.guid)) continue;
    const projected = canonicalByMeter.get(meter.guid);
    if (!projected || counts.get(meter.guid) !== 1) continue;
    const index = indexCalendarizedMonths(projected.monthlyData);
    if (index.invalid) continue;
    const keys = new Set(index.keys);
    for (const measure of ['energy', 'consumption', 'cost'] as const) {
      const source: UtilityVisualizationSource = { id: 'ytd-anchor', kind: 'utility', measure, aggregation: 'none', groupBy: 'meter', dataMode: 'calendarized', selectionMode: 'meter' };
      if (!utilityMeterEligible(meter, source)) continue;
      try {
        const result = projectMeter(snapshot, source, meter, projected, readingsByMeter.get(meter.guid) ?? noReadings, () => {}, keys);
        for (const [key, observation] of result) if (observation.state === 'observed' && (!latest || key > latest.slice(0, 7)))
          latest = monthRange(Number(key.slice(0, 4)), Number(key.slice(5)) - 1).end;
      } catch { /* Another usable quantity can still establish this meter's calendarized history. */ }
    }
  }
  return latest;
}
