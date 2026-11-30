import { Component, inject } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PortalModule } from '@angular/cdk/portal';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { cdp, page } from 'vitest/browser';
import { vi } from 'vitest';
import { LocalStorageService } from 'ngx-webstorage';
import { IndexedDbTestHarness, IndexedDbTestSeed } from '@data/indexedDB/testing/indexed-db-test-harness';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewIdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { HomeCommands } from '@data/account-workspace/home-commands.service';
import { AccountWorkspaceLoaderService } from '@data/account-workspace/account-workspace-loader.service';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { BackupPreparationService } from '@data/backup/backup-preparation.service';
import { WorkspaceBackupSnapshotBuilder } from '@data/backup/backup-snapshot-builder.service';
import { BackupImportCommandService } from '@data/backup/backup-import-command.service';
import { readHomeDashboard, readHomeOwner } from '@data/home/home-record';
import { captureHomeViewPreferences } from '@domain/home/home-views';
import { LoadingService } from '@app/core-components/loading/loading.service';
import { homeOwnerState } from '@domain/home/testing/home-fixtures';
import { accountAnalysisFixture } from '@domain/visualizations/testing/analysis-fixtures';
import { homeOwnerRoute } from '@app/v1/routing/workspace-route';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { PreviewComponent } from '@app/v1/visualizations/preview/preview/preview.component';
import { HomeDashboardComponent } from './dashboard/dashboard.component';
import { HomeModule } from './home.module';
import { HomeTemplateCatalog } from './home-template-catalog.service';
import { HomeContext } from './home-context.service';
import { HomeEditor } from './home-editor.service';
import { HomeGoalsComponent } from './goals/goals.component';
import { homeDefaultGuard, homeLeaveGuard } from './home-navigation.guards';

@Component({ imports: [RouterOutlet, PortalModule],
  template: '<div class="v1-route-stage"><div class="v1-workspace"><section class="v1-workspace__main"><router-outlet/></section><div class="v1-workspace__notifications">Transient notice</div></div></div><ng-template [cdkPortalOutlet]="modal.activePortal()"/>',
  styles: '.v1-workspace__main {height: 650px; overflow: auto;}' })
class DefaultHomeHost { readonly modal = inject(ModalPortalService); }

const initialAccount = getNewIdbAccount();
const account = { ...initialAccount, guid: 'account-a', id: 1, name: 'Account A',
  sustainabilityQuestions: { ...initialAccount.sustainabilityQuestions, energyReductionGoal: false, waterReductionGoal: false } };
const facility = { ...getNewIdbFacility(account), guid: 'facility-a', id: 1, name: 'Facility A' };
const accountOwner = { kind: 'account' as const, guid: account.guid }, facilityOwner = { kind: 'facility' as const, guid: facility.guid };
const routes = ['account/:accountGuid', 'facility/:facilityGuid'].flatMap(owner => [
  { path: `v1/workspace/${owner}/home/overview`, component: HomeDashboardComponent, canActivate: [homeDefaultGuard], canDeactivate: [homeLeaveGuard] },
  { path: `v1/workspace/${owner}/home/built-in/:template/:version`, component: HomeDashboardComponent, canDeactivate: [homeLeaveGuard] }
]);

describe('complete production Home first entry', () => {
  let harness: IndexedDbTestHarness, fixture: ComponentFixture<DefaultHomeHost>, store: AccountWorkspaceStore, router: Router;
  async function start(seed: IndexedDbTestSeed) {
    TestBed.configureTestingModule({ imports: [DefaultHomeHost, HomeModule], providers: [provideRouter(routes),
      { provide: LocalStorageService, useValue: { retrieve: () => null, store: () => {}, clear: () => {} } }
    ] });
    // Keep native computation; Angular's test runner serves emitted Worker assets at its root.
    const NativeWorker = globalThis.Worker;
    const workers = vi.spyOn(globalThis, 'Worker').mockImplementation(function(url, options) {
      const original = new URL(url, location.href), filename = original.pathname.split('/').at(-1)!;
      return new NativeWorker(/^worker-[\w-]+\.js$/.test(filename) ? new URL(`/${filename}`, original) : original, options);
    });
    harness = await IndexedDbTestHarness.create('home6-default'); await harness.seed(seed);
    store = TestBed.inject(AccountWorkspaceStore); router = TestBed.inject(Router);
    await TestBed.inject(AccountWorkspaceService).selectAccount(account.guid);
    fixture = TestBed.createComponent(DefaultHomeHost); fixture.nativeElement.className = 'v1-root';
    return workers;
  }
  async function settle() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }
  const ids = () => [...fixture.nativeElement.querySelectorAll('[data-widget-id]')].map((element: HTMLElement) => element.dataset['widgetId']);
  async function database() {
    return Object.fromEntries(await Promise.all(Object.keys(await harness.getSchema()).map(async name => [name, await harness.getAll(name)])));
  }
  afterEach(async () => {
    fixture?.destroy(); vi.restoreAllMocks();
    await (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media: '' });
    await page.viewport(1200, 900); await harness?.destroy();
  });

  it('opens populated owner-bound Home without writes, preserves deliberate empty sets and scopes empty water meters', async () => {
    await start({ accounts: [account], facilities: [facility] });
    const before = await database();
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    expect(router.url).toContain('/account/account-a/home/built-in/home/1');
    expect(ids()).toEqual(['HOME.actions', 'HOME.energy-goal', 'HOME.energy-trend']);
    expect(fixture.nativeElement.textContent).toContain('No goal set');
    expect(fixture.nativeElement.textContent).toContain('Choose an Active for reporting');
    expect(TestBed.inject(HomeContext).owner()).toEqual(accountOwner); // A one-facility portfolio retains account ownership.
    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    expect(router.url).toContain('/facility/facility-a/home/built-in/home/1');
    const snapshot = store.snapshot()!;
    const other = { ...facility, guid: 'other', id: 2 };
    const water = { ...getNewIdbUtilityMeter(other.guid, account.guid, false, 'MMBtu'), source: 'Water Intake' as const };
    store.publishCommitted({ ...snapshot, facilities: [facility, other], meters: [water] }, {}); await settle();
    expect(ids()).toHaveLength(3);
    store.publishCommitted({ ...snapshot, meters: [{ ...water, facilityId: facility.guid }] }, {}); await settle();
    expect(ids()).toEqual(['HOME.actions', 'HOME.energy-goal', 'HOME.energy-trend', 'HOME.water-goal', 'HOME.water-trend']);
    store.publishCommitted({ ...snapshot, account: { ...snapshot.account, isSingleFacilityCompany: true } }, {});
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    expect(router.url).toContain('/facility/facility-a/home/built-in/home/1');
    expect(TestBed.inject(HomeContext).owner()).toEqual(facilityOwner);
    store.publishCommitted({ ...snapshot, homeOwners: [getNewIdbHomeOwner(account.guid, facilityOwner, homeOwnerState())] }, {}); await settle();
    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    expect(ids()).toEqual([]); expect(fixture.nativeElement.textContent).toContain('No dashboards');
    expect(await database()).toEqual(before);
  });

  it('shares native results between goal and trend, retains source values, prints committed content and invalidates selection loss', async () => {
    const data = accountAnalysisFixture();
    const selected = { ...data.snapshot.account, selectedEnergyAnalysisId: data.analysis.guid,
      sustainabilityQuestions: { ...data.snapshot.account.sustainabilityQuestions, energyReductionGoal: false } };
    const workers = await start({ accounts: [selected], facilities: [...data.snapshot.facilities], utilityMeter: [...data.snapshot.meters],
      utilityMeterData: [...data.snapshot.meterData], utilityMeterGroups: [...data.snapshot.meterGroups],
      analysisItems: data.snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: [...data.snapshot.accountAnalyses] });
    const before = await database();
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const preview = () => fixture.debugElement.query(By.directive(PreviewComponent)).componentInstance as PreviewComponent;
    const goal = () => fixture.debugElement.query(By.directive(HomeGoalsComponent)).componentInstance as HomeGoalsComponent;
    await vi.waitFor(() => {
      fixture.detectChanges(); expect(preview().preview.state().state, JSON.stringify(preview().preview.state())).toBe('ready');
      expect(Object.values(goal().results())[0]?.state).toBe('ready');
      expect(TestBed.inject(WorkspaceStatusService).state()).toBe('ready');
      expect(fixture.nativeElement.querySelector('canvas')).not.toBeNull();
    }, { timeout: 15000 });
    expect(workers).toHaveBeenCalledTimes(2); // Shared canonical calendarization and one authoritative account result calculation.
    expect(fixture.nativeElement.textContent).toContain('Portfolio baseline');
    expect(fixture.nativeElement.textContent).toContain('No goal set');
    expect(fixture.nativeElement.querySelectorAll('.chart-values tbody tr').length).toBeGreaterThan(12);
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); await settle();
    const trend = editor.session()!.definition!.widgets.find(widget => widget.templateKey === 'HOME.energy-trend')!;
    editor.updateWidget({ ...trend, title: 'Unsaved trend title' }); await settle();
    await page.viewport(390, 700);
    expect(fixture.nativeElement.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    await (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media: 'print' });
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.querySelector('.chart-values tbody tr')).not.toBeNull(); });
    expect(fixture.nativeElement.textContent).not.toContain('Unsaved trend title');
    expect(editor.session()?.definition?.widgets.find(widget => widget.id === trend.id)?.title).toBe('Unsaved trend title');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.chart-values')).position).toBe('static');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.v1-workspace__main')).overflow).toBe('visible');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.v1-workspace__notifications')).display).toBe('none');
    expect(getComputedStyle(fixture.nativeElement).backgroundImage).toBe('none');
    store.publishCommitted({ ...store.snapshot()!, account: { ...selected, selectedEnergyAnalysisId: undefined } }, {}); await settle();
    expect(preview().preview.state().state).toBe('setup-required');
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();
    expect(fixture.nativeElement.querySelector('.chart-values table')).toBeNull();
    expect(fixture.nativeElement.querySelector('dl')).toBeNull();
    expect(await database()).toEqual(before);
  });

  it.each(['account', 'facility'] as const)('round trips the actual %s Home customization and its baseline without creating charts or losing owner bindings', async kind => {
    await start({ accounts: [account], facilities: [facility] });
    const owner = kind === 'account' ? accountOwner : facilityOwner;
    const catalog = TestBed.inject(HomeTemplateCatalog), commands = TestBed.inject(HomeCommands);
    const reference = { kind: 'built-in' as const, template: 'home' as const, version: 1 };
    const blueprint = catalog.buildBuiltIn(reference, account.guid, owner);
    const views = captureHomeViewPreferences(catalog.builtInViews(account.guid, owner).map(item => ({ reference: item.reference, available: true, visible: true })), reference);
    const outcome = await commands.submit(commands.prepareCreate(owner, { ...blueprint, dashboard: { ...blueprint.dashboard, name: 'My independent Home' } }, views));
    expect(outcome.state).toBe('committed');
    const source = store.snapshot()!, builder = new WorkspaceBackupSnapshotBuilder();
    const raw = kind === 'account' ? builder.buildAccountBackup(source) : builder.buildFacilityBackup(source, facility.guid);
    const backup = new BackupPreparationService().prepare(JSON.parse(JSON.stringify(raw)));
    const writer = new BackupImportCommandService(TestBed.inject(IndexedDbTransactionService),
      { setCurrentLoadingIndex() {}, setLoadingMessage() {} } as unknown as LoadingService);
    let destination: string;
    if (kind === 'account') destination = (await writer.importAccountBackupFile(backup, 0)).guid;
    else {
      destination = 'destination'; await harness.seed({ accounts: [{ ...account, id: 2, guid: destination }] });
      await writer.importFacilityBackupFile(backup, destination, 0);
    }
    const restored = await TestBed.inject(AccountWorkspaceLoaderService).load(destination);
    expect(restored.savedVisualizations).toEqual([]); expect(restored.homeDashboards).toHaveLength(1);
    const transferredOwner = kind === 'account' ? { kind, guid: destination } : { kind, guid: restored.facilities[0].guid };
    const record = restored.homeDashboards[0], read = readHomeDashboard(record), ownerRead = readHomeOwner(restored.homeOwners[0]);
    expect(read.state).toBe('valid'); expect(ownerRead.state).toBe('valid');
    if (read.state !== 'valid' || ownerRead.state !== 'valid') throw new Error('Expected supported transferred Home');
    expect(read.value).toMatchObject({ name: 'My independent Home', builtIn: reference });
    expect(ownerRead.value.views?.default).toEqual(reference);
    for (const definition of [read.value, record.template!.baseline]) {
      expect(definition.widgets.map(widget => widget.templateKey)).toEqual(blueprint.dashboard.widgets.map(widget => widget.templateKey));
      for (const widget of definition.widgets) {
        if (widget.kind === 'goal') expect(widget.binding).toMatchObject({ kind: 'reporting', owner: transferredOwner });
        if (widget.kind === 'built-in-chart') expect(widget.reference.owner).toEqual(transferredOwner);
      }
    }
    expect(record.template?.customized).toBe(true);
    await TestBed.inject(AccountWorkspaceService).selectAccount(destination);
    await router.navigate(homeOwnerRoute(transferredOwner)); await settle();
    expect(TestBed.inject(HomeContext).selected()?.record?.guid).toBe(record.guid);
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toBe('My independent Home');
    expect((await TestBed.inject(AccountWorkspaceLoaderService).load(account.guid)).homeDashboards).toEqual(source.homeDashboards);
  });
});
