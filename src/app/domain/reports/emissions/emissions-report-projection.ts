import { CalanderizedMeter } from '@data/models/calanderization';
import { EmissionsResults } from '@data/models/eGridEmissions';
import { getZeroEmissionsResults } from '@domain/calculations/emissions-calculations/emissions';
import { reportEmissionsMultiplier } from '../report-emissions-multiplier';

/** Detached report months preserve canonical tonnes and the existing volume/source-basis treatment. */
export function projectEmissionsReportMeters(canonical: readonly CalanderizedMeter[], projected: readonly CalanderizedMeter[]): CalanderizedMeter[] {
  const originals = new Map(canonical.map(meter => [meter.meter.guid, meter]));
  const keys = Object.keys(getZeroEmissionsResults()) as (keyof EmissionsResults)[];
  return projected.map(meter => {
    const multiplier = reportEmissionsMultiplier(originals.get(meter.meter.guid)!, meter);
    return { ...meter, monthlyData: meter.monthlyData.map(month => ({ ...month,
      ...Object.fromEntries(keys.map(key => [key, month[key] * multiplier])) })) };
  });
}
