import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import { calendarizedMeter, meter } from '@app/v1/data/meters/facility-meters.testing';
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

  function setup() {
    const initial = visualizationSnapshot();
    const meters = Array.from({ length: 600 }, (_, index) => meter({ guid: `meter-${index}` }));
    const snapshot = { ...initial, meters };
    const workspace = new AccountWorkspaceStore();
    workspace.publish(snapshot);
    const base = { state: 'ready' as const, accountGuid: snapshot.account.guid, inputFingerprint: 'month-input',
      meters: meters.map(meter => calendarizedMeter(meter, [])) };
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
