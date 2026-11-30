import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { CalanderizedMeter, MonthlyData } from '@data/models/calanderization';
import type { HomeOwner, HomeUtilityChartSettings } from './home-dashboard';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { homeUtilityMeters, homeUtilityMetric, homeUtilityResolved, type HomeUtilityEvidence, type HomeUtilityMetric } from './home-utilities';
import { unavailableObservation } from '../visualizations/utility/utility-quality';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import { fiscalRange, fiscalYear } from '../visualizations/utility/utility-periods';

export const HOME_UTILITY_CHART_LABELS: Record<HomeUtilityChartSettings['view'], string> = {
  'facility-source': 'Facility comparison by utility source', 'water-subtypes': 'Water consumption by saved subtype',
  'facility-subtype': 'Facility comparison by water subtype', 'emissions-categories': 'Emissions by category',
  'emissions-monthly': 'Monthly emissions by category', 'facility-category': 'Facility comparison by emissions category', 'emissions-annual': 'Annual emissions by category'
};
export const HOME_EMISSIONS_CATEGORIES = [
  {id: 'stationaryEmissions', label: 'Scope 1: Stationary', flag: 'showStationaryEmissions'},
  {id: 'mobileTotalEmissions', label: 'Scope 1: Mobile', flag: 'showMobileEmissions'},
  {id: 'fugitiveEmissions', label: 'Scope 1: Fugitive', flag: 'showFugitiveEmissions'},
  {id: 'processEmissions', label: 'Scope 1: Process', flag: 'showProcessEmissions'},
  {id: 'otherScope2Emissions', label: 'Scope 2: Other', flag: 'showOtherScope2Emissions'},
  {id: 'electricity', label: 'Scope 2: Electricity', flag: 'showElectricalEmissions'}
] as const;
export type HomeEmissionsCategory = typeof HOME_EMISSIONS_CATEGORIES[number];
function categoryApplies(meter: CalanderizedMeter, category: HomeEmissionsCategory): boolean {
  // Canonical display flags predate purchased-energy categories. Read their existing category fields too,
  // including compressed-air REC deductions in the market electricity category.
  return meter[category.flag] || category.id === 'otherScope2Emissions' && meter.meter.source === 'Other Energy'
    || category.id === 'electricity' && meter.meter.source === 'Other Energy' && meter.meter.fuel === 'Purchased Compressed Air';
}
/** Category fields already contain authoritative emissions; eligibility/quality comes from the utility provider. */
export function homeCategoryEvidence(evidence: HomeUtilityEvidence, canonical: readonly CalanderizedMeter[], category: HomeEmissionsCategory, basis: 'market' | 'location'): HomeUtilityEvidence {
  return evidence.flatMap(entry => {
    const meter = canonical.find(m => m.meter.guid === entry.meterGuid);
    if (!meter || !categoryApplies(meter, category)) return [];
    const resolved = homeUtilityResolved(entry.result);
    if (!resolved || resolved.data.kind !== 'time-series') return [entry];
    const data = resolved.data, months = new Map(meter.monthlyData.map(m => [`${m.year}-${String(m.monthNumValue + 1).padStart(2, '0')}`, m]));
    const field: keyof MonthlyData = category.id === 'electricity' ? basis === 'market' ? 'marketElectricityEmissions' : 'locationElectricityEmissions' : category.id;
    return [{...entry, result: {...entry.result, resolved: {...resolved, data: {...data, rows: data.rows.map(row => ({...row, values: Object.fromEntries(Object.entries(row.values).map(([id, observation]) => {
      const month = months.get(row.start.slice(0, 7));
      const value = month?.[field];
      return [id, observation.state === 'observed' && typeof value === 'number' && Number.isFinite(value) ? {...observation, value} : observation.state === 'observed' ? unavailableObservation('The canonical category value is missing or nonfinite.') : observation];
    }))}))}}} as typeof entry.result}];
  });
}
export interface HomeDimensionCell { readonly metric: HomeUtilityMetric }
export interface HomeDimensionPanel {
  readonly id: string; readonly title: string; readonly unit: string;
  readonly series: readonly {readonly id: string; readonly label: string}[];
  readonly rows: readonly {readonly id: string; readonly label: string; readonly start: string; readonly end: string; readonly cells: readonly HomeDimensionCell[]}[];
}
export interface HomeEmissionInputs { readonly canonical: readonly CalanderizedMeter[]; readonly market: HomeUtilityEvidence; readonly location: HomeUtilityEvidence }
export function homeCategoryRows(inputs: HomeEmissionInputs, meters: readonly Readonly<IdbUtilityMeter>[], range: {start: string; end: string}) {
  return HOME_EMISSIONS_CATEGORIES.map(category => ({id: category.id, label: category.label,
    market: homeUtilityMetric(homeCategoryEvidence(inputs.market, inputs.canonical, category, 'market'), meters.filter(m => inputs.canonical.some(c => c.meter.guid === m.guid && categoryApplies(c, category))), range),
    location: homeUtilityMetric(homeCategoryEvidence(inputs.location, inputs.canonical, category, 'location'), meters.filter(m => inputs.canonical.some(c => c.meter.guid === m.guid && categoryApplies(c, category))), range)}));
}
/** Selected-period facility comparisons are separate from all-history fiscal presentations. */
export function homeDimensionPanels(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, settings: HomeUtilityChartSettings, primary: HomeUtilityEvidence,
  range: {start: string; end: string}, emissions?: HomeEmissionInputs): HomeDimensionPanel[] {
  const meters = homeUtilityMeters(snapshot, owner, settings.measure), facilities = snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' || f.guid === owner.guid));
  if (settings.measure === 'emissions' && !emissions) return [];
  const units = [...new Set(primary.flatMap(entry => homeUtilityResolved(entry.result)?.series.map(s => s.unit) ?? []))];
  if (!units.length) units.push('Unavailable unit');
  const directions = settings.measure === 'water' ? ['Water Intake', 'Water Discharge'] : [''];
  return directions.flatMap(direction => units.map(unit => {
    const unitMeters = meters.filter(m => (!direction || m.source === direction) && (homeUtilityResolved(primary.find(e => e.meterGuid === m.guid)?.result)?.series.some(s => s.unit === unit) ?? unit === units[0]));
    const category = settings.measure === 'emissions';
    const subtype = settings.measure === 'water';
    const key = (meter: Readonly<IdbUtilityMeter>) => subtype ? JSON.stringify([meter.source, meter.source === 'Water Intake' ? meter.waterIntakeType ?? null : meter.waterDischargeType ?? null]) : meter.source;
    const label = (meter: Readonly<IdbUtilityMeter>) => subtype ? (meter.source === 'Water Intake' ? meter.waterIntakeType : meter.waterDischargeType) ?? 'Unspecified subtype' : meter.source;
    const groups = category ? HOME_EMISSIONS_CATEGORIES.map(c => ({id: c.id as string, label: c.label as string})) : [...new Map(unitMeters.map(m => [key(m), {id: key(m), label: label(m)}])).values()];
    const selectedBasis = primary.some(entry => homeUtilityResolved(entry.result)?.series.some(s => s.metric === 'location-emissions')) ? 'location' : 'market';
    const categoryEvidence = category ? new Map(HOME_EMISSIONS_CATEGORIES.map(c => [c.id as string, homeCategoryEvidence(emissions![selectedBasis], emissions!.canonical, c, selectedBasis)])) : undefined;
    const metric = (members: readonly Readonly<IdbUtilityMeter>[], group: string, period: {start: string; end: string}) => {
      if (category) { const c = HOME_EMISSIONS_CATEGORIES.find(c => c.id === group)!; return homeUtilityMetric(categoryEvidence!.get(c.id), members.filter(m => emissions!.canonical.some(v => v.meter.guid === m.guid && categoryApplies(v, c))), period); }
      return homeUtilityMetric(primary, members.filter(m => key(m) === group), period);
    };
    const facilityView = settings.view.startsWith('facility-');
    let points = facilityView ? facilities.map(f => ({id: f.guid, label: f.name || 'Unnamed facility', members: unitMeters.filter(m => m.facilityId === f.guid), ...range}))
      : [{id: 'selected', label: 'Selected period', members: unitMeters, ...range}];
    if (settings.view === 'emissions-monthly') points = Array.from({length: civilMonthIndex(range.end) - civilMonthIndex(range.start) + 1}, (_, i) => {const period = civilMonthRange(civilMonthIndex(range.start) + i); return {id: period.start, label: period.start.slice(0, 7), members: unitMeters, ...period};});
    if (settings.view === 'emissions-annual') { const record = owner.kind === 'account' ? snapshot.account : facilities[0]; const first = fiscalYear(range.start, record), last = fiscalYear(range.end, record);
      points = Array.from({length: last - first + 1}, (_, i) => ({id: String(first + i), label: `Fiscal ${first + i}`, members: unitMeters, ...fiscalRange(first + i, record)})); }
    return {id: JSON.stringify([direction, unit]), title: `${direction || settings.measure} · ${HOME_UTILITY_CHART_LABELS[settings.view]}${category ? ` · ${selectedBasis} basis` : ''}`, unit,
      series: groups, rows: points.map(point => ({id: point.id, label: point.label, start: point.start, end: point.end, cells: groups.map(group => ({metric: metric(point.members, group.id, point)}))}))};
  }));
}
