import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { UtilityVisualizationSource, VisualizationPeriod, VisualizationScope } from '../visualizations/visualization-definition';
import type { VisualizationObservation, VisualizationSourceResolution } from '../visualizations/visualization-source-provider';
import { fiscalRange, fiscalYear, validCivil, type UtilityCalendar } from '../visualizations/utility/utility-periods';
import { readingCivil, unavailableObservation } from '../visualizations/utility/utility-quality';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import type { HomeDisplayDefaults, HomeOwner } from './home-dashboard';
import { homeUtilityMeters, homeUtilityResolved, homeUtilitySum } from './home-utilities';

export type FacilityTotalKind = 'energy' | 'water' | 'cost';
export type ObservedUtilityTotal = Extract<VisualizationObservation, { state: 'observed' }>;
export interface HomeMeterGroupTotal {
  readonly id: string;
  readonly name: string;
  readonly observation: VisualizationObservation;
}

export interface FacilityTotalColumn {
  readonly kind: FacilityTotalKind;
  readonly label: string;
  readonly unit: string;
  readonly source?: UtilityVisualizationSource;
}

export function twelveUtilityMonthsThrough(through: string) {
  const last = civilMonthIndex(through);
  return { start: civilMonthRange(last - 11).start, end: civilMonthRange(last).end };
}

function homeTotalsOwner(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner) {
  return owner.kind === 'account' ? snapshot.account
    : snapshot.facilities.find(facility => facility.guid === owner.guid && facility.accountId === snapshot.account.guid);
}

function validFiscalCalendar(record: ReturnType<typeof homeTotalsOwner>) {
  return record?.fiscalYear === 'calendarYear' || record?.fiscalYear === 'nonCalendarYear'
    && Number.isInteger(record.fiscalYearMonth) && record.fiscalYearMonth >= 0 && record.fiscalYearMonth < 12
    && typeof record.fiscalYearCalendarEnd === 'boolean';
}

export function homeFiscalYears(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, measure?: 'energy') {
  const record = homeTotalsOwner(snapshot, owner);
  if (!record || !validFiscalCalendar(record)) return { state: 'error' as const, message: 'Check the fiscal calendar in owner Settings.' };
  const { years } = homeUtilityHistory(snapshot, owner, record, measure);
  const selectable = [...years].filter(year => {
    const range = fiscalRange(year, record);
    return validCivil(range.start) && validCivil(range.end);
  }).sort((a, b) => b - a);
  return { state: 'ready' as const, years: selectable };
}

function homeUtilityHistory(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, calendar?: UtilityCalendar, measure?: 'energy') {
  const meters = homeUtilityMeters(snapshot, owner, 'cost');
  const ownedMeters = new Map(meters.map(meter => [meter.guid, meter]));
  const energy = homeUtilityMeters(snapshot, owner, 'energy').filter(meter => meter.includeInEnergy !== false);
  const intake = meters.filter(meter => meter.source === 'Water Intake');
  const energyGuids = new Set(energy.map(meter => meter.guid));
  const costMeters = new Set<string>();
  const years = new Set<number>();
  let latestReading = '';
  for (const reading of snapshot.meterData) {
    const meter = ownedMeters.get(reading.meterId);
    if (!meter || reading.accountId !== snapshot.account.guid || reading.facilityId !== meter.facilityId) continue;
    const hasCost = Number.isFinite(reading.totalCost);
    if (hasCost) costMeters.add(meter.guid);
    const hasEnergy = energyGuids.has(meter.guid) && Number.isFinite(reading.totalEnergyUse);
    if (hasEnergy || measure !== 'energy' && (hasCost || meter.source === 'Water Intake' && Number.isFinite(reading.totalVolume))) {
      const date = readingCivil(reading);
      if ((calendar || date > latestReading) && validCivil(date)) {
        if (date > latestReading) latestReading = date;
        if (calendar) years.add(fiscalYear(date, calendar));
      }
    }
  }
  return { energy, intake, cost: meters.filter(meter => costMeters.has(meter.guid)), latestReading, years };
}

export function homeFacilityTotalPlan(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, calendarDate: string, display: HomeDisplayDefaults = {}) {
  const record = homeTotalsOwner(snapshot, owner);
  const { energy, intake, cost, latestReading } = homeUtilityHistory(snapshot, owner);
  const energyUnit = display.displaySettings?.units?.energy;
  const volumeUnit = display.displaySettings?.units?.volume;
  const treatment = display.displaySettings?.energyTreatment;
  const source = (id: FacilityTotalKind, measure: UtilityVisualizationSource['measure'], eligible: readonly Readonly<IdbUtilityMeter>[]): UtilityVisualizationSource | undefined =>
    eligible.length ? {
      id, kind: 'utility', measure, dataMode: 'calendarized', groupBy: 'meter', aggregation: 'none',
      ...(id === 'energy' ? { settings: { unit: energyUnit, energyTreatment: treatment } }
        : id === 'water' ? { settings: { unit: volumeUnit } } : {}),
      selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: eligible.map(meter => meter.guid) }
    } : undefined;

  const columns: FacilityTotalColumn[] = [
    { kind: 'energy', label: 'Energy consumption', unit: energyUnit?.kind === 'pinned' ? energyUnit.value : record?.energyUnit ?? '', source: source('energy', 'energy', energy) },
    ...(intake.length ? [{ kind: 'water' as const, label: 'Water consumption', unit: volumeUnit?.kind === 'pinned' ? volumeUnit.value : record?.volumeLiquidUnit ?? '', source: source('water', 'consumption', intake) }] : []),
    ...(cost.length ? [{ kind: 'cost' as const, label: 'Cost', unit: 'USD', source: source('cost', 'cost', cost) }] : [])
  ];
  const requested = display.period;
  if (requested?.kind === 'fiscal-year') {
    const range = record && validFiscalCalendar(record) ? fiscalRange(requested.year, record) : undefined;
    if (!range || !validCivil(range.start) || !validCivil(range.end)) {
      return { columns, periodIssue: 'The fiscal-year dates could not be resolved. Check the selected year and the fiscal calendar in owner Settings.' };
    }
    // Resolve against the active owner once so peer map markers use the same dates.
    const period: VisualizationPeriod = { kind: 'fixed', basis: 'fiscal', ...range };
    return { columns, range, period, fiscalYear: requested.year };
  }
  const through = requested?.kind === 'rolling' && requested.anchor === 'calendar'
    ? civilMonthRange(civilMonthIndex(calendarDate) - 1).end : latestReading;
  const range = requested?.kind === 'fixed' ? { start: requested.start, end: requested.end }
    : requested?.kind !== 'all-history' && through ? twelveUtilityMonthsThrough(through) : undefined;
  const period: VisualizationPeriod | undefined = requested?.kind === 'all-history' ? requested
    : range ? { kind: 'fixed', basis: 'calendar', ...range } : undefined;
  return { columns, range, period };
}

/** Roll up the same signed meter observations to group, facility and owner totals. */
export function homeFacilityTotals(snapshot: AccountWorkspaceSnapshot, source: UtilityVisualizationSource, scope: VisualizationScope, result?: VisualizationSourceResolution) {
  const resolved = homeUtilityResolved(result);
  const rows = resolved?.data.kind === 'time-series' ? resolved.data.rows : undefined;
  if (source.selection?.kind !== 'fixed' || (resolved && !rows) || (result && result.state !== 'empty' && !resolved)) return undefined;
  const seriesByMeter = new Map(resolved?.series.map(series => [series.resourceGuid, series.id]));
  if (new Set(resolved?.series.map(series => series.unit)).size > 1) return undefined;
  const selected = new Set(source.selection.guids);
  const ownedFacilities = new Set(scope.facilityGuids);
  const buckets = new Map<string, Map<string, { name: string; observations: VisualizationObservation[] }>>();
  const groupKey = (facility: string, group: string) => JSON.stringify([facility, group]);
  const groups = new Map(snapshot.meterGroups.filter(group => group.accountId === snapshot.account.guid)
    .map(group => [groupKey(group.facilityId, group.guid), group]));
  for (const meter of snapshot.meters) {
    if (meter.accountId !== snapshot.account.guid || !ownedFacilities.has(meter.facilityId) || !selected.has(meter.guid)) continue;
    const series = seriesByMeter.get(meter.guid);
    const observation = series && rows
      ? homeUtilitySum(rows.map(row => row.values[series] ?? unavailableObservation('No observation for this month.')))
      : unavailableObservation('No observations for this meter.');
    const group = meter.groupId ? groups.get(groupKey(meter.facilityId, meter.groupId)) : undefined;
    const facility = buckets.get(meter.facilityId) ?? new Map<string, { name: string; observations: VisualizationObservation[] }>();
    const id = JSON.stringify([meter.facilityId, group?.guid ?? null]);
    const bucket = facility.get(id) ?? { name: group ? group.name || 'Unnamed meter group' : 'Unassigned meters', observations: [] };
    bucket.observations.push(observation);
    facility.set(id, bucket);
    buckets.set(meter.facilityId, facility);
  }
  const groupTotals = new Map<string, readonly HomeMeterGroupTotal[]>();
  const facilities = new Map<string, ObservedUtilityTotal>();
  const facilityObservations: VisualizationObservation[] = [];
  for (const [facilityGuid, facility] of buckets) {
    const grouped = [...facility.entries()].map(([id, group]) => ({ id, name: group.name, observation: homeUtilitySum(group.observations) }));
    const total = homeUtilitySum(grouped.map(group => group.observation));
    groupTotals.set(facilityGuid, grouped);
    facilityObservations.push(total);
    if (total.state === 'observed') facilities.set(facilityGuid, total);
  }
  const total = homeUtilitySum(facilityObservations);
  return { total: total.state === 'observed' ? total : undefined, facilities, groupTotals, periods: resolved?.periods ?? [] };
}
