import type { CalanderizedMeter } from '@data/models/calanderization';
import type { SubregionEmissions } from '@data/models/eGridEmissions';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { resolveCalendarizedUtility } from './utility-calendarized';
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
