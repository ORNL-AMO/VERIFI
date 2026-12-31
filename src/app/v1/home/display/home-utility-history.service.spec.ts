import { EnvironmentInjector, createEnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { HomeOwner } from '@domain/home/home-dashboard';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';
import { civilMonthIndex } from '@domain/visualizations/visualization-periods';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { UtilityDataSession } from '@app/v1/visualizations/utility/utility-data-session.service';
import { HomeContext } from '../context/home-context.service';
import { HomeUtilityCoverage } from './home-utility-coverage.service';
import { HomeUtilityHistory } from './home-utility-history.service';

describe('Home utility history', () => {
  const mounted = new Set<EnvironmentInjector>();

  afterEach(() => {
    for (const injector of mounted) injector.destroy();
    mounted.clear();
    TestBed.resetTestingModule();
  });

  function setup() {
    const fixture = homeUtilityFixture();
    const snapshot = signal(fixture.snapshot), revision = signal(1), sessionRevision = signal(1);
    const fingerprint = signal('initial'), owner = signal<HomeOwner>({ kind: 'account', guid: fixture.snapshot.account.guid });
    const acquire = vi.fn(async () => ({ snapshot: snapshot(), base: { state: 'ready', accountGuid: snapshot().account.guid,
      inputFingerprint: fingerprint(), meters: fixture.canonical } }));
    TestBed.configureTestingModule({ providers: [
      { provide: HomeContext, useValue: { workspace: { snapshot, revision, sessionRevision }, owner } },
      { provide: UtilityDataSession, useValue: { acquire } },
      { provide: WorkspaceCalendarizationService, useValue: { currentInputFingerprint: fingerprint } }
    ] });

    function mount() {
      const injector = createEnvironmentInjector([HomeUtilityHistory], TestBed.inject(EnvironmentInjector));
      mounted.add(injector);
      const service = injector.get(HomeUtilityHistory);
      service.active.set(true);
      TestBed.tick();
      return { service, leave: () => { mounted.delete(injector); injector.destroy(); } };
    }

    return { snapshot, revision, sessionRevision, fingerprint, owner, acquire, mount };
  }

  it('reuses prior coverage when revisiting the same scope and refreshes an edited or replaced workspace', async () => {
    const { mount, snapshot, owner, revision, sessionRevision, fingerprint, acquire } = setup();
    const first = mount();
    const expected = ['2024-02-01', '2025-01-01', '2025-02-01'].map(civilMonthIndex);
    await vi.waitFor(() => expect(first.service.current()?.months).toEqual(expected));
    first.leave();

    snapshot.update(value => ({ ...value, account: { ...value.account, name: 'Renamed' } }));
    revision.set(2);
    const revisit = mount();
    expect(revisit.service.current()?.months).toEqual(expected);
    expect(acquire).toHaveBeenCalledTimes(1);

    owner.set({ kind: 'facility', guid: snapshot().facilities[0].guid });
    expect(revisit.service.current()).toBeUndefined();
    TestBed.tick();
    await vi.waitFor(() => expect(revisit.service.current()?.months).toEqual(expected));
    expect(acquire).toHaveBeenCalledTimes(2);

    fingerprint.set('changed-reading');
    revision.set(3);
    expect(revisit.service.current()).toBeUndefined();
    TestBed.tick();
    await vi.waitFor(() => expect(revisit.service.current()?.months).toEqual(expected));
    expect(acquire).toHaveBeenCalledTimes(3);

    revisit.leave();
    sessionRevision.set(2);
    const replacement = mount();
    expect(replacement.service.current()).toBeUndefined();
    await vi.waitFor(() => expect(replacement.service.current()?.months).toEqual(expected));
    expect(acquire).toHaveBeenCalledTimes(4);
  });

  it('retries a failed discovery and ignores results from a scope superseded in flight', async () => {
    const { mount, owner, snapshot } = setup();
    const pending: { signal: AbortSignal; resolve(months: readonly number[]): void; reject(error: Error): void }[] = [];
    vi.spyOn(TestBed.inject(HomeUtilityCoverage), 'calculate').mockImplementation((_snapshot, _canonical, _scope, _sources, _key, signal) =>
      new Promise((resolve, reject) => pending.push({ signal, resolve, reject })));
    const { service } = mount();
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending[0].reject(new Error('Worker failed'));
    await vi.waitFor(() => expect(service.fiscalYears().state).toBe('error'));

    service.retry();
    TestBed.tick();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    owner.set({ kind: 'facility', guid: snapshot().facilities[0].guid });
    TestBed.tick();
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    expect(pending[1].signal.aborted).toBe(true);
    pending[1].resolve([civilMonthIndex('2025-01-01')]);
    pending[2].resolve([civilMonthIndex('2025-02-01')]);
    await vi.waitFor(() => expect(service.current()?.months).toEqual([civilMonthIndex('2025-02-01')]));
  });
});
