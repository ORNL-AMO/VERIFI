import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { HomeDisplayDefaults, HomeOwner, HomeWidget } from './home-dashboard';
import { homeChartDisplay } from './home-chart-display';
import { energyUseChartYears, savedEnergyUseYears, projectEnergyUse, projectEnergyUseSource, knownEnergyUseAmount, type ProjectedConsumption } from '../calculations/energy-footprint/energy-use-projection';
import { ConvertValue } from '../calculations/conversions/convertValue';

export interface HomeEquipmentRow {
  readonly id: string; readonly itemGuid: string; readonly facilityGuid: string; readonly groupGuid: string; readonly label: string; readonly facility: string; readonly group: string; readonly type: string;
  readonly year: number; readonly period?: string; readonly calendar: string; readonly unit: string; readonly amount: number | null; readonly partial: boolean;
  readonly sources: readonly ProjectedConsumption[]; readonly message?: string;
}
export function homeEquipmentTotal(rows: readonly HomeEquipmentRow[]) {
  const known = rows.filter(row => row.amount !== null && Number.isFinite(row.amount)), sum = known.reduce((total, row) => total + row.amount!, 0);
  return {amount: known.length && Number.isFinite(sum) ? sum : null, partial: known.length !== rows.length || known.some(row => row.partial),
    observed: rows.reduce((count, row) => count + row.sources.filter(source => source.amount !== null && Number.isFinite(source.amount)).length, 0),
    expected: rows.reduce((count, row) => count + Math.max(1, row.sources.length), 0)};
}
/** Configuration-only Home adapter around the existing saved annual projection, with no measured-data anchor. */
export function homeEquipmentProjection(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, widget: Extract<HomeWidget, {kind: 'table'}>, dashboard: HomeDisplayDefaults) {
  const unavailable = (message: string) => ({state: 'unavailable' as const, message: `${message} Saved settings are retained; review owner Settings or use base widget settings.`});
  if (widget.settings.view !== 'equipment-summary' || widget.settings.measure !== 'energy' || !['latest-equipment-year', 'all-years'].includes(widget.settings.period)) return unavailable('This equipment presentation requires annual energy estimates.');
  const display = homeChartDisplay({inherit: widget.inherit ?? [], overrides: widget.overrides ?? {}}, dashboard, new Set(['energy']));
  if (display.period || display.emissionsTreatment || display.displaySettings?.energyTreatment) return unavailable('Annual equipment estimates cannot adopt monthly windows, emissions or site/source treatment.');
  if (Object.keys(display.displaySettings?.units ?? {}).some(key => key !== 'energy')) return unavailable('Choose compatible energy units for equipment estimates.');
  const record = owner.kind === 'account' ? snapshot.account.guid === owner.guid ? snapshot.account : undefined : snapshot.facilities.find(f => f.guid === owner.guid && f.accountId === snapshot.account.guid);
  if (!record) return unavailable('This equipment owner is unavailable.');
  const binding = display.displaySettings?.units?.energy, unit = binding?.kind === 'pinned' ? binding.value : record.energyUnit;
  if (new ConvertValue(undefined, '', '').getUnit(unit)?.measure !== 'energy') return unavailable('The owner equipment display unit is invalid.');
  const facilities = snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' || f.guid === owner.guid));
  const items = snapshot.energyUseEquipment.filter(item => item.accountId === snapshot.account.guid && facilities.some(f => f.guid === item.facilityId));
  const saved = savedEnergyUseYears(items), years = widget.settings.period === 'all-years' ? energyUseChartYears(items) : saved.slice(-1);
  if (!items.length || !years.length) return {state: 'empty' as const, message: !items.length ? 'No equipment exists for this owner. Add equipment in Energy Uses.' : 'No valid saved equipment fiscal years exist. Review annual settings in Energy Uses.'};
  if (years.length * items.reduce((count, item) => count + Math.max(1, item.utilityData.length), 0) > 250000) return unavailable('This annual equipment history is too large; choose latest saved year.');
  const rows: HomeEquipmentRow[] = years.flatMap(year => items.map(item => {
    const facility = facilities.find(f => f.guid === item.facilityId)!;
    const validCalendar = facility.fiscalYear === 'calendarYear' || facility.fiscalYear === 'nonCalendarYear' && Number.isInteger(facility.fiscalYearMonth) && facility.fiscalYearMonth >= 0 && facility.fiscalYearMonth < 12 && typeof facility.fiscalYearCalendarEnd === 'boolean';
    const projected = validCalendar ? projectEnergyUse(item, facility, year, unit) : undefined;
    const amount = projected ? knownEnergyUseAmount(projected) : null;
    const period = projected?.period.key;
    const validPeriod = period && period.split(' / ').every(value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith('0000'));
    return {id: JSON.stringify([item.guid, year]), itemGuid: item.guid, facilityGuid: facility.guid, groupGuid: snapshot.energyUseGroups.find(g => g.guid === item.energyUseGroupId && g.facilityId === facility.guid && g.accountId === snapshot.account.guid)?.guid ?? 'unavailable', label: item.name || 'Unnamed equipment', facility: facility.name || 'Unnamed facility',
      group: snapshot.energyUseGroups.find(g => g.guid === item.energyUseGroupId && g.facilityId === facility.guid && g.accountId === snapshot.account.guid)?.name ?? 'Unavailable group', type: item.equipmentType,
      year, ...(validPeriod ? {period} : {}), calendar: JSON.stringify([facility.fiscalYear, facility.fiscalYearMonth, facility.fiscalYearCalendarEnd]), unit,
      amount: validPeriod && amount !== null && Number.isFinite(amount) ? amount : null, partial: !validPeriod || projected?.partial !== false, sources: projected?.sources ?? item.utilityData.map((source, index) => projectEnergyUseSource(item, source, index, year, unit)),
      ...(!validPeriod ? {message: 'Invalid fiscal interval; review facility Settings.'} : amount !== null && !Number.isFinite(amount) ? {message: 'The annual total is nonfinite.'} : {})};
  }));
  const subtotals = [...new Set(rows.filter(row => !!row.period).map(row => JSON.stringify([row.period, row.unit])))].map(id => {
    const members = rows.filter(row => JSON.stringify([row.period, row.unit]) === id); return {id, period: members[0].period!, unit: members[0].unit, ...homeEquipmentTotal(members)};
  });
  return {state: 'ready' as const, unit, years, rows, subtotals};
}
