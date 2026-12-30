import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { facilityClosureMonthIndex } from '@shared/facility-closure';
import type { VisualizationPeriod } from '../visualizations/visualization-definition';
import type { VisualizationObservation, VisualizationSourceResolution } from '../visualizations/visualization-source-provider';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import { fiscalRange, fiscalYear, validCivil, type UtilityCalendar } from '../visualizations/utility/utility-periods';
import { unavailableObservation } from '../visualizations/utility/utility-quality';
import type { HomeOwner } from './home-dashboard';
import { homeUtilityMeters, homeUtilityResolved } from './home-utilities';
import { homeFiscalWindow, homeFiscalYears, homeMeasuredRange, validHomeFiscalCalendar, type HomeMonthRange } from './home-measured-period';

type Meter = Readonly<IdbUtilityMeter>;
export interface EnergyAmount {
  readonly value?: number;
  readonly partial: boolean;
  readonly observed: number;
  readonly complete: number;
  readonly expected: number;
  readonly includesAnnualAllocation?: true;
  readonly closed?: true;
}
export interface EnergyGroup {
  readonly id: string;
  readonly label: string;
  readonly meters: readonly Meter[];
}
export interface EnergyPoint {
  readonly key: string;
  readonly range: HomeMonthRange;
  readonly inProgress?: boolean;
  readonly values: readonly EnergyAmount[];
}
const MISSING = unavailableObservation('No usable reading for this meter and month.');
const RETIRED = unavailableObservation('The meter was retired before this month.', 'excluded');
type EnergyObservation = VisualizationObservation & { readonly annualAllocation?: number; readonly closed?: true };
const CLOSED: EnergyObservation = {
  ...unavailableObservation('The facility closed before this month.', 'excluded'),
  closed: true
};

export function homeEnergyMeters(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner) {
  return homeUtilityMeters(snapshot, owner, 'energy').filter(meter => meter.includeInEnergy !== false);
}

function facilityClosureMonths(snapshot: AccountWorkspaceSnapshot): ReadonlyMap<string, number | undefined> {
  return new Map(snapshot.facilities.map(facility => [facility.guid, facilityClosureMonthIndex(facility.closureMonth)]));
}

function retiredBefore(meter: Meter, month: number): boolean {
  return !!meter.noLongerInUse && Number.isInteger(meter.noLongerInUseYear) && Number.isInteger(meter.noLongerInUseMonth)
    && month > meter.noLongerInUseYear * 12 + meter.noLongerInUseMonth;
}

function monthlyEvidence(result: VisualizationSourceResolution | undefined, closureMonths: ReturnType<typeof facilityClosureMonths>) {
  const resolved = homeUtilityResolved(result);
  const series = new Map(resolved?.series.map(item => [item.resourceGuid, item.id]));
  const rows = new Map(resolved?.data.kind === 'time-series'
    ? resolved.data.rows.map(row => [civilMonthIndex(row.start), row.values]) : []);
  const annualShares = new Map<string, number | undefined>();

  function recordedValue(meter: Meter, month: number): VisualizationObservation {
    const id = series.get(meter.guid);
    return (id ? rows.get(month)?.[id] : undefined) ?? MISSING;
  }

  function closingYearShare(meter: Meter, closingMonth: number): number | undefined {
    if (meter.meterReadingDataApplication !== 'fullYear') return undefined;
    if (!annualShares.has(meter.guid)) {
      let share: number | undefined;
      // Annual calendarization uses the same measured share in every month of the calendar year.
      for (let month = closingMonth - closingMonth % 12; month <= closingMonth && !retiredBefore(meter, month); month++) {
        const value = recordedValue(meter, month);
        if (value.state !== 'observed') continue;
        share = value.value;
        break;
      }
      annualShares.set(meter.guid, share);
    }
    return annualShares.get(meter.guid);
  }

  function observation(meter: Meter, month: number): EnergyObservation {
    const closed = closureMonths.get(meter.facilityId);
    const afterClosure = closed !== undefined && month > closed;
    if (!afterClosure && !retiredBefore(meter, month)) return recordedValue(meter, month);
    const excluded = afterClosure ? CLOSED : RETIRED;
    if (closed === undefined || Math.floor(month / 12) !== Math.floor(closed / 12)) return excluded;
    const share = closingYearShare(meter, closed);
    return share === undefined ? excluded : { ...excluded, annualAllocation: share };
  }
  function availableMonths(meters: readonly Meter[]) {
    const candidates = new Set(rows.keys());
    for (const meter of meters) {
      const closed = closureMonths.get(meter.facilityId);
      if (closed === undefined || closingYearShare(meter, closed) === undefined) continue;
      // The provider can omit months after retirement. Keep their recorded shares selectable in Home.
      const first = closed - closed % 12;
      for (let month = first; month < first + 12; month++) candidates.add(month);
    }
    const reporting: number[] = [], recorded: number[] = [];
    for (const month of [...candidates].sort((a, b) => a - b)) {
      let hasReporting = false, hasAllocation = false;
      for (const meter of meters) {
        const value = observation(meter, month);
        if (value.state === 'observed') {
          hasReporting = true;
          break;
        }
        if (value.annualAllocation !== undefined) hasAllocation = true;
      }
      if (hasReporting) reporting.push(month);
      if (hasReporting || hasAllocation) recorded.push(month);
    }
    return { reporting, recorded };
  }
  return { observation, availableMonths, units: new Set(resolved?.series.map(item => item.unit)) };
}

export function homeEnergyFiscalYears(snapshot: AccountWorkspaceSnapshot, calendar: UtilityCalendar, meters: readonly Meter[],
  energyResult: VisualizationSourceResolution) {
  const evidence = monthlyEvidence(energyResult, facilityClosureMonths(snapshot));
  return homeFiscalYears(calendar, evidence.availableMonths(meters).recorded);
}

function amount(values: readonly EnergyObservation[]): EnergyAmount {
  let sum = 0, observed = 0, complete = 0, expected = 0;
  let includesAnnualAllocation = false, hasClosure = false;
  for (const value of values) {
    if (value.state === 'observed') {
      sum += value.value;
      observed++;
      if (!value.partial) complete++;
    }
    if (value.state !== 'excluded') expected++;
    // Annual totals keep the existing allocation without counting it as a reporting observation after closure.
    if (value.annualAllocation !== undefined) {
      sum += value.annualAllocation;
      includesAnnualAllocation = true;
    }
    if (value.closed) hasClosure = true;
  }
  const value = (observed || includesAnnualAllocation) && Number.isFinite(sum) ? sum : undefined;
  return { value, partial: value !== undefined && complete < expected, observed, complete, expected,
    ...(includesAnnualAllocation && { includesAnnualAllocation: true }),
    ...(hasClosure && !expected && { closed: true }) };
}

function monthSpan(range: HomeMonthRange) {
  const first = civilMonthIndex(range.start), last = civilMonthIndex(range.end);
  return Array.from({ length: last - first + 1 }, (_, offset) => first + offset);
}

function sourcesFor(meters: readonly Meter[]): EnergyGroup[] {
  return [...new Set(meters.map(meter => meter.source))].sort().map(source =>
    ({ id: source, label: source, meters: meters.filter(meter => meter.source === source) }));
}

/** Use identical reporting meters across both periods. An excluded pair contributes to neither period. */
function comparableMonth(meters: readonly Meter[], observed: ReturnType<typeof monthlyEvidence>['observation'], current: number, prior: number) {
  if (prior < 12) return false;
  let hasObservation = false;
  for (const meter of meters) {
    const a = observed(meter, current), b = observed(meter, prior);
    if (a.state === 'excluded' && b.state === 'excluded') continue;
    if (a.state !== 'observed' || b.state !== 'observed' || a.partial || b.partial) return false;
    hasObservation = true;
  }
  return hasObservation;
}

function comparisonMeters(meters: readonly Meter[], closureMonths: ReturnType<typeof facilityClosureMonths>, through: number) {
  const openFacilities = meters.filter(meter => {
    const closed = closureMonths.get(meter.facilityId);
    return closed === undefined || through <= closed;
  });
  const facilityClosed = openFacilities.length < meters.length;
  return openFacilities.filter(meter => !retiredBefore(meter, through)
    || (!facilityClosed && closureMonths.get(meter.facilityId) === undefined));
}

/** Compare a contiguous fiscal YTD from the first month using one cohort across both ranges. */
function matchedYtd(calendar: UtilityCalendar, through: string, meters: readonly Meter[],
  observation: ReturnType<typeof monthlyEvidence>['observation'], closureMonths: ReturnType<typeof facilityClosureMonths>) {
  if (!validHomeFiscalCalendar(calendar)) return;
  const fiscal = fiscalRange(fiscalYear(through, calendar), calendar);
  if (!validCivil(fiscal.start)) return;
  const start = civilMonthIndex(fiscal.start);
  // A shorter fiscal window can restore meters that closed or retired during the selected period.
  for (let last = civilMonthIndex(through); last >= start; last--) {
    const members = comparisonMeters(meters, closureMonths, last);
    let month = start;
    while (month <= last && comparableMonth(members, observation, month, month - 12)) month++;
    if (month > last) {
      return { current: { start: fiscal.start, end: civilMonthRange(last).end },
        previous: { start: civilMonthRange(start - 12).start, end: civilMonthRange(last - 12).end }, members };
    }
  }
}

export function homeEnergyConsumption(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, meters: readonly Meter[],
  energyResult: VisualizationSourceResolution, costResult: VisualizationSourceResolution | undefined, calendarDate: string, period?: VisualizationPeriod) {
  const record = owner.kind === 'account' ? snapshot.account : snapshot.facilities.find(facility => facility.guid === owner.guid);
  if (!record) return { state: 'error' as const, message: 'The owner’s energy settings are unavailable.' };
  const closureMonths = facilityClosureMonths(snapshot);
  const energy = monthlyEvidence(energyResult, closureMonths), cost = monthlyEvidence(costResult, closureMonths);
  if (energy.units.size > 1) return { state: 'error' as const, message: 'The selected meters use incompatible units. Choose a common energy unit in Home Settings.' };

  const { reporting, recorded } = energy.availableMonths(meters);
  const periodMonths = period?.kind === 'all-history' || period?.kind === 'fiscal-year' ? recorded : reporting;
  const { range, inProgress, periodIssue } = homeMeasuredRange(record, periodMonths, calendarDate, period);
  if (periodIssue) return { state: 'error' as const, message: periodIssue };
  if (!range) return { state: 'empty' as const, message: 'No usable measured energy readings are available for this view.' };
  const count = civilMonthIndex(range.end) - civilMonthIndex(range.start) + 1;
  if (count > 12000 || count * meters.length > 250000)
    return { state: 'error' as const, message: 'This date range is too large. Choose a shorter range in Home Settings.' };

  const sources = sourcesFor(meters);
  const groups: EnergyGroup[] = owner.kind === 'account'
    ? snapshot.facilities.filter(facility => facility.accountId === snapshot.account.guid).map(facility =>
      ({ id: facility.guid, label: facility.name, meters: meters.filter(meter => meter.facilityId === facility.guid) }))
    : meters.map(meter => ({ id: meter.guid, label: meter.name, meters: [meter] }));
  const measured = (members: readonly Meter[], window: HomeMonthRange, read = energy.observation) =>
    amount(monthSpan(window).flatMap(month => members.map(meter => read(meter, month))));
  const periodEnd = civilMonthIndex(range.end);
  const allocationEndsFiscalYear = period?.kind === 'fiscal-year' && recorded.includes(periodEnd) && !reporting.includes(periodEnd);
  const latestMonth = period?.kind === 'all-history' || allocationEndsFiscalYear
    ? reporting.filter(month => month >= civilMonthIndex(range.start) && month <= periodEnd).at(-1) ?? periodEnd : periodEnd;
  const latestRange = civilMonthRange(latestMonth);
  const latest = measured(meters, latestRange);
  const validCalendar = validHomeFiscalCalendar(record);
  const fiscalStart = validCalendar ? fiscalRange(fiscalYear(latestRange.end, record), record).start : undefined;
  const recordedRange = fiscalStart && validCivil(fiscalStart) ? { start: fiscalStart, end: latestRange.end } : undefined;
  const recordedYtd = recordedRange && { range: recordedRange, measured: measured(meters, recordedRange) };
  const ytdRanges = matchedYtd(record, latestRange.end, meters, energy.observation, closureMonths);
  const ytd = ytdRanges && { current: ytdRanges.current, previous: ytdRanges.previous,
    measured: measured(ytdRanges.members, ytdRanges.current), prior: measured(ytdRanges.members, ytdRanges.previous),
    limitedByClosure: ytdRanges.members.length < meters.length };
  const compare = (offset: number) => {
    const month = latestMonth - offset;
    if (month < 12) return;
    const bounds = civilMonthRange(month);
    const members = comparisonMeters(meters, closureMonths, latestMonth);
    const current = measured(members, latestRange), previous = measured(members, bounds);
    const comparable = comparableMonth(members, energy.observation, latestMonth, month);
    const difference = comparable && current.value !== undefined && previous.value !== undefined ? current.value - previous.value : undefined;
    const relative = difference !== undefined && previous.value! > 0 ? difference / previous.value! : undefined;
    return { range: bounds, current, previous, limitedByClosure: members.length < meters.length,
      difference: Number.isFinite(difference) ? difference : undefined, relative: Number.isFinite(relative) ? relative : undefined };
  };
  const unit = energy.units.values().next().value ?? record.energyUnit;
  const rows = (dimensions: readonly EnergyGroup[], window: HomeMonthRange) => dimensions.map(group => measured(group.meters, window));
  const monthly = monthSpan(range).map(month => {
    const bounds = civilMonthRange(month);
    return { key: bounds.start, range: bounds, values: rows(sources, bounds) };
  });
  const annualGroups = owner.kind === 'account' ? groups.filter(group => group.meters.length > 0) : sources;
  const annual: EnergyPoint[] = [];
  if (recorded.length && validCalendar) {
    const first = fiscalYear(civilMonthRange(recorded[0]).start, record);
    const last = fiscalYear(civilMonthRange(recorded.at(-1)!).start, record);
    for (let year = first; year <= last; year++) {
      const window = homeFiscalWindow(record, year, recorded, calendarDate);
      if (window?.range) annual.push({ key: String(year), range: window.range, inProgress: window.inProgress, values: rows(annualGroups, window.range) });
    }
  }
  const previousYear = compare(12), previousMonth = compare(1);
  const ytdRelative = ytd && ytd.measured.value !== undefined && ytd.prior.value !== undefined && ytd.prior.value > 0
    ? (ytd.measured.value - ytd.prior.value) / ytd.prior.value : undefined;

  return { state: 'ready' as const, unit, range, inProgress, latestRange, latest, previousMonth, previousYear, ytd, recordedYtd,
    ytdRelative: Number.isFinite(ytdRelative) ? ytdRelative : undefined,
    validCalendar, total: measured(meters, range), cost: measured(meters, range, cost.observation),
    sources, sourceTotals: rows(sources, range), monthly, annualGroups, annual,
    facilitiesReporting: owner.kind === 'account' ? groups.filter(group => measured(group.meters, latestRange).observed > 0).length : undefined,
    facilitiesExpected: owner.kind === 'account' ? groups.filter(group => measured(group.meters, latestRange).expected > 0).length : undefined,
    details: groups.map(group => ({ id: group.id, label: group.label, sources: [...new Set(group.meters.map(meter => meter.source))].join(', '),
      group: owner.kind === 'facility' ? snapshot.meterGroups.find(item => item.facilityId === owner.guid && item.guid === group.meters[0].groupId)?.name : undefined,
      total: measured(group.meters, range), cost: measured(group.meters, range, cost.observation), latest: measured(group.meters, latestRange),
      ytd: ytd ? measured(group.meters, ytd.current) : undefined })),
    sourceDetails: sources.map(group => {
      const total = measured(group.meters, range);
      return { id: group.id, label: group.label, meterCount: group.meters.length, total,
        average: { ...total, value: total.value === undefined ? undefined : total.value / count },
        cost: measured(group.meters, range, cost.observation), latest: measured(group.meters, latestRange),
        lastYear: previousYear ? measured(group.meters, previousYear.range) : undefined };
    }) };
}
