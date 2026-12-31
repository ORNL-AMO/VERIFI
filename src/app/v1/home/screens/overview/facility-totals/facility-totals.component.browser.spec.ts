import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import type { HomeDisplayDefaults, HomeOwner } from '@domain/home/home-dashboard';
import { civilMonthIndex } from '@domain/visualizations/visualization-periods';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { meter, reading } from '@app/v1/data/meters/facility-meters.testing';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { vi } from 'vitest';
import { cdp, page } from 'vitest/browser';
import { HomeContext } from '../../../context/home-context.service';
import { HomeBrowseSession } from '../../../display/home-browse-session.service';
import { HomeMapAssets } from '../../../display/home-map-assets.service';
import { HomePrintState } from '../../../display/home-print-state.service';
import { HomeUtilityHistory } from '../../../display/home-utility-history.service';
import { HomeModule } from '../../../home.module';
import { homeSnapshot } from '../../../testing/home-testing';
import { HomeFacilityTotalsComponent } from './facility-totals.component';

function ready(request: VisualizationSourceRequest, value: number): VisualizationSourceResolution {
  const { identity, source } = request;
  if (source.kind !== 'utility' || source.selection?.kind !== 'fixed') throw new Error('Expected selected utility meters.');
  const unit = source.settings?.unit?.kind === 'pinned' ? source.settings.unit.value
    : source.id === 'water' ? 'gal' : source.id === 'cost' ? 'USD' : 'kWh';
  const series = source.selection.guids.map(guid => ({ id: guid, resourceGuid: guid,
    sourceId: source.id, metric: source.measure, label: guid, unit, dimension: source.measure, additive: true }));
  return { identity, state: 'ready', resolved: {
    data: { kind: 'time-series', rows: [{ periodKey: '2025-01', start: '2025-01-01', end: '2025-01-31',
      values: Object.fromEntries(series.map(item => [item.id, { state: 'observed' as const, value, provenance: 'measured' as const, partial: false }])) }] },
    alignment: { kind: 'civil-month', key: 'monthly' }, series, periods: [], references: [], provenance: ['measured'],
    quality: { partial: false, warnings: [] }
  } };
}

function setup({ withPeers = false } = {}) {
  const initial = homeSnapshot();
  const selected = initial.facilities[0];
  const peer = { ...selected, guid: 'facility-b', name: 'Facility B' };
  const owner = signal<HomeOwner>(withPeers ? { kind: 'facility', guid: selected.guid } : { kind: 'account', guid: initial.account.guid });
  const snapshot = {
    ...initial,
    account: { ...initial.account, isSingleFacilityCompany: !withPeers, energyUnit: 'kWh' as const, volumeLiquidUnit: 'gal' as const, energyIsSource: false },
    facilities: withPeers ? [...initial.facilities, peer] : initial.facilities,
    meters: [meter({ guid: 'electricity', groupId: 'group-a' }), meter({ guid: 'intake', source: 'Water Intake', startingUnit: 'gal' }),
      ...(withPeers ? [meter({ guid: 'peer-electricity', facilityId: peer.guid })] : [])],
    meterGroups: [{ ...getNewIdbUtilityMeterGroup('Energy', 'Production', selected.guid, initial.account.guid), guid: 'group-a' }],
    meterData: [reading({ meterId: 'electricity', year: 2025, month: 1, totalCost: 10 })]
  };
  const display = signal<HomeDisplayDefaults>({});
  const printing = signal(false);
  const coverage = signal<{ readonly months?: readonly number[] } | undefined>({ months: [civilMonthIndex('2025-01-01')] });
  const retryCoverage = vi.fn();
  const pending: { request: VisualizationSourceRequest; abort: AbortSignal; complete(value: number): void; fail(): void }[] = [];
  const resolve = (request: VisualizationSourceRequest, abort: AbortSignal) => new Promise<VisualizationSourceResolution>(finish => {
    pending.push({ request, abort, complete: value => finish(ready(request, value)),
      fail: () => finish({ identity: request.identity, state: 'error', message: 'Unavailable.' }) });
  });
  TestBed.configureTestingModule({ imports: [HomeModule], providers: [
    provideRouter([]),
    { provide: HomeContext, useFactory: (workspace: AccountWorkspaceStore) => ({ workspace, owner }), deps: [AccountWorkspaceStore] },
    { provide: HomeBrowseSession, useValue: { effective: display } },
    { provide: HomeMapAssets, useValue: { loadFacilityMap: async () => ({ coordinates: [], stateBoundaries: [], countryBoundaries: [], lakeNames: [] }) } },
    { provide: HomeUtilityHistory, useValue: { current: coverage, retry: retryCoverage } },
    { provide: HomePrintState, useValue: { active: printing } },
    { provide: WorkspaceCalendarizationService, useValue: { currentInputFingerprint: signal('saved readings') } },
    { provide: PreviewRegistry, useValue: { provider: () => ({ resolve }) } }
  ] });
  const workspace = TestBed.inject(AccountWorkspaceStore);
  workspace.publish(snapshot);
  const mount = () => {
    const fixture = TestBed.createComponent(HomeFacilityTotalsComponent);
    fixture.detectChanges();
    return fixture;
  };
  const advance = async () => { await Promise.resolve(); await Promise.resolve(); TestBed.tick(); };
  const calls = (kind: string) => pending.filter(item => item.request.source.id === kind);
  return { workspace, snapshot, display, printing, coverage, retryCoverage, mount, advance, calls };
}

const card = (label: string) => page.getByRole('button', { name: new RegExp(label) });
const emulateMedia = (media: '' | 'print') => (cdp() as { send(method: string, params: unknown): Promise<void> })
  .send('Emulation.setEmulatedMedia', { media });

describe('Overview utility totals', () => {
  it('displays each total as it arrives and retries a failed card without restarting its healthy neighbors', async () => {
    const { mount, advance, calls, retryCoverage } = setup();
    mount();
    const energy = card('Energy consumption'), water = card('Water consumption'), cost = card('Cost');
    await expect.element(energy.getByText('Calculating…')).toBeVisible();
    calls('energy')[0].complete(20); await advance();
    await expect.element(energy.getByText('20', { exact: true })).toBeVisible();
    await expect.element(water.getByText('Calculating…')).toBeVisible();
    await expect.element(cost.getByText('Calculating…')).toBeVisible();
    const pendingCost = calls('cost')[0];
    calls('water')[0].fail(); await advance();
    await expect.element(water.getByText('Unavailable')).toBeVisible();
    await expect.element(cost.getByText('Calculating…')).toBeVisible();
    await page.getByRole('button', { name: 'Retry totals' }).click(); await advance();
    expect(retryCoverage).not.toHaveBeenCalled();
    expect(calls('energy')).toHaveLength(1);
    expect(calls('cost')).toHaveLength(1);
    expect(pendingCost.abort.aborted).toBe(false);
    expect(calls('water')).toHaveLength(2);
    pendingCost.complete(30); await advance();
    await expect.element(cost.getByText('$30', { exact: true })).toBeVisible();
    calls('water')[1].complete(40); await advance();
    await expect.element(water.getByText('40', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Retry totals' })).not.toBeInTheDocument();
  });

  it('retries date discovery before asking for totals if coverage failed', async () => {
    const { mount, advance, calls, coverage, retryCoverage } = setup();
    coverage.set({});
    mount();
    await page.getByRole('button', { name: 'Retry totals' }).click(); await advance();
    expect(retryCoverage).toHaveBeenCalledTimes(1);
    expect(calls('energy')).toHaveLength(0);
    coverage.set({ months: [civilMonthIndex('2025-01-01')] }); await advance();
    expect(calls('energy')).toHaveLength(1);
  });

  it.each([
    { kind: 'fixed', basis: 'calendar', start: '2025-01-01', end: '2025-01-31' },
    { kind: 'all-history' }
  ] as const)('keeps the $kind peer request pending when date coverage is retried', async period => {
    const { mount, advance, calls, coverage, display, retryCoverage } = setup({ withPeers: true });
    display.set({ period });
    retryCoverage.mockImplementation(() => coverage.set(undefined));
    mount();

    const peerCalls = () => calls('energy').filter(item => item.request.identity.scope.kind === 'portfolio');
    expect(peerCalls()).toHaveLength(1);
    const [pendingPeer] = peerCalls();
    expect(pendingPeer.request.period).toEqual(period);

    coverage.set({}); await advance();
    await page.getByRole('button', { name: 'Retry totals' }).click(); await advance();
    expect(retryCoverage).toHaveBeenCalledTimes(1);
    coverage.set({ months: [civilMonthIndex('2025-02-01')] }); await advance();
    expect(pendingPeer.abort.aborted).toBe(false);
    expect(peerCalls()).toHaveLength(1);
  });

  it('restarts peer totals when newly available months change the rolling date bounds', async () => {
    const { mount, advance, calls, coverage } = setup({ withPeers: true });
    mount();

    const peerCalls = () => calls('energy').filter(item => item.request.identity.scope.kind === 'portfolio');
    expect(peerCalls()).toHaveLength(1);
    const [previous] = peerCalls();
    expect(previous.request.period).toMatchObject({ kind: 'fixed', end: '2025-01-31' });

    coverage.set({ months: [civilMonthIndex('2025-02-01')] }); await advance();
    expect(previous.abort.aborted).toBe(true);
    expect(peerCalls()).toHaveLength(2);
    expect(peerCalls()[1].request.period).toMatchObject({ kind: 'fixed', end: '2025-02-28' });
  });

  it('reuses compact ready totals on return, labels prior units and basis through a refresh, and prints only current values', async () => {
    const { mount, advance, calls, display, printing, workspace, snapshot } = setup();
    const original = mount();
    calls('energy')[0].complete(21); calls('water')[0].complete(31); calls('cost')[0].complete(41); await advance();
    const energy = card('Energy consumption'), water = card('Water consumption'), cost = card('Cost');
    await expect.element(energy.getByText('21', { exact: true })).toBeVisible();
    original.destroy();
    mount(); await advance();
    await expect.element(energy.getByText('21', { exact: true })).toBeVisible();
    expect(calls('energy')).toHaveLength(1);
    expect(calls('water')).toHaveLength(1);
    expect(calls('cost')).toHaveLength(1);

    display.set({ displaySettings: { units: { energy: { kind: 'pinned', value: 'MMBtu' } },
      energyTreatment: { kind: 'pinned', value: 'source' } } });
    await advance();
    await expect.element(energy.getByText('21', { exact: true })).toBeVisible();
    await expect.element(energy.getByText('kWh', { exact: true })).toBeVisible();
    await expect.element(energy).toHaveTextContent(/Previous\s*·\s*Feb 2024\s*–\s*Jan 2025\s*·\s*Site energy/);
    await expect.element(water.getByText('31', { exact: true })).toBeVisible();
    await expect.element(cost.getByText('$41', { exact: true })).toBeVisible();
    try {
      await emulateMedia('print');
      expect(printing()).toBe(false);
      await expect.element(energy.getByText('21', { exact: true })).not.toBeVisible();
      await expect.element(water.getByText('31', { exact: true })).toBeVisible();
    } finally {
      await emulateMedia('');
    }
    printing.set(true); await advance();
    await expect.element(energy.getByText('21', { exact: true })).not.toBeInTheDocument();
    await expect.element(water.getByText('31', { exact: true })).toBeVisible();
    printing.set(false); await advance();
    calls('energy')[1].complete(3); await advance();
    await expect.element(energy.getByText('3', { exact: true })).toBeVisible();
    await expect.element(energy.getByText('MMBtu', { exact: true })).toBeVisible();

    workspace.publishCommitted({ ...snapshot, meterGroups: [{ ...snapshot.meterGroups[0], name: 'New production' }] }, {}); await advance();
    expect(calls('energy')).toHaveLength(3);
    calls('energy')[2].complete(3); await advance();
    await page.getByText('Explore facilities', { exact: true }).click();
    await page.getByRole('button', { name: 'Explore Facility A' }).click();
    await expect.element(page.getByText('New production', { exact: true })).toBeVisible();
  });

  it('rejects obsolete totals following a date change and discards ready values for a new account session', async () => {
    const { mount, advance, calls, display, workspace, snapshot } = setup();
    mount();
    const energy = card('Energy consumption');
    display.set({ period: { kind: 'fixed', basis: 'calendar', start: '2025-01-01', end: '2025-01-31' } });
    await advance();
    expect(calls('energy')[0].abort.aborted).toBe(true);
    calls('energy')[1].complete(7); await advance();
    await expect.element(energy.getByText('7', { exact: true })).toBeVisible();
    calls('energy')[0].complete(85); await advance();
    await expect.element(energy.getByText('7', { exact: true })).toBeVisible();

    workspace.publish(snapshot); await advance();
    expect(calls('energy')).toHaveLength(3);
    await expect.element(energy.getByText('7', { exact: true })).not.toBeInTheDocument();
    await expect.element(energy.getByText('Calculating…')).toBeVisible();
  });
});
