import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import type { UtilityVisualizationSource, VisualizationScope } from '@domain/visualizations/visualization-definition';
import { observedCalendarizedUtilityMonths } from '@domain/visualizations/utility/utility-calendarized';
import { indexUtilityReadings } from '@domain/visualizations/utility/utility-reading-index';
import type { UtilitySnapshot } from '@domain/visualizations/utility/utility-snapshot';
import { packUtilityProjectionInputs, unpackUtilityProjectionInputs, type UtilityProjectionWorkerInputs } from './utility-projection-worker.contract';

const OFFLOAD_OBSERVATIONS = 12_000;
const OFFLOAD_METERS = 600;

export interface UtilityHistoryWorkerRequest extends UtilityProjectionWorkerInputs {
  readonly key: string;
  readonly scope: VisualizationScope;
  readonly sources: readonly UtilityVisualizationSource[];
}

export type UtilityHistoryWorkerResponse =
  | { readonly key: string; readonly state: 'ready'; readonly months: readonly number[] }
  | { readonly key: string; readonly state: 'error'; readonly message: string };

function exceedsSyncBudget(snapshot: UtilitySnapshot, canonical: WorkspaceCalendarizationBaseResult, selected: ReadonlySet<string>): boolean {
  if (selected.size >= OFFLOAD_METERS) return true;
  let months = 0;
  for (const meter of canonical.meters) {
    if (selected.has(meter.meter.guid)) months += meter.monthlyData.length;
    if (months >= OFFLOAD_OBSERVATIONS) return true;
  }
  if (snapshot.meterData.length < OFFLOAD_OBSERVATIONS) return false;
  const readings = indexUtilityReadings(snapshot.meterData);
  let bills = 0;
  for (const guid of selected) {
    bills += readings.get(guid)?.length ?? 0;
    if (bills >= OFFLOAD_OBSERVATIONS) return true;
  }
  return false;
}

export function prepareUtilityHistoryWorkerRequest(snapshot: UtilitySnapshot, canonical: WorkspaceCalendarizationBaseResult,
  scope: VisualizationScope, sources: readonly UtilityVisualizationSource[], key: string): UtilityHistoryWorkerRequest | undefined {
  // Overview's source plan uses fixed meter selections. The shared resolver verifies eligibility in the Worker.
  const requested = new Set<string>();
  for (const { selection } of sources) {
    if (selection?.kind !== 'fixed' || selection.resource !== 'meter') return undefined;
    for (const guid of selection.guids) requested.add(guid);
  }
  const facilityGuids = new Set(scope.facilityGuids);
  const meters = snapshot.meters.filter(meter => requested.has(meter.guid) && meter.accountId === snapshot.account.guid && facilityGuids.has(meter.facilityId));
  const selected = new Set(meters.map(meter => meter.guid));
  if (!exceedsSyncBudget(snapshot, canonical, selected)) return undefined;
  // The shared synchronous resolver rejects duplicate canonical rows, including outside the selected scope.
  if (new Set(canonical.meters.map(result => result.meter.guid)).size !== canonical.meters.length)
    throw new Error('Duplicate canonical meter results prevent a safe utility projection.');
  const scoped = {
    ...snapshot,
    facilities: snapshot.facilities.filter(facility => facilityGuids.has(facility.guid)),
    meters,
    meterGroups: snapshot.meterGroups.filter(group => facilityGuids.has(group.facilityId))
  };
  const includeVolume = sources.some(source => source.measure === 'consumption');
  return { ...packUtilityProjectionInputs(scoped, canonical, selected, { includeVolume }), key, scope, sources };
}

export function calculateUtilityHistory(input: UtilityHistoryWorkerRequest): readonly number[] {
  const { snapshot, canonical } = unpackUtilityProjectionInputs(input);
  return observedCalendarizedUtilityMonths(snapshot, input.scope, input.sources, canonical.meters);
}
