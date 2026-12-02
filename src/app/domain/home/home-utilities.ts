import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { HomeDisplayDefaults, HomeDisplayKey, HomeOwner, HomeWidget } from './home-dashboard';
import { homeChartDisplay, applyHomeChartDisplay } from './home-chart-display';
import { createVisualizationDefinition, type VisualizationDefinition, type UtilityVisualizationSource, type VisualizationScope } from '../visualizations/visualization-definition';
import { projectVisualizationDisplaySettings } from '../visualizations/visualization-display-settings';
import { utilityCapabilities } from '../visualizations/utility/utility-capabilities';
import { utilityMeterEligible } from '../visualizations/utility/utility-catalog';
import { aggregateUtilityObservations, unavailableObservation } from '../visualizations/utility/utility-quality';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import type { VisualizationObservation, VisualizationSourceRequest, VisualizationSourceResolution } from '../visualizations/visualization-source-provider';

export type HomeUtilityMeasure = 'energy' | 'cost' | 'emissions' | 'water';
export type HomeUtilityWidget = Extract<HomeWidget, { kind: 'summary' | 'table' | 'utility-chart' }>;
export function homeUtilityScope(owner: HomeOwner, snapshot: AccountWorkspaceSnapshot): VisualizationScope {
  const facilityGuids = snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' ? owner.guid === snapshot.account.guid : f.guid === owner.guid)).map(f => f.guid);
  return owner.kind === 'account' ? {kind: 'portfolio', facilityGuids} : {kind: 'facility', facilityGuid: owner.guid, facilityGuids};
}
export function homeUtilityMeters(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, measure: HomeUtilityMeasure): readonly Readonly<IdbUtilityMeter>[] {
  const facilities = snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' ? owner.guid === snapshot.account.guid : f.guid === owner.guid));
  return snapshot.meters.filter(m => m.accountId === snapshot.account.guid && facilities.some(f => f.guid === m.facilityId)
    && (measure === 'water' ? ['Water Intake', 'Water Discharge'].includes(m.source)
      : measure === 'cost' || utilityMeterEligible(m, { measure: measure === 'energy' ? 'energy' : 'market-emissions' } as UtilityVisualizationSource)));
}
export function homeUtilityWidgetInheritance(widget: HomeUtilityWidget): readonly HomeDisplayKey[] {
  return homeUtilityInheritance(widget.settings.measure).filter(key => key !== 'period' || widget.settings.period === 'utility-window');
}
export function homeUtilityInheritance(measure: HomeUtilityMeasure): readonly HomeDisplayKey[] {
  return ['period', ...(measure === 'energy' || measure === 'water' ? ['units' as const] : []),
    ...(measure === 'energy' ? ['energyTreatment' as const] : measure === 'emissions' ? ['emissionsTreatment' as const] : [])];
}
/** Home stores an owner-qualified recipe, while current meter identities exist only in the request. */
export function homeUtilityDefinition(widget: HomeUtilityWidget, owner: HomeOwner, snapshot: AccountWorkspaceSnapshot, dashboard: HomeDisplayDefaults) {
  const measure = widget.settings.measure;
  const unavailable = (message: string) => ({ state: 'unavailable' as const, message: `${message} Saved settings are retained. Review display controls or replace this widget with a supported utility-window view.` });
  const history = widget.kind === 'utility-chart' && widget.settings.view === 'emissions-annual';
  if (widget.kind === 'utility-chart' && widget.settings.view.startsWith('facility-') && owner.kind !== 'account') return unavailable('Facility comparisons require an account dashboard.');
  if (widget.kind === 'table' && !['utility-detail', 'utility-summary'].includes(widget.settings.view)) return unavailable('Choose a measured utility summary or detail table.');
  if (widget.settings.period !== 'utility-window' && !(history && widget.settings.period === 'all-years')) return unavailable('This summary/table requires an inclusive monthly utility window.');
  if (measure === 'emissions' && !snapshot.account.displayEmissions) return unavailable('Emissions are disabled in account Goals settings.');
  const meters = homeUtilityMeters(snapshot, owner, measure);
  if (!meters.length) return { state: 'setup-required' as const, message: 'No eligible meters exist for this owner. Add or upload utility data in Data.' };
  const base = createVisualizationDefinition('Home utility observations', snapshot.account.guid,
    owner.kind === 'account' ? { kind: 'all' } : { kind: 'fixed', facilityGuids: [owner.guid] }, 'utility');
  const primary: UtilityVisualizationSource = { id: 'usage', kind: 'utility', measure: measure === 'water' ? 'consumption' : measure === 'emissions' ? 'market-emissions' : measure,
    dataMode: 'calendarized', groupBy: 'meter', aggregation: 'none', selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: meters.map(m => m.guid) } };
  const definition: VisualizationDefinition = { ...base, sources: [primary, ...(measure !== 'cost' ? [{ ...primary, id: 'cost', measure: 'cost' as const }] : [])],
    period: history ? {kind: 'all-history'} : { kind: 'rolling', count: 12, unit: 'month', anchor: 'latest-data', basis: 'calendar', includeIncomplete: false },
    displaySettings: measure === 'energy' ? { units: { energy: { kind: 'owner' } }, energyTreatment: {kind: 'owner'} } : measure === 'water' ? { units: { volume: { kind: 'owner' } } } : {},
    chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'line', stack: 'none' }, series: [{id: 'usage-series', sourceId: 'usage', metric: primary.measure, axis: 'left'}, ...(measure !== 'cost' ? [{id: 'cost-series', sourceId: 'cost', metric: 'cost', axis: 'left' as const}] : [])] };
  const controls = { inherit: widget.inherit ?? homeUtilityWidgetInheritance(widget), overrides: widget.overrides ?? {} };
  const quantities = measure === 'energy' ? ['energy'] : measure === 'water' ? ['volume'] : [];
  const display = homeChartDisplay(controls, dashboard, new Set(quantities));
  if (Object.keys(display.displaySettings?.units ?? {}).some(key => !quantities.includes(key))) return unavailable('These units do not apply to this utility measure.');
  const applied = applyHomeChartDisplay(definition, display, definition.sources.map(source => utilityCapabilities(source as UtilityVisualizationSource)));
  if (applied.state !== 'ready') return unavailable(applied.message);
  const period = applied.definition.period;
  if (history && period.kind !== 'all-history') return unavailable('Annual categories retain all saved fiscal history, independently of the utility window.');
  if (!history && period.kind !== 'fixed' && period.kind !== 'rolling') return unavailable('Use fixed whole months or a rolling monthly window.');
  if (period.kind === 'fixed' && (period.basis !== 'calendar' || civilMonthRange(civilMonthIndex(period.start)).start !== period.start || civilMonthRange(civilMonthIndex(period.end)).end !== period.end))
    return unavailable('Partial-month/fiscal overrides are not supported by these monthly comparisons.');
  if (period.kind === 'rolling' && (period.basis !== 'calendar' || period.includeIncomplete)) return unavailable('Use completed calendar-month windows.');
  const record = owner.kind === 'account' ? snapshot.account : snapshot.facilities.find(f => f.guid === owner.guid)!;
  if (history && record.fiscalYear !== 'calendarYear' && (record.fiscalYear !== 'nonCalendarYear' || !Number.isInteger(record.fiscalYearMonth) || record.fiscalYearMonth < 0 || record.fiscalYearMonth > 11 || typeof record.fiscalYearCalendarEnd !== 'boolean')) return unavailable('The owner fiscal calendar is invalid. Review owner Settings before using annual history.');
  const settings = applied.definition.displaySettings ?? {};
  const units = Object.fromEntries(Object.entries(settings.units ?? {}).map(([quantity, binding]) => [quantity, binding.kind === 'owner'
    ? {kind: 'pinned' as const, value: quantity === 'energy' ? record.energyUnit : record.volumeLiquidUnit} : binding]));
  const energyTreatment = settings.energyTreatment?.kind === 'owner' ? {kind: 'pinned' as const, value: record.energyIsSource ? 'source' as const : 'site' as const} : settings.energyTreatment;
  const projected = projectVisualizationDisplaySettings({...applied.definition, displaySettings: {...settings, units, ...(energyTreatment ? {energyTreatment} : {})}}, snapshot);
  const expanded = { ...projected, sources: meters.flatMap(meter => projected.sources.flatMap(source => source.kind === 'utility' ? [{ ...source, id: `${source.id}:${meter.guid}`, selection: {kind: 'fixed' as const, resource: 'meter' as const, guids: [meter.guid]} }] : [])) };
  if (measure === 'emissions') for (const meter of meters) { const source = expanded.sources.find(s => s.id === `usage:${meter.guid}`)!; expanded.sources.push({...source, id: `alternative:${meter.guid}`, measure: source.measure === 'market-emissions' ? 'location-emissions' : 'market-emissions'}); }
  return { state: 'ready' as const, history, definition: { ...expanded, series: expanded.sources.map(source => ({id: `${source.id}:series`, sourceId: source.id, metric: source.measure, resourceGuid: source.selection.guids[0], axis: 'left' as const})) }, meters, measure, inherit: controls.inherit };
}
export function homeUtilityWindow(definition: VisualizationDefinition, dates: VisualizationSourceRequest['dateContext']) {
  const period = definition.period;
  if (period.kind === 'fixed') return { start: period.start, end: period.end };
  if (period.kind !== 'rolling') return undefined;
  const anchor = period.anchor === 'latest-data' ? dates.latestDataDate : dates.calendarDate;
  if (!anchor) return undefined;
  const last = civilMonthIndex(anchor) - (period.anchor === 'calendar' ? 1 : 0);
  const first = last - period.count * (period.unit === 'year' ? 12 : 1) + 1;
  return first >= 12 && last <= 119999 ? { start: civilMonthRange(first).start, end: civilMonthRange(last).end } : undefined;
}

export type HomeUtilityEvidence = readonly { readonly meterGuid: string; readonly result: VisualizationSourceResolution }[];
export function homeUtilitySum(values: readonly VisualizationObservation[]): VisualizationObservation {
  const total = aggregateUtilityObservations(values);
  return total.state === 'observed' && !Number.isFinite(total.value) ? unavailableObservation('The compatible subtotal is nonfinite.') : total;
}
export interface HomeUtilityMetric {
  readonly unit: string;
  readonly total: VisualizationObservation;
  readonly latest: VisualizationObservation;
  readonly previous: VisualizationObservation;
  readonly average: VisualizationObservation;
  readonly previousDelta: VisualizationObservation;
  readonly averageDelta: VisualizationObservation;
  readonly observed: number;
  readonly expected: number;
  readonly excluded: number;
}
export interface HomeUtilityRow {
  readonly id: string; readonly label: string; readonly facilityGuid?: string; readonly meterGuid?: string;
  readonly source: string; readonly group: string; readonly meterCount: number;
  readonly usage: HomeUtilityMetric; readonly cost: HomeUtilityMetric;
}
export function homeUtilityResolved(result: VisualizationSourceResolution | undefined) {
  return result?.state === 'ready' || result?.state === 'empty' ? result.resolved : undefined;
}
export function homeUtilityObservation(evidence: HomeUtilityEvidence | undefined, meterGuid: string, month: string): VisualizationObservation {
  const result = evidence?.find(entry => entry.meterGuid === meterGuid)?.result;
  const resolved = homeUtilityResolved(result), series = resolved?.series.find(s => s.resourceGuid === meterGuid);
  return series && resolved?.data.kind === 'time-series' ? resolved.data.rows.find(row => row.start.slice(0, 7) === month)?.values[series.id]
    ?? unavailableObservation('No observation for this month.') : unavailableObservation(result && 'message' in result ? result.message : 'No usable utility observation.');
}
/** Preserve D2's denominator and comparison-minus-latest signs, adding explicit observation quality. */
export function homeUtilityMetric(result: HomeUtilityEvidence | undefined, meters: readonly Readonly<IdbUtilityMeter>[], range: { start: string; end: string }): HomeUtilityMetric {
  const first = civilMonthIndex(range.start), last = civilMonthIndex(range.end), count = last - first + 1;
  if (count < 1 || count > 12000 || count * meters.length > 250000) { const missing = unavailableObservation('The requested monthly window is too large or invalid.'); return {unit: 'Unavailable unit', total: missing, latest: missing, previous: missing, average: missing, previousDelta: missing, averageDelta: missing, observed: 0, expected: 0, excluded: 0}; }
  const entries = meters.flatMap(m => Array.from({ length: count }, (_, index) => homeUtilityObservation(result, m.guid, civilMonthRange(first + index).start.slice(0, 7))));
  const total = homeUtilitySum(entries);
  const latest = homeUtilitySum(meters.map(m => homeUtilityObservation(result, m.guid, range.end.slice(0, 7))));
  const previous = homeUtilitySum(meters.map(m => homeUtilityObservation(result, m.guid, civilMonthRange(last - 12).start.slice(0, 7))));
  const average: VisualizationObservation = total.state === 'observed' ? { ...total, value: total.value / count } : total;
  const delta = (a: VisualizationObservation, b: VisualizationObservation): VisualizationObservation => a.state === 'observed' && b.state === 'observed' && Number.isFinite(a.value - b.value)
    ? { ...a, value: a.value - b.value, partial: a.partial || b.partial } : unavailableObservation('Both comparison values are required.');
  const units = [...new Set(result?.flatMap(entry => homeUtilityResolved(entry.result)?.series ?? []).filter(s => meters.some(m => m.guid === s.resourceGuid)).map(s => s.unit) ?? [])];
  if (units.length > 1) { const missing = unavailableObservation('Incompatible units cannot form a subtotal.'); return {unit: units.join(' / '), total: missing, latest: missing, previous: missing, average: missing, previousDelta: missing, averageDelta: missing, observed: entries.filter(v => v.state === 'observed').length, expected: entries.filter(v => v.state !== 'excluded').length, excluded: entries.filter(v => v.state === 'excluded').length}; }
  return { unit: units.length === 1 ? units[0] : 'Unavailable unit', total, latest, previous, average,
    previousDelta: delta(previous, latest), averageDelta: delta(average, latest),
    observed: entries.filter(v => v.state === 'observed').length, expected: entries.filter(v => v.state !== 'excluded').length, excluded: entries.filter(v => v.state === 'excluded').length };
}
export function homeUtilityRows(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, measure: HomeUtilityMeasure, primary: HomeUtilityEvidence | undefined,
  cost: HomeUtilityEvidence | undefined, range: { start: string; end: string }, grouping: 'total' | 'detail' | 'source' | 'subtype'): HomeUtilityRow[] {
  const meters = homeUtilityMeters(snapshot, owner, measure), series = primary?.flatMap(entry => homeUtilityResolved(entry.result)?.series ?? []);
  const buckets = new Map<string, Readonly<IdbUtilityMeter>[]>();
  for (const meter of meters) {
    const unit = series?.find(s => s.resourceGuid === meter.guid)?.unit ?? 'Unavailable unit';
    const direction = measure === 'water' ? meter.source : '';
    const group = grouping === 'subtype' ? JSON.stringify([meter.source, meter.source === 'Water Intake' ? meter.waterIntakeType ?? null : meter.waterDischargeType ?? null]) : grouping === 'source' ? meter.source : grouping === 'detail' ? owner.kind === 'account' ? meter.facilityId : meter.guid : 'total';
    const key = JSON.stringify([group, unit, direction]); const bucket = buckets.get(key) ?? []; bucket.push(meter); buckets.set(key, bucket);
  }
  const rows: HomeUtilityRow[] = [...buckets].map(([id, members]) => {
    const first = members[0], facility = snapshot.facilities.find(f => f.guid === first.facilityId), direction = measure === 'water' ? first.source : '';
    const label = grouping === 'subtype' ? `${first.source} · ${first.source === 'Water Intake' ? first.waterIntakeType ?? 'Unspecified subtype' : first.waterDischargeType ?? 'Unspecified subtype'}` : grouping === 'source' ? first.source : grouping === 'detail' ? owner.kind === 'account' ? facility?.name ?? 'Unavailable facility' : first.name : direction || 'Compatible total';
    return { id, label: direction && grouping === 'detail' ? `${label} · ${direction}` : label,
      ...(grouping === 'detail' ? { facilityGuid: first.facilityId, ...(owner.kind === 'facility' ? { meterGuid: first.guid } : {}) } : {}),
      source: [...new Set(members.map(m => m.source))].join(', '),
      group: owner.kind === 'facility' && grouping === 'detail' ? snapshot.meterGroups.find(g => g.guid === first.groupId && g.facilityId === owner.guid)?.name ?? 'Unassigned' : '',
      meterCount: members.length, usage: homeUtilityMetric(primary, members, range), cost: {...homeUtilityMetric(measure === 'cost' ? primary : cost, members, range), unit: 'USD'} };
  });
  if (owner.kind === 'account' && grouping === 'detail') for (const facility of snapshot.facilities.filter(f => f.accountId === snapshot.account.guid)) {
    if (!rows.some(row => row.facilityGuid === facility.guid)) rows.push({id: `empty:${facility.guid}`, label: facility.name || 'Unnamed facility', facilityGuid: facility.guid, source: 'No eligible meters', group: '', meterCount: 0, usage: homeUtilityMetric(primary, [], range), cost: {...homeUtilityMetric(cost, [], range), unit: 'USD'}});
  }
  return rows;
}

/** Water consumption directions are distinct columns; recorded costs may add across directions once. */
export function homeWaterFacilities(snapshot: AccountWorkspaceSnapshot, primary: HomeUtilityEvidence, cost: HomeUtilityEvidence | undefined, range: {start: string; end: string}) {
  const meters = homeUtilityMeters(snapshot, {kind: 'account', guid: snapshot.account.guid}, 'water');
  return snapshot.facilities.filter(f => f.accountId === snapshot.account.guid).map(facility => {
    const owned = meters.filter(m => m.facilityId === facility.guid);
    return {facility, intake: homeUtilityMetric(primary, owned.filter(m => m.source === 'Water Intake'), range),
      discharge: homeUtilityMetric(primary, owned.filter(m => m.source === 'Water Discharge'), range), cost: {...homeUtilityMetric(cost, owned, range), unit: 'USD'}};
  });
}
