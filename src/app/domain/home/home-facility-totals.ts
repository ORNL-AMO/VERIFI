import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import type { UtilityVisualizationSource } from '../visualizations/visualization-definition';
import type { VisualizationObservation, VisualizationSourceResolution } from '../visualizations/visualization-source-provider';
import { validCivil } from '../visualizations/utility/utility-periods';
import { readingCivil, unavailableObservation } from '../visualizations/utility/utility-quality';
import { civilMonthIndex, civilMonthRange } from '../visualizations/visualization-periods';
import type { HomeOwner } from './home-dashboard';
import { homeUtilityMeters, homeUtilityResolved, homeUtilitySum } from './home-utilities';

export type FacilityTotalKind = 'energy' | 'water' | 'cost';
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

export function homeFacilityTotalPlan(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, reportingThrough?: string) {
  const meters = homeUtilityMeters(snapshot, owner, 'cost');
  const record = owner.kind === 'account' ? snapshot.account : snapshot.facilities.find(facility => facility.guid === owner.guid);
  const ownedMeters = new Map(meters.map(meter => [meter.guid, meter]));
  const energy = homeUtilityMeters(snapshot, owner, 'energy').filter(meter => meter.includeInEnergy !== false);
  const energyGuids = new Set(energy.map(meter => meter.guid));
  const intake = meters.filter(meter => meter.source === 'Water Intake');
  const costMeters = new Set<string>();
  let latestReading = '';
  for (const reading of snapshot.meterData) {
    const meter = ownedMeters.get(reading.meterId);
    if (!meter || reading.accountId !== snapshot.account.guid || reading.facilityId !== meter.facilityId) continue;
    const hasCost = Number.isFinite(reading.totalCost);
    if (hasCost) costMeters.add(meter.guid);
    if (hasCost || energyGuids.has(meter.guid) && Number.isFinite(reading.totalEnergyUse)
      || meter.source === 'Water Intake' && Number.isFinite(reading.totalVolume)) {
      const date = readingCivil(reading);
      if (date > latestReading && validCivil(date)) latestReading = date;
    }
  }

  const source = (id: FacilityTotalKind, measure: UtilityVisualizationSource['measure'], eligible: readonly Readonly<IdbUtilityMeter>[]): UtilityVisualizationSource | undefined =>
    eligible.length ? {
      id, kind: 'utility', measure, dataMode: 'calendarized', groupBy: 'facility', aggregation: 'sum',
      selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: eligible.map(meter => meter.guid) }
    } : undefined;

  const cost = meters.filter(meter => costMeters.has(meter.guid));
  const columns: FacilityTotalColumn[] = [
    { kind: 'energy', label: 'Energy consumption', unit: record?.energyUnit ?? '', source: source('energy', 'energy', energy) },
    ...(intake.length ? [{ kind: 'water' as const, label: 'Water consumption', unit: record?.volumeLiquidUnit ?? '', source: source('water', 'consumption', intake) }] : []),
    ...(cost.length ? [{ kind: 'cost' as const, label: 'Cost', unit: 'USD', source: source('cost', 'cost', cost) }] : [])
  ];
  const through = reportingThrough ?? latestReading;
  return { columns, range: through ? twelveUtilityMonthsThrough(through) : undefined };
}

export function homeFacilityTotals(result: VisualizationSourceResolution): ReadonlyMap<string, Extract<VisualizationObservation, { state: 'observed' }>> {
  const resolved = homeUtilityResolved(result);
  const totals = new Map<string, Extract<VisualizationObservation, { state: 'observed' }>>();
  if (!resolved || resolved.data.kind !== 'time-series') return totals;
  const rows = resolved.data.rows;
  for (const series of resolved.series) {
    if (!series.resourceGuid) continue;
    const total = homeUtilitySum(rows.map(row => row.values[series.id] ?? unavailableObservation('No observation for this month.')));
    if (total.state === 'observed') totals.set(series.resourceGuid, total);
  }
  return totals;
}
