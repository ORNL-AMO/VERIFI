import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { MonthlyData } from '@data/models/calanderization';
import type { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import { calendarizedMeter, meter, monthlyData, reading } from '@app/v1/data/meters/facility-meters.testing';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { CALCULATION_WORKER_TIMEOUT_MS } from '@platform/web-workers/run-worker';
import type { UtilityProjectionWorkerResponse } from '@platform/web-workers/utility-projection-worker.contract';
import { visualizationSnapshot } from '../testing/visualization-test-fixtures';
import { UtilityDataSession } from './utility-data-session.service';
import { UtilitySourceProvider } from './utility-source-provider.service';

class ProjectionWorker extends EventTarget {
  static workers: ProjectionWorker[] = [];
  readonly postMessage = vi.fn();
  readonly terminate = vi.fn();

  constructor() {
    super();
    ProjectionWorker.workers.push(this);
  }

  reply(response: UtilityProjectionWorkerResponse): void {
    this.dispatchEvent(new MessageEvent('message', { data: response }));
  }
}

describe('monthly energy worker preview requests', () => {
  beforeEach(() => {
    ProjectionWorker.workers = [];
    vi.stubGlobal('Worker', ProjectionWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function setup(meterCount = 600, monthsFor: (index: number) => MonthlyData[] = () => [],
    savedBillsFor?: (index: number) => Partial<IdbUtilityMeterData>[]) {
    const initial = visualizationSnapshot();
    const meters = Array.from({ length: meterCount }, (_, index) =>
      meter({ guid: `meter-${index}`, meterReadingDataApplication: savedBillsFor ? 'backward' : 'fullMonth' }));
    const canonical = meters.map((meter, index) => calendarizedMeter(meter, monthsFor(index), { energyUnit: 'kWh' }));
    const meterData = canonical.flatMap(({ meter, monthlyData: months }, index) => {
      const bills = savedBillsFor?.(index) ?? months.map(({ year, monthNumValue }) => ({ year, month: monthNumValue + 1 }));
      return bills.map((bill, readingIndex) => reading({ meterId: meter.guid, guid: `${meter.guid}-${readingIndex}`, ...bill }));
    });
    const snapshot = { ...initial, meters, meterData };
    const workspace = new AccountWorkspaceStore();
    workspace.publish(snapshot);
    const base = { state: 'ready' as const, accountGuid: snapshot.account.guid, inputFingerprint: 'month-input',
      meters: canonical };
    const request: VisualizationSourceRequest = {
      identity: { accountGuid: snapshot.account.guid, workspaceRevision: workspace.revision(), definitionGuid: 'home-energy',
        definitionRevision: 1, requestId: 'home-energy', sourceId: 'energy',
        scope: { kind: 'portfolio', facilityGuids: ['facility-a'] } },
      source: { kind: 'utility', id: 'energy', measure: 'energy', dataMode: 'calendarized', groupBy: 'meter',
        aggregation: 'none', selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: meters.map(meter => meter.guid) } },
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'bar', stack: 'none' },
      period: { kind: 'all-history' }, comparison: { kind: 'none' }, series: [], dateContext: { calendarDate: '2026-06-01' }
    };
    TestBed.configureTestingModule({ providers: [
      UtilitySourceProvider, { provide: AccountWorkspaceStore, useValue: workspace },
      { provide: WorkspaceCalendarizationService, useValue: { currentInputFingerprint: () => base.inputFingerprint } },
      { provide: UtilityDataSession, useValue: { acquire: async () => ({ snapshot, base }), requiresGrid: () => false, isCurrent: () => true } }
    ] });
    return { provider: TestBed.inject(UtilitySourceProvider), request, workspace, snapshot };
  }

  function staggeredMonths(index: number): MonthlyData[] {
    const first = Math.floor(index * 348 / 499);
    return Array.from({ length: 12 }, (_, offset) => {
      const month = first + offset;
      return monthlyData({ year: 1996 + Math.floor(month / 12), monthNumValue: month % 12, energyUse: 10 });
    });
  }

  it('offloads a wide history with 500 meters even when they each have only 12 canonical months', async () => {
    const { provider, request } = setup(500, staggeredMonths);
    const pending = provider.resolve(request, new AbortController().signal);
    await Promise.resolve();
    expect(ProjectionWorker.workers).toHaveLength(1);
    expect(ProjectionWorker.workers[0].postMessage).toHaveBeenCalledOnce();
    ProjectionWorker.workers[0].reply({ kind: 'result', result: { state: 'empty', identity: request.identity, periods: [], message: 'Test reply' } });
    expect(await pending).toMatchObject({ state: 'empty', message: 'Test reply' });
  });

  it('offloads a wide history based on saved bill dates when the selected meters have no canonical months', async () => {
    const { provider, request } = setup(500, () => [], index => {
      const first = Math.floor(index * 358 / 499);
      return [first, first + 1].map(month => ({ year: 1996 + Math.floor(month / 12), month: month % 12 + 1 }));
    });

    const pending = provider.resolve(request, new AbortController().signal);
    await Promise.resolve();
    expect(ProjectionWorker.workers).toHaveLength(1);
    ProjectionWorker.workers[0].reply({ kind: 'result', result: { state: 'empty', identity: request.identity, periods: [], message: 'Test reply' } });
    expect(await pending).toMatchObject({ state: 'empty', message: 'Test reply' });
  });

  it('ignores invalid and unrelated bill dates when estimating history for meters without canonical months', async () => {
    const { provider, request } = setup(500, () => [], () => [
      { year: 2024, month: 1 }, { year: 1996, month: 2, day: 31 }, { meterId: 'unselected-meter', year: 1996, month: 1 }
    ]);

    const pending = provider.resolve(request, new AbortController().signal);
    await Promise.resolve();
    expect(ProjectionWorker.workers).toHaveLength(0);
    expect(await pending).toMatchObject({ state: 'ready', resolved: {
      periods: [{ start: '2024-01-01', end: '2024-01-31' }]
    } });
  });

  it('keeps a short monthly range or fixed window synchronous even when the saved scope spans 30 years', async () => {
    const { provider, request } = setup(500, staggeredMonths);
    const range = { start: '2024-01-01', end: '2024-12-31' };
    const bounded: VisualizationSourceRequest[] = [
      { ...request, dateContext: { ...request.dateContext, monthlyRange: range } },
      { ...request, period: { kind: 'fixed', basis: 'calendar', ...range } }
    ];

    for (const preview of bounded) {
      const pending = provider.resolve(preview, new AbortController().signal);
      await Promise.resolve();
      expect(ProjectionWorker.workers).toHaveLength(0);
      expect(await pending).toMatchObject({ state: 'ready', resolved: { periods: [range] } });
    }
  });

  it('offloads preparation of many selected daily bills even for a small fixed monthly view', async () => {
    const { provider, request } = setup(40, () => Array.from({ length: 11 }, (_, monthNumValue) =>
      monthlyData({ year: 2024, monthNumValue })), () => Array.from({ length: 300 }, (_, index) => {
      const date = new Date(2024, 0, index + 1);
      return { year: 2024, month: date.getMonth() + 1, day: date.getDate() };
    }));
    const bounded: VisualizationSourceRequest = { ...request, period: {
      kind: 'fixed', start: '2024-02-01', end: '2024-02-29', basis: 'calendar'
    } };
    const pending = provider.resolve(bounded, new AbortController().signal);
    await Promise.resolve();
    await new Promise<void>(resolve => setTimeout(resolve));
    expect(ProjectionWorker.workers).toHaveLength(1);
    ProjectionWorker.workers[0].reply({ kind: 'result', result: { state: 'empty', identity: bounded.identity, periods: [], message: 'Test reply' } });
    expect(await pending).toMatchObject({ state: 'empty', message: 'Test reply' });
  });

  it('includes comparison months when deciding whether to offload a fixed window', async () => {
    const { provider, request } = setup(500, staggeredMonths);
    const compared: VisualizationSourceRequest = { ...request, period: {
      kind: 'fixed', start: '2024-01-01', end: '2024-12-31', basis: 'calendar'
    }, comparison: { kind: 'previous-year', basis: 'calendar' } };
    const pending = provider.resolve(compared, new AbortController().signal);
    await Promise.resolve();
    expect(ProjectionWorker.workers).toHaveLength(1);
    ProjectionWorker.workers[0].reply({ kind: 'result', result: { state: 'empty', identity: compared.identity, periods: [], message: 'Test reply' } });
    expect(await pending).toMatchObject({ state: 'empty', message: 'Test reply' });
  });

  it('terminates superseded work and discards replies from a replaced workspace session', async () => {
    const { provider, request, workspace, snapshot } = setup();
    const controller = new AbortController();
    const canceled = provider.resolve(request, controller.signal);
    await Promise.resolve();
    const first = ProjectionWorker.workers[0];
    controller.abort();
    expect(await canceled).toMatchObject({ state: 'error', message: expect.stringContaining('canceled') });
    expect(first.terminate).toHaveBeenCalledOnce();

    const pending = provider.resolve(request, new AbortController().signal);
    await Promise.resolve();
    const next = ProjectionWorker.workers[1];
    workspace.publish(snapshot);
    next.reply({ kind: 'result', result: { state: 'empty', identity: request.identity, periods: [], message: 'Old result' } });
    expect(await pending).toMatchObject({ state: 'error', message: expect.stringContaining('superseded') });
    expect(next.terminate).toHaveBeenCalledOnce();
  });

  it('terminates a stalled projection and allows a fresh attempt', async () => {
    vi.useFakeTimers();
    const { provider, request } = setup();
    const pending = provider.resolve(request, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(CALCULATION_WORKER_TIMEOUT_MS);
    expect(await pending).toMatchObject({ state: 'error', message: expect.stringContaining('timed out') });
    expect(ProjectionWorker.workers[0].terminate).toHaveBeenCalledOnce();

    const retry = provider.resolve(request, new AbortController().signal);
    await Promise.resolve();
    const next = ProjectionWorker.workers[1];
    next.reply({ kind: 'result', result: { state: 'empty', identity: request.identity, periods: [], message: 'No usable readings.' } });
    expect(await retry).toMatchObject({ state: 'empty', message: 'No usable readings.' });
  });
});
