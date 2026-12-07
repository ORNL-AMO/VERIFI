import { CalanderizedMeter } from '@data/models/calanderization';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { checkShowSiteToSource } from '@shared/sharedHelperFunctions';

/** Preserve direct v0 calendarization's unit/basis treatment without changing the shared site-emissions projection.
 * Emissions are linear in energy or volume; scaling the canonical sums also retains per-reading fuel efficiencies.
 */
export function reportEmissionsMultiplier(canonical: CalanderizedMeter, projected: CalanderizedMeter): number {
  const meter = projected.meter;
  if ((meter.source === 'Other Fuels' && meter.scope === 2) || meter.source === 'Other') {
    return canonical.consumptionUnit === projected.consumptionUnit ? 1
      : new ConvertValue(1, canonical.consumptionUnit, projected.consumptionUnit).convertedValue;
  }
  let multiplier = projected.energyIsSource && checkShowSiteToSource(meter.source, meter.includeInEnergy, meter.scope)
    ? meter.siteToSource : 1;
  // getEmissions removes source energy for these sources even when convertMeterData did not apply it.
  if (meter.source === 'Electricity' || meter.source === 'Natural Gas' || meter.source === 'Other Fuels'
    || (meter.source === 'Other Energy' && meter.fuel === 'Purchased Compressed Air')) {
    if (projected.energyIsSource && meter.siteToSource !== 0) multiplier /= meter.siteToSource;
  }
  return multiplier;
}
