import type { CalanderizedMeter, MonthlyData } from '@data/models/calanderization';
import type { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import type {
  VisualizationObservation, VisualizationSourceRequest, VisualizationSourceResolution
} from '@domain/visualizations/visualization-source-provider';
import type { UtilitySnapshot } from '@domain/visualizations/utility/utility-snapshot';
import { getZeroEmissionsResults } from '@domain/calculations/emissions-calculations/emissions';
import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import { resolveUtilityDisplayProjection } from '@domain/visualizations/utility/utility-display-projection';
import { indexUtilityReadings } from '@domain/visualizations/utility/utility-reading-index';

const MONTH_COLUMNS = 8;
const BILL_COLUMNS = 9;
const OBSERVATIONS_PER_BATCH = 8192;
const READING_TYPES = ['metered', 'estimated', 'mixed'] as const;

type PackedMeter = Omit<CalanderizedMeter, 'meter' | 'monthlyData'> & {
  readonly meterGuid: string;
  readonly months: Float64Array;
};

/** Canonical utility inputs shared by the monthly projection and history workers. */
export interface UtilityProjectionWorkerInputs {
  readonly snapshot: Omit<UtilitySnapshot, 'meterData'>;
  readonly canonical: Omit<WorkspaceCalendarizationBaseResult, 'meters'>;
  readonly meters: readonly PackedMeter[];
  readonly bills: Float64Array;
  readonly billVolumes?: Float64Array;
  readonly billGuids: readonly string[];
  readonly billOwners: readonly string[];
  readonly legacyBills: ReadonlyMap<number, IdbUtilityMeterData>;
}

/** Monthly energy requests only. Other quantity, emission, and charge evidence uses the existing synchronous resolver. */
export interface UtilityProjectionWorkerRequest extends UtilityProjectionWorkerInputs {
  readonly request: VisualizationSourceRequest;
}

function numeric(value: number | undefined): number {
  return typeof value === 'number' ? value : NaN;
}

export function packUtilityProjection(snapshot: UtilitySnapshot, canonical: WorkspaceCalendarizationBaseResult,
  request: VisualizationSourceRequest, selected: ReadonlySet<string>): UtilityProjectionWorkerRequest {
  return { ...packUtilityProjectionInputs(snapshot, canonical, selected), request };
}

export function packUtilityProjectionInputs(snapshot: UtilitySnapshot, canonical: WorkspaceCalendarizationBaseResult,
  selected: ReadonlySet<string>, options?: { readonly includeVolume: boolean }): UtilityProjectionWorkerInputs {
  const { state, accountGuid, inputFingerprint, error } = canonical;
  const meters = canonical.meters.filter(meter => selected.has(meter.meter.guid)).map(({ meter, monthlyData, ...display }) => {
    const months = new Float64Array(monthlyData.length * MONTH_COLUMNS);
    for (let row = 0; row < monthlyData.length; row++) {
      const month = monthlyData[row], offset = row * MONTH_COLUMNS;
      months[offset] = month.year;
      months[offset + 1] = month.monthNumValue;
      months[offset + 2] = numeric(month.energyUse);
      months[offset + 3] = numeric(month.energyConsumption);
      months[offset + 4] = numeric(month.energyCost);
      months[offset + 5] = month.date instanceof Date ? month.date.getTime() : new Date(month.date).getTime();
      months[offset + 6] = READING_TYPES.indexOf(month.readingType);
      months[offset + 7] = month.hasMeterData === undefined ? NaN : Number(month.hasMeterData);
    }
    return { ...display, meterGuid: meter.guid, months };
  });

  const meterPositions = new Map(snapshot.meters.map((meter, index) => [meter.guid, index]));
  const readingsByMeter = indexUtilityReadings(snapshot.meterData);
  const selectedBills = [...selected].flatMap(guid => readingsByMeter.get(guid) ?? []);
  const bills = new Float64Array(selectedBills.length * BILL_COLUMNS);
  const billVolumes = options?.includeVolume ? new Float64Array(selectedBills.length) : undefined;
  const billGuids: string[] = [], owners = new Map<string, number>();
  const legacyBills = new Map<number, IdbUtilityMeterData>();
  const ownerIndex = (guid: string) => {
    const existing = owners.get(guid);
    if (existing !== undefined) return existing;
    const index = owners.size;
    owners.set(guid, index);
    return index;
  };
  for (let row = 0; row < selectedBills.length; row++) {
    const bill = selectedBills[row], offset = row * BILL_COLUMNS;
    billGuids.push(bill.guid);
    if (typeof bill.year !== 'number' || typeof bill.month !== 'number' || typeof bill.day !== 'number') {
      legacyBills.set(row, bill);
      continue;
    }
    bills[offset] = meterPositions.get(bill.meterId)!;
    bills[offset + 1] = ownerIndex(bill.accountId);
    bills[offset + 2] = ownerIndex(bill.facilityId);
    bills[offset + 3] = bill.year;
    bills[offset + 4] = bill.month;
    bills[offset + 5] = bill.day;
    bills[offset + 6] = numeric(bill.totalEnergyUse);
    bills[offset + 7] = numeric(bill.totalCost);
    bills[offset + 8] = bill.isEstimated === undefined ? NaN : Number(bill.isEstimated);
    if (billVolumes) billVolumes[row] = numeric(bill.totalVolume);
  }
  const { account, facilities, meterGroups } = snapshot;
  return {
    snapshot: { account, facilities, meters: snapshot.meters, meterGroups, customEmissions: [], customFuels: [], customGWPs: [] },
    canonical: { state, accountGuid, inputFingerprint, error }, meters, bills, billVolumes, billGuids,
    billOwners: [...owners.keys()], legacyBills
  };
}

export function utilityProjectionInputTransfers(input: UtilityProjectionWorkerInputs): Transferable[] {
  return [input.bills.buffer, ...(input.billVolumes ? [input.billVolumes.buffer] : []), ...input.meters.map(meter => meter.months.buffer)];
}

export function calculateUtilityProjection(input: UtilityProjectionWorkerRequest): VisualizationSourceResolution {
  const { request } = input;
  if (request.source.kind !== 'utility' || request.source.measure !== 'energy' || request.source.dataMode !== 'calendarized'
    || request.chart.kind !== 'time-series' || request.chart.interval !== 'monthly' || request.chart.yearToDate) {
    return { identity: request.identity, state: 'unsupported', message: 'Choose a calendarized monthly energy chart.' };
  }
  const { snapshot, canonical } = unpackUtilityProjectionInputs(input);
  return resolveUtilityDisplayProjection(snapshot, request, canonical);
}

export function unpackUtilityProjectionInputs(input: UtilityProjectionWorkerInputs): {
  snapshot: UtilitySnapshot; canonical: WorkspaceCalendarizationBaseResult;
} {
  const { snapshot, canonical, meters, bills, billVolumes, billGuids, billOwners, legacyBills } = input;
  const byMeter = new Map(snapshot.meters.map(meter => [meter.guid, meter]));
  const emissions = getZeroEmissionsResults();
  const unpacked = meters.map(({ meterGuid, months, ...display }): CalanderizedMeter => {
    const monthlyData: MonthlyData[] = [];
    for (let offset = 0; offset < months.length; offset += MONTH_COLUMNS) {
      monthlyData.push({
        ...emissions,
        month: '', year: months[offset], monthNumValue: months[offset + 1], fiscalYear: months[offset],
        energyUse: months[offset + 2], energyConsumption: months[offset + 3], energyCost: months[offset + 4],
        date: new Date(months[offset + 5]), readingType: READING_TYPES[months[offset + 6]] ?? 'metered',
        hasMeterData: Number.isNaN(months[offset + 7]) ? undefined : Boolean(months[offset + 7])
      });
    }
    return { ...display, meter: byMeter.get(meterGuid)!, monthlyData };
  });
  const meterData = billGuids.map((guid, row): IdbUtilityMeterData => {
    const legacy = legacyBills.get(row);
    if (legacy) return legacy;
    const offset = row * BILL_COLUMNS;
    return {
      guid, createdDate: undefined, modifiedDate: undefined,
      meterId: snapshot.meters[bills[offset]].guid, accountId: billOwners[bills[offset + 1]],
      facilityId: billOwners[bills[offset + 2]], year: bills[offset + 3], month: bills[offset + 4], day: bills[offset + 5],
      totalEnergyUse: bills[offset + 6], totalCost: bills[offset + 7], totalVolume: billVolumes?.[row], migratedDates: true, checked: false,
      isEstimated: Number.isNaN(bills[offset + 8]) ? undefined : Boolean(bills[offset + 8])
    };
  });
  return { snapshot: { ...snapshot, meterData }, canonical: { ...canonical, meters: unpacked } };
}

type ReadyResolution = Extract<VisualizationSourceResolution, { state: 'ready' }>;
type TimeSeries = Extract<ReadyResolution['resolved']['data'], { kind: 'time-series' }>;
type ObservationKind = Omit<Extract<VisualizationObservation, { state: 'observed' }>, 'value'> | Exclude<VisualizationObservation, { state: 'observed' }>;

interface PackedSeriesResult {
  readonly identity: ReadyResolution['identity'];
  readonly resolved: Omit<ReadyResolution['resolved'], 'data'>;
  readonly rows: readonly Omit<TimeSeries['rows'][number], 'values'>[];
  readonly values: Float64Array;
  readonly codes: Uint32Array;
  readonly observations: readonly ObservationKind[];
}

export type UtilityProjectionWorkerResponse =
  | { readonly kind: 'result'; readonly result: VisualizationSourceResolution }
  | { readonly kind: 'series'; readonly result: PackedSeriesResult };

export function packUtilityProjectionResult(result: VisualizationSourceResolution): UtilityProjectionWorkerResponse {
  if (result.state !== 'ready' || result.resolved.data.kind !== 'time-series'
    || result.resolved.data.rows.length * result.resolved.series.length <= OBSERVATIONS_PER_BATCH) {
    return { kind: 'result', result };
  }
  const { data, ...resolved } = result.resolved;
  const keys = resolved.series.map(series => series.id);
  const values = new Float64Array(data.rows.length * keys.length);
  const codes = new Uint32Array(values.length);
  const kinds = new Map<string, number>();
  const observations: ObservationKind[] = [];
  let offset = 0;
  const rows = data.rows.map(({ values: row, ...period }) => {
    for (const key of keys) {
      const observation = row[key];
      const label = observation.state === 'observed'
        ? `value:${observation.provenance}:${observation.partial}:${JSON.stringify(observation.notes)}`
        : `${observation.state}:${observation.reason}`;
      let code = kinds.get(label);
      if (code === undefined) {
        code = observations.length;
        kinds.set(label, code);
        if (observation.state === 'observed') {
          const { value: _value, ...state } = observation;
          observations.push(state);
        } else {
          observations.push(observation);
        }
      }
      codes[offset] = code;
      values[offset++] = observation.value ?? NaN;
    }
    return period;
  });
  return { kind: 'series', result: { identity: result.identity, resolved, rows, values, codes, observations } };
}

export function utilityProjectionOutputTransfers(output: UtilityProjectionWorkerResponse): Transferable[] {
  return output.kind === 'series' ? [output.result.values.buffer, output.result.codes.buffer] : [];
}

export async function unpackUtilityProjectionResult(output: UtilityProjectionWorkerResponse, signal: AbortSignal): Promise<VisualizationSourceResolution> {
  if (signal.aborted) throw new DOMException('Utility chart canceled', 'AbortError');
  if (output.kind === 'result') return output.result;
  const result = output.result;
  const keys = result.resolved.series.map(series => series.id);
  const rows: TimeSeries['rows'][number][] = [];
  const batchSize = Math.max(1, Math.floor(OBSERVATIONS_PER_BATCH / keys.length));
  for (let start = 0; start < result.rows.length; start += batchSize) {
    if (start > 0) await new Promise<void>(resolve => setTimeout(resolve));
    if (signal.aborted) throw new DOMException('Utility chart canceled', 'AbortError');
    const end = Math.min(start + batchSize, result.rows.length);
    for (let row = start; row < end; row++) {
      const values: Record<string, VisualizationObservation> = {};
      for (let column = 0; column < keys.length; column++) {
        const offset = row * keys.length + column;
        const state = result.observations[result.codes[offset]];
        values[keys[column]] = state.state === 'observed' ? { ...state, value: result.values[offset] } : state;
      }
      rows.push({ ...result.rows[row], values });
    }
  }
  return { identity: result.identity, state: 'ready', resolved: { ...result.resolved, data: { kind: 'time-series', rows } } };
}
