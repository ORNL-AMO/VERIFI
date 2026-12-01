import { CalanderizedMeter } from '@data/models/calanderization';
import { EmissionsResults } from '@data/models/eGridEmissions';
import { getZeroEmissionsResults } from '@domain/calculations/emissions-calculations/emissions';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { reportEmissionsMultiplier } from '../report-emissions-multiplier';

/** Detached report months retain legacy emission units without changing shared calendarization. */
export function projectEmissionsReportMeters(canonical: readonly CalanderizedMeter[], projected: readonly CalanderizedMeter[], legacyEnergyUnit = 'MMBtu'): CalanderizedMeter[] {
  const originals = new Map(canonical.map(meter => [meter.meter.guid, meter]));
  const keys = Object.keys(getZeroEmissionsResults()) as (keyof EmissionsResults)[];
  return projected.map(meter => {
    // v0 converts energy to MMBtu but supplies the account unit to getEmissions. Preserve that
    // report-only convention; repairing it would change saved report values and file outputs.
    const energyBased = ['Electricity', 'Natural Gas', 'Other Energy'].includes(meter.meter.source)
      || (meter.meter.source === 'Other Fuels' && meter.meter.scope !== 2);
    const energyMultiplier = energyBased ? new ConvertValue(1, legacyEnergyUnit, 'MMBtu').convertedValue : 1;
    const multiplier = reportEmissionsMultiplier(originals.get(meter.meter.guid)!, meter) * energyMultiplier;
    return { ...meter, monthlyData: meter.monthlyData.map(month => ({ ...month,
      ...Object.fromEntries(keys.map(key => [key, month[key] * multiplier])) })) };
  });
}
