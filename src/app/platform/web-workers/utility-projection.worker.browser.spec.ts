import { firstValueFrom } from 'rxjs';
import { calendarizedMeter, meter, monthlyData, reading } from '@app/v1/data/meters/facility-meters.testing';
import { monthlyUtilityWorkReaches, resolveUtilityDisplayProjection } from '@domain/visualizations/utility/utility-display-projection';
import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import {
  packUtilityProjection, unpackUtilityProjectionResult, utilityProjectionInputTransfers,
  type UtilityProjectionWorkerResponse
} from './utility-projection-worker.contract';
import { runWorker } from './run-worker';

describe('calendarized energy projection Worker in Chromium', () => {
  it('shares a single bill scan across routing, synchronous projection and Worker packing, with matching dense results', async () => {
    const initial = visualizationSnapshot();
    const meters = Array.from({ length: 100 }, (_, index) => meter({
      guid: `meter-${index}`, meterReadingDataApplication: 'fullMonth', siteToSource: 3,
      canBeNegative: true, ...(index === 1 ? { noLongerInUse: true, noLongerInUseYear: 2024, noLongerInUseMonth: 0 } : {})
    }));
    const months = Array.from({ length: 100 }, (_, month) => ({ year: 2017 + Math.floor(month / 12), monthNumValue: month % 12 }));
    // Interleave meter records so packing also exercises order preservation within each meter.
    const savedBills = months.flatMap(({ year, monthNumValue }, index) => meters.map(meter =>
      reading({ meterId: meter.guid, guid: `bill-${meter.guid}-${index}`, year, month: monthNumValue + 1,
        totalEnergyUse: index === 0 ? -2 : index === 1 ? 0 : index === 2 ? undefined : 3, isEstimated: index === 0 })));
    let billReads = 0;
    const snapshot = {
      ...initial,
      account: { ...initial.account, fiscalYear: 'calendarYear' as const, energyUnit: 'kWh' },
      meters,
      meterData: new Proxy(savedBills, {
        get(bills, key) {
          if (typeof key === 'string' && /^\d+$/.test(key)) billReads++;
          return Reflect.get(bills, key);
        }
      })
    };
    const canonical: WorkspaceCalendarizationBaseResult = {
      state: 'ready', accountGuid: snapshot.account.guid, inputFingerprint: 'test-input',
      meters: meters.map(meter => calendarizedMeter(meter, months.map((month, index) => monthlyData({
        ...month, energyUse: index === 0 ? -2 : index === 1 ? 0 : 3, readingType: index === 0 ? 'estimated' : 'metered'
      })), { energyUnit: 'MMBtu' }))
    };
    const guids = meters.map(meter => meter.guid);
    const request: VisualizationSourceRequest = {
      identity: { accountGuid: snapshot.account.guid, workspaceRevision: 1, definitionGuid: 'energy-home', definitionRevision: 1,
        requestId: 'energy-home', sourceId: 'energy', scope: { kind: 'portfolio', facilityGuids: ['facility-a'] } },
      source: { kind: 'utility', id: 'energy', measure: 'energy', dataMode: 'calendarized', groupBy: 'meter', aggregation: 'none',
        selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids },
        settings: { unit: { kind: 'pinned', value: 'kWh' }, energyTreatment: { kind: 'pinned', value: 'source' } } },
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'bar', stack: 'none' },
      period: { kind: 'all-history' }, comparison: { kind: 'none' }, series: [], dateContext: { calendarDate: '2026-06-01' }
    };
    for (const meter of canonical.meters) {
      expect(monthlyUtilityWorkReaches(snapshot, request, [meter], new Set([meter.meter.guid]), 12_000)).toBe(false);
    }
    const expected = resolveUtilityDisplayProjection(snapshot, request, canonical);
    const input = packUtilityProjection(snapshot, canonical, request, new Set(guids));
    expect(billReads).toBe(savedBills.length);
    const url = new URL('./utility-projection.worker', import.meta.url);
    const worker = new Worker(url, { type: 'module' });
    const terminate = vi.spyOn(worker, 'terminate');
    const output = await firstValueFrom(runWorker<UtilityProjectionWorkerResponse>(worker, input, utilityProjectionInputTransfers(input)));

    expect(input.bills.byteLength).toBe(0);
    expect(input.meters.every(meter => meter.months.byteLength === 0)).toBe(true);
    expect(terminate).toHaveBeenCalledOnce();
    expect(output.kind).toBe('series');
    expect(await unpackUtilityProjectionResult(output, new AbortController().signal)).toEqual(expected);

    const controller = new AbortController();
    const pending = unpackUtilityProjectionResult(output, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
