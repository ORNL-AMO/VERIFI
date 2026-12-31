import type { CalanderizedMeter } from '@data/models/calanderization';
import type { SubregionEmissions } from '@data/models/eGridEmissions';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { civilMonthIndex, civilMonthRange } from '../visualization-periods';
import { resolveCalendarizedUtility } from './utility-calendarized';
import { resolveUtilityRanges } from './utility-periods';
import { utilityOwner } from './utility-selection';
import type { UtilitySnapshot } from './utility-snapshot';
import { getIsEnergyUnit } from '@shared/sharedHelperFunctions';
import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';

/** Shared projection for both synchronous and Worker requests. */
export function resolveUtilityDisplayProjection(snapshot: UtilitySnapshot, request: VisualizationSourceRequest,
  canonical: WorkspaceCalendarizationBaseResult, emissionsRates?: readonly SubregionEmissions[]): VisualizationSourceResolution {
  const { source, identity } = request;
  if (source.kind !== 'utility') return { identity, state: 'unsupported', message: 'Choose a utility source.' };
  // Calendarized cost is already in USD.
  if (source.measure === 'cost') return resolveCalendarizedUtility(snapshot, request, canonical.meters);

  const pinnedUnit = source.settings?.unit?.kind === 'pinned' ? source.settings.unit.value : undefined;
  return resolveCalendarizedUtility(snapshot, request, canonical.meters, undefined, (meters: readonly CalanderizedMeter[]) => {
    const result = projectWorkspaceCalendarization({ ...canonical, meters }, snapshot, {
      context: identity.scope.kind === 'facility' ? { kind: 'facility', guid: identity.scope.facilityGuid } : { kind: 'account', guid: snapshot.account.guid },
      meterGuids: meters.map(meter => meter.meter.guid),
      ...(pinnedUnit && getIsEnergyUnit(pinnedUnit) && ['energy', 'consumption'].includes(source.measure) ? { energyUnit: pinnedUnit } : {}),
      ...(source.settings?.energyTreatment?.kind === 'pinned' ? { energyIsSource: source.settings.energyTreatment.value === 'source' } : {}),
      includeEmissions: source.measure.endsWith('emissions')
    });
    if (result.state === 'error') throw new Error(result.error?.message ?? 'The selected projection is unavailable.');
    return { meters: result.meters, evidence: { includeEmissions: result.projection?.includeEmissions === true, emissionsRates } };
  });
}

/** Estimate the monthly observation grid without preparing readings or allocating chart rows. */
export function estimateMonthlyUtilitySpan(snapshot: UtilitySnapshot, request: VisualizationSourceRequest,
  selectedMeters: readonly CalanderizedMeter[]): number {
  const { dateContext, period, comparison } = request;
  if (dateContext.monthlyRange) return countMonths(dateContext.monthlyRange);
  const owner = utilityOwner(snapshot, request.identity.scope);
  if (!owner) return 0;

  const dependsOnHistory = period.kind === 'all-history' || period.kind === 'latest-saved-year';
  const history = dependsOnHistory ? calendarizedBounds(selectedMeters) : undefined;
  try {
    return resolveUtilityRanges(period, comparison, owner, dateContext, history)
      .reduce((months, range) => months + countMonths(range), 0);
  } catch {
    // The resolver owns invalid or unavailable period diagnostics.
    return 0;
  }
}

function countMonths(range: { start: string; end: string }): number {
  const count = civilMonthIndex(range.end) - civilMonthIndex(range.start) + 1;
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function calendarizedBounds(meters: readonly CalanderizedMeter[]): { start: string; end: string } | undefined {
  let first = Infinity, last = -Infinity;
  for (const meter of meters) {
    for (const { year, monthNumValue } of meter.monthlyData) {
      if (!Number.isInteger(year) || year < 1000 || year > 9999 ||
        !Number.isInteger(monthNumValue) || monthNumValue < 0 || monthNumValue > 11) continue;
      const index = year * 12 + monthNumValue;
      first = Math.min(first, index);
      last = Math.max(last, index);
    }
  }
  return first <= last ? { start: civilMonthRange(first).start, end: civilMonthRange(last).end } : undefined;
}
