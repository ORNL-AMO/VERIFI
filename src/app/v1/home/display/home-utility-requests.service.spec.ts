import { vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { HomeUtilityRequests, type HomeUtilityRequest } from './home-utility-requests.service';

function setup() {
  const snapshot = signal({ account: { guid: 'account-a', name: 'Original' }, facilities: [{ guid: 'facility-a' }] });
  const revision = signal(1), sessionRevision = signal(1), fingerprint = signal('original');
  const pending: { readonly request: VisualizationSourceRequest; readonly signal: AbortSignal; finish(): void }[] = [];
  const resolve = (request: VisualizationSourceRequest, signal: AbortSignal) => new Promise<VisualizationSourceResolution>(finish => {
    pending.push({ request, signal,
      finish: () => finish({ identity: request.identity, state: 'empty', periods: [], message: request.identity.requestId }) });
  });
  TestBed.configureTestingModule({ providers: [
    HomeUtilityRequests,
    { provide: AccountWorkspaceStore, useValue: { snapshot, revision, sessionRevision, isReady: signal(true) } },
    { provide: WorkspaceCalendarizationService, useValue: { currentInputFingerprint: fingerprint } },
    { provide: PreviewRegistry, useValue: { provider: () => ({ resolve }) } }
  ] });
  const input = signal<HomeUtilityRequest>({ feature: 'energy-consumption', accountGuid: 'account-a', traceType: 'bar',
    scope: { kind: 'portfolio', facilityGuids: ['facility-a'] }, dateContext: { calendarDate: '2025-01-01' },
    period: { kind: 'all-history' },
    source: { id: 'energy', kind: 'utility', measure: 'energy', dataMode: 'calendarized', groupBy: 'meter', aggregation: 'none',
      selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: ['meter-a'] } }
  });
  const attempt = signal(0);
  const displayed = TestBed.runInInjectionContext(() => TestBed.inject(HomeUtilityRequests).observe(input, attempt));
  TestBed.tick();
  return { snapshot, revision, sessionRevision, fingerprint, pending, input, attempt, displayed };
}

describe('Home utility requests', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('reuses completed evidence after metadata edits and refreshes changed inputs', async () => {
    const { snapshot, revision, fingerprint, pending, displayed } = setup();
    pending[0].finish();
    await vi.waitFor(() => expect(displayed()?.state).toBe('empty'));
    const original = displayed();
    snapshot.update(value => ({ ...value, account: { ...value.account, name: 'Renamed' } }));
    revision.set(2);
    TestBed.tick();
    expect(pending).toHaveLength(1);
    expect(displayed()).toBe(original);

    fingerprint.set('updated readings');
    revision.set(3);
    expect(displayed()).toBeUndefined();
    TestBed.tick();
    expect(pending[1].request.identity.workspaceRevision).toBe(3);
    revision.set(4);
    pending[1].finish();
    await Promise.resolve();
    expect(displayed()).toBeUndefined();
    TestBed.tick();
    expect(pending[1].signal.aborted).toBe(true);
    expect(pending[2].request.identity.workspaceRevision).toBe(4);
    pending[2].finish();
    await vi.waitFor(() => expect(displayed()?.identity.workspaceRevision).toBe(4));
  });

  it('rejects late results after rapid changes, a facility switch, and a new account session', async () => {
    const { input, attempt, sessionRevision, pending, displayed } = setup();
    input.update(value => ({ ...value, period: { kind: 'fixed', basis: 'calendar', start: '2024-01-01', end: '2024-01-31' } }));
    TestBed.tick();
    input.update(value => ({ ...value, scope: { kind: 'facility', facilityGuid: 'facility-a', facilityGuids: ['facility-a'] } }));
    TestBed.tick();
    expect(pending.slice(0, 2).every(item => item.signal.aborted)).toBe(true);
    pending[2].finish();
    await vi.waitFor(() => expect(displayed()?.identity.scope.kind).toBe('facility'));
    const current = displayed();
    pending[0].finish();
    pending[1].finish();
    await Promise.resolve();
    expect(displayed()).toBe(current);

    sessionRevision.set(2);
    expect(displayed()).toBeUndefined();
    TestBed.tick();
    expect(pending).toHaveLength(4);
    attempt.update(value => value + 1);
    TestBed.tick();
    expect(pending[3].signal.aborted).toBe(true);
    pending[4].finish();
    await vi.waitFor(() => expect(displayed()?.identity.requestId).toBe(pending[4].request.identity.requestId));
  });
});
