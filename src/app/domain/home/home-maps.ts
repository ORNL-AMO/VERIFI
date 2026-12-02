import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { HomeWidget } from './home-dashboard';
import { homeUtilityMeters, homeUtilityMetric, homeUtilityResolved, type HomeUtilityEvidence, type HomeUtilityWidget } from './home-utilities';
export interface HomeZipCoordinate {readonly ZIP: string; readonly LAT: string; readonly LNG: string}
export function homeMapZipLookup(coordinates: readonly HomeZipCoordinate[]): ReadonlyMap<string, readonly HomeZipCoordinate[]> {
  const lookup = new Map<string, HomeZipCoordinate[]>();
  for (const coordinate of coordinates) {
    const key = String(coordinate.ZIP).trim().padStart(5, '0');
    const entries = lookup.get(key) ?? [];
    entries.push(coordinate);
    lookup.set(key, entries);
  }
  return lookup;
}
export function homeMapUtilityWidget(widget: Extract<HomeWidget, {kind: 'map'}>): HomeUtilityWidget {return {...widget, kind: 'summary', settings: {measure: widget.settings.measure, period: 'utility-window'}};}
export function homeMapCoordinate(country: string | undefined, zip: string | number | undefined, coordinates: readonly HomeZipCoordinate[] | ReadonlyMap<string, readonly HomeZipCoordinate[]>) {
  if (country !== 'US') return {message: 'Bundled ZIP coordinates cover recorded US locations only.'};
  const key = String(zip ?? '').trim();
  const normalized = /^\d{1,5}$/.test(key) ? key.padStart(5, '0') : /^\d{5}-\d{4}$/.test(key) ? key.slice(0, 5) : undefined;
  if (!normalized) return {message: 'No valid saved ZIP code.'};
  const matches = 'get' in coordinates ? coordinates.get(normalized) ?? [] : coordinates.filter(row => String(row.ZIP).trim().padStart(5, '0') === normalized);
  if (matches.length !== 1) return {message: 'No unique coordinate in the bundled ZIP lookup.'};
  const {LAT, LNG} = matches[0], lat = LAT?.trim() ? Number(LAT) : NaN, lon = LNG?.trim() ? Number(LNG) : NaN;
  return Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180 ? {lat, lon, message: 'Existing ZIP centroid'} : {message: 'The bundled coordinate is unavailable or invalid.'};
}
/** Every facility remains in every applicable unit/direction table, including unavailable values/coordinates. */
export function homeMapPanels(snapshot: AccountWorkspaceSnapshot, measure: Extract<HomeWidget, {kind: 'map'}>['settings']['measure'], evidence: HomeUtilityEvidence,
  range: {start: string; end: string} | undefined, coordinates: readonly HomeZipCoordinate[]) {
  const lookup = homeMapZipLookup(coordinates);
  const meters = homeUtilityMeters(snapshot, {kind: 'account', guid: snapshot.account.guid}, measure);
  const metadata = evidence.flatMap(entry => homeUtilityResolved(entry.result)?.series ?? []);
  const units = [...new Set(metadata.map(series => series.unit))];
  if (!units.length) units.push(measure === 'cost' ? 'USD' : measure === 'emissions' ? 'tonne CO2e' : measure === 'energy' ? snapshot.account.energyUnit || 'Unavailable unit' : snapshot.account.volumeLiquidUnit || 'Unavailable unit');
  const directions = measure === 'water' ? ['Water Intake', 'Water Discharge'] : [''];
  return directions.flatMap(direction => units.map(unit => ({id: JSON.stringify([unit, direction]), unit, direction,
    rows: snapshot.facilities.filter(f => f.accountId === snapshot.account.guid).map(facility => {
      const owned = meters.filter(m => m.facilityId === facility.guid && (!direction || m.source === direction)
        && (metadata.some(s => s.resourceGuid === m.guid && s.unit === unit) || !metadata.some(s => s.resourceGuid === m.guid) && unit === units[0]));
      const metric = range ? homeUtilityMetric(evidence, owned, range) : undefined;
      return {facility, metric, coordinate: homeMapCoordinate(facility.country, facility.zip, lookup)};
    })})));
}
