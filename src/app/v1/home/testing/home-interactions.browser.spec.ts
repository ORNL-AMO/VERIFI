import { availableHomeCharts } from '../widgets/home-widget-view';
import { inspectVisualizationReferences } from '@data/account-workspace/visualization-reference-inspection';
import { Component, NgModule, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PortalModule } from '@angular/cdk/portal';
import { Router, RouterModule, provideRouter } from '@angular/router';
import { page, cdp, userEvent } from 'vitest/browser';
import { vi } from 'vitest';
import { LocalStorageService } from 'ngx-webstorage';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceLoaderService } from '@data/account-workspace/account-workspace-loader.service';
import { HomeCommands } from '@data/account-workspace/home-commands.service';
import { HomeCommandHandler } from '@data/account-workspace/handlers/home-command-handler.service';
import { VisualizationCommandHandler } from '@data/account-workspace/handlers/visualization-command-handler.service';
import { readHomeDashboard, readHomeOwner } from '@data/home/home-record';
import { readSavedVisualization } from '@data/visualizations/saved-visualization-record';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { HomeModule } from '../home.module';
import { HomeDashboardComponent } from '../dashboard/dashboard.component';
import { HomeEditor } from '../dashboard/editing/home-editor.service';
import { HomeContext } from '../context/home-context.service';
import { HomeBrowseSession } from '../display/home-browse-session.service';
import { HomeLibrarySave } from '../dashboard/home-library-save.service';
import { homeDefaultGuard, homeLeaveGuard } from '../navigation/home-navigation.guards';
import { HOME_ROUTE } from '../home.routes';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { VisualizationNavigationService } from '@app/v1/visualizations/visualization-navigation.service';
import { protectedNavigationPreflightGuard } from '@app/v1/shared/navigation/unsaved-changes.guard';
import { homeAccountOwner } from '@domain/home/testing/home-fixtures';
import { homeDisplayDraft, homeDisplayRaw } from '../display/display-controls/display-controls.component';
import { homeOwnerRoute } from '@app/v1/routing/workspace-route';
import { HOME_RECIPES } from '../templates/home-recipes';
import { HOME_COMPLETE_RECIPES, type CompleteHomeRecipe } from '../templates/home-template-catalog.service';

@Component({ standalone: false, template: '<div class="v1-workspace__main" style="height: 450px; overflow: auto" [attr.inert]="modal.workspaceBlocked() ? &quot;&quot; : null"><router-outlet/></div><ng-template [cdkPortalOutlet]="modal.activePortal()"/>' })
class HomeInteractionHost { readonly modal = inject(ModalPortalService); }
@Component({ standalone: true, template: '<h1>Saved visualization</h1>' })
class SavedDestination {}
@NgModule({ declarations: [HomeInteractionHost], imports: [CommonModule, RouterModule, PortalModule, HomeModule] })
class HomeInteractionModule {}
const account = { ...getNewIdbAccount(), id: 1, guid: 'account-a', name: 'Account A' };
const facility = { ...getNewIdbFacility(account), id: 1, guid: 'facility-a', energyUnit: 'kWh', volumeLiquidUnit: 'kgal', energyIsSource: false };
const reference = { kind: 'built-in' as const, template: 'home' as const, version: 1 };
const widgetId = 'test-energy-trend';
const homeRecipe = HOME_RECIPES[0];
const homeWithReportingChart: CompleteHomeRecipe = {
  ...homeRecipe,
  build(accountGuid, owner) {
    const blueprint = homeRecipe.build(accountGuid, owner);
    return { ...blueprint, dashboard: { ...blueprint.dashboard, widgets: [...blueprint.dashboard.widgets, {
      id: widgetId, templateKey: widgetId, kind: 'built-in-chart', title: 'Energy rolling improvement', size: 'half', visibility: 'always',
      reference: { kind: 'built-in', recipe: 'reporting-energy-rolling', version: 1, owner }, inherit: [], overrides: {}
    }] } };
  }
};
const routes = ['account/:accountGuid', 'facility/:facilityGuid'].flatMap(owner => [
  { path: `v1/workspace/${owner}`, children: [HOME_ROUTE] },
  { path: `v1/workspace/${owner}/home/overview`, component: HomeDashboardComponent, canActivate: [protectedNavigationPreflightGuard, homeDefaultGuard], canDeactivate: [homeLeaveGuard], runGuardsAndResolvers: 'always' as const },
  { path: `v1/workspace/${owner}/home/built-in/:template/:version`, component: HomeDashboardComponent, canActivate: [protectedNavigationPreflightGuard], canDeactivate: [homeLeaveGuard], runGuardsAndResolvers: 'always' as const },
  { path: `v1/workspace/${owner}/home/dashboard/:dashboardGuid`, component: HomeDashboardComponent, canActivate: [protectedNavigationPreflightGuard], canDeactivate: [homeLeaveGuard], runGuardsAndResolvers: 'always' as const }
]);

describe('production Home preferences, library save and return in Chromium', () => {
  let harness: IndexedDbTestHarness, store: AccountWorkspaceStore, workspace: AccountWorkspaceService, router: Router, fixture: ComponentFixture<HomeInteractionHost>;
  async function start(includeReportingChart = false, standardHome = false) {
    TestBed.configureTestingModule({ imports: [HomeInteractionModule], providers: [provideRouter([...routes,
      { path: 'v1/workspace/account/:accountGuid/visualization/workbench/:visualizationGuid', component: SavedDestination, canActivate: [protectedNavigationPreflightGuard] }]),
      { provide: LocalStorageService, useValue: { retrieve: () => null, store: () => {}, clear: () => {} } },
      { provide: HOME_COMPLETE_RECIPES, useValue: includeReportingChart ? [homeWithReportingChart] : HOME_RECIPES }
    ] });
    harness = await IndexedDbTestHarness.create('home4-interactions'); await harness.seed({ accounts: [account], facilities: [facility] });
    store = TestBed.inject(AccountWorkspaceStore); workspace = TestBed.inject(AccountWorkspaceService); router = TestBed.inject(Router);
    await workspace.selectAccount(account.guid);
    fixture = TestBed.createComponent(HomeInteractionHost); fixture.nativeElement.className = 'v1-root';
    const entry = homeOwnerRoute(homeAccountOwner);
    await router.navigate(standardHome ? entry : [...entry, 'overview']); await settle();
  }
  afterEach(async () => { await (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media: '' }); fixture?.destroy(); vi.restoreAllMocks(); await harness?.destroy(); await page.viewport(1200, 900); });
  async function settle() { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); }
  async function click(name: string) {
    const scope = fixture.nativeElement.querySelector('[role=dialog]') ? page.getByRole('dialog') : page;
    await scope.getByRole('button', { name, exact: true }).click(); await settle();
  }
  async function author(action: (editor: HomeEditor) => void | Promise<void>) {
    await action(TestBed.inject(HomeEditor));
    await settle();
  }
  async function saved() { await vi.waitFor(() => { fixture.detectChanges(); expect(TestBed.inject(HomeEditor).saving()).toBe(false); }); await settle(); }
  function definition() { const read = readHomeDashboard(store.homeDashboards()[0]); if (read.state !== 'valid') throw new Error('Expected readable customization'); return read.value; }

  it('shows concrete browsing choices and restores defaults without writes', async () => {
    await start(false, true);
    await page.viewport(390, 900);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-home-display-controls')).toBeNull();
    await click('Home Settings');
    const dialog = root.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.textContent).not.toMatch(/current session|opted-in widgets|Base settings|Follow owner/i);
    expect(dialog.textContent).not.toMatch(/Dashboard actions|Dashboard order|Create dashboard|Edit dashboard|Duplicate dashboard|Delete dashboard|Restore from template|Set as default|Enable editing|Save as dashboard defaults/);
    expect([...dialog.querySelectorAll('select')].map(select => select.value)).toEqual([account.energyUnit, account.volumeLiquidUnit]);
    expect(getComputedStyle(dialog.querySelector('app-home-display-controls > fieldset')!).borderTopWidth).toBe('0px');
    expect([...dialog.querySelectorAll('footer button')].map(button => button.textContent?.trim())).toEqual(['Use Defaults', 'Done']);
    const browse = TestBed.inject(HomeBrowseSession);
    const latest = page.getByRole('radio', { name: /latest eligible data/ });
    const source = page.getByRole('radio', { name: 'Source', exact: true });
    const market = page.getByRole('radio', { name: 'Market', exact: true });
    const location = page.getByRole('radio', { name: 'Location', exact: true });
    const setEmissions = async (displayEmissions: boolean) => {
      store.publishCommittedPatch({ account: { ...store.account()!, displayEmissions } }); await settle();
    };
    await expect.element(latest).toBeChecked();
    await expect.element(source).toBeChecked();
    await expect.element(market).not.toBeInTheDocument();
    await expect.element(location).not.toBeInTheDocument();
    await setEmissions(true);
    await expect.element(market).toBeChecked();
    expect(browse.current()).toBeUndefined();
    expect(dialog.contains(document.activeElement)).toBe(true);
    [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Done')!.focus();
    await userEvent.tab(); await settle();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(root.querySelector('.v1-workspace__main')?.hasAttribute('inert')).toBe(true);
    expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(window.innerWidth);
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    await market.click(); await userEvent.keyboard('{ArrowRight}'); await settle();
    await expect.element(location).toBeChecked();
    await setEmissions(false);
    await expect.element(location).not.toBeInTheDocument();
    expect(browse.effective()).toEqual({ emissionsTreatment: 'location' });
    await setEmissions(true);
    await expect.element(location).toBeChecked();
    await page.getByRole('radio', { name: 'Selected months', exact: true }).click(); await settle();
    await page.getByLabelText('Start month', { exact: true }).fill('2024-01'); await settle();
    expect(browse.current()?.draft?.valid).toBe(false);
    await click('Done');
    expect(document.activeElement).toBe(root.querySelector('.home-settings-button'));
    await click('Home Settings');
    expect((root.querySelector('[formControlName=start]') as HTMLInputElement).value).toBe('2024-01');
    await userEvent.keyboard('{Escape}'); await settle();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(root.querySelector('.home-settings-button'));
    await click('Home Settings');
    await click('Use Defaults');
    expect(browse.current()).toBeUndefined();
    expect(root.querySelector('[formControlName=start]')).toBeNull();
    await expect.element(latest).toBeChecked();
    await expect.element(market).toBeChecked();
    await page.getByRole('radio', { name: 'All history', exact: true }).click(); await settle();
    await page.getByRole('combobox', { name: 'Energy units', exact: true }).selectOptions('kWh'); await settle();
    expect(browse.effective()).toEqual({ period: { kind: 'all-history' }, displaySettings: { units: { energy: { kind: 'pinned', value: 'kWh' } } } });
    await (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media: 'print' });
    await vi.waitFor(() => expect(getComputedStyle(root.querySelector('.home-settings-panel')!).display).toBe('none'));
    await (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media: '' });
    await router.navigate(homeOwnerRoute({ kind: 'facility', guid: facility.guid })); await settle();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(browse.current()?.draft).toBeUndefined();
    await click('Home Settings');
    expect([...root.querySelectorAll('[role=dialog] select')].map(select => (select as HTMLSelectElement).value)).toEqual([facility.energyUnit, facility.volumeLiquidUnit]);
    await expect.element(page.getByRole('radio', { name: 'Site', exact: true })).toBeChecked();
    await expect.element(market).toBeChecked();
    await setEmissions(false);
    await expect.element(market).not.toBeInTheDocument();
    await expect.element(location).not.toBeInTheDocument();
    for (const table of ['homeOwners', 'homeDashboards', 'savedVisualizations'] as const) expect(await harness.getAll(table)).toEqual([]);
  });

  it('views without writes, cancels a protected built-in draft, saves preferences once, reloads, restores and preserves deletion intent', async () => {
    await start();
    expect(router.url).toContain('/home/built-in/home/1');
    expect(await harness.getAll('homeOwners')).toEqual([]); expect(await harness.getAll('homeDashboards')).toEqual([]); expect(await harness.getAll('savedVisualizations')).toEqual([]);
    await author(editor => editor.beginEdit()); await page.getByLabelText('Dashboard name', { exact: true }).fill('Unsaved Home');
    const leave = router.navigate(homeOwnerRoute({ kind: 'facility', guid: facility.guid }));
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Leave unsaved Home changes?'); });
    expect(page.getByRole('dialog')).toBeDefined(); await click('Keep current Home state'); await expect(leave).resolves.toBe(false);
    expect(TestBed.inject(HomeEditor).session()?.definition?.name).toBe('Unsaved Home');
    await click('Cancel editing'); await click('Discard draft');
    expect(store.homeDashboards()).toEqual([]); expect(store.savedVisualizations()).toEqual([]);
    await author(editor => editor.beginEdit()); await page.getByLabelText('Dashboard name', { exact: true }).fill('My Home'); await click('Save dashboard'); await saved();
    expect(store.homeDashboards()).toHaveLength(1); expect(store.homeOwners()).toHaveLength(1); expect(store.savedVisualizations()).toEqual([]);
    expect(router.url).toContain('/home/built-in/home/1'); expect(definition().name).toBe('My Home');
    expect(store.homeDashboards()[0].template?.baseline.name).toBe('Home');
    expect(store.homeDashboards()[0].template?.customized).toBe(true);
    const owner = readHomeOwner(store.homeOwners()[0]); expect(owner.state === 'valid' && owner.value.views?.catalog).toEqual([reference]);
    const loaded = await TestBed.inject(AccountWorkspaceLoaderService).load(account.guid); expect(loaded.homeDashboards[0]).toEqual(store.homeDashboards()[0]);
    await author(editor => editor.beginRestore()); await click('Review restore'); await click('Restore dashboard'); await saved();
    expect(definition().name).toBe('Home'); expect(store.savedVisualizations()).toEqual([]);
    await author(editor => editor.requestDelete()); await click('Delete dashboard'); await saved();
    expect(store.homeDashboards()).toEqual([]); expect(TestBed.inject(HomeContext).entries()).toEqual([]);
    await workspace.reloadActiveWorkspace(false); expect(TestBed.inject(HomeContext).entries()).toEqual([]);
    await router.navigate(homeOwnerRoute({ kind: 'facility', guid: facility.guid })); await settle();
    expect(TestBed.inject(HomeContext).selected()?.reference).toEqual(reference); expect(store.homeDashboards()).toEqual([]);
    await harness.reopen(); expect((await TestBed.inject(AccountWorkspaceLoaderService).load(account.guid)).homeDashboards).toEqual([]);
  });

  it('keeps browsing local, retains invalid dates, saves defaults through a stable rejected proposal and recovers publication without replay', async () => {
    await start();
    const browse = TestBed.inject(HomeBrowseSession), editor = TestBed.inject(HomeEditor), handler = TestBed.inject(HomeCommandHandler);
    const draft = homeDisplayDraft({ ...homeDisplayRaw({}), period: 'fixed', start: '2024-01', end: '2024-12' }, {});
    browse.update(draft); browse.update({ ...draft, raw: { ...draft.raw, end: '' }, valid: false }); await settle();
    expect(browse.effective()).toEqual(draft.value); expect(store.homeOwners()).toEqual([]);
    browse.update(draft); const execute = vi.spyOn(handler, 'execute').mockRejectedValueOnce(new Error('Storage unavailable'));
    await editor.saveDisplayDefaults(browse.effective()); await saved();
    const proposal = editor.session()?.proposal; expect(editor.session()?.definition?.defaults).toEqual(draft.value); expect(store.homeDashboards()).toEqual([]);
    vi.spyOn(workspace, 'reloadActiveWorkspace').mockRejectedValueOnce(new Error('Publication unavailable'));
    await click('Retry save'); await saved(); expect(editor.session()?.outcome?.state).toBe('refresh-required');
    expect(await harness.getAll('homeDashboards')).toHaveLength(1); const count = execute.mock.calls.length;
    await click('Refresh saved change'); await saved(); expect(execute).toHaveBeenCalledTimes(count);
    expect(definition().defaults).toEqual(draft.value); expect(store.savedVisualizations()).toEqual([]);
    expect(proposal?.operationGuid).toBe(execute.mock.calls[1][0].operationGuid);
  });

  it('creates one reusable visualization only after explicit save, checks stale Home revisions and refreshes without a second write', async () => {
    await start(true);
    const library = TestBed.inject(HomeLibrarySave), handler = TestBed.inject(VisualizationCommandHandler);
    await click('Save as visualization'); await page.getByLabelText('Visualization name', { exact: true }).fill('Reusable progress');
    expect(store.savedVisualizations()).toEqual([]); await click('Cancel library save'); expect(store.savedVisualizations()).toEqual([]);
    await click('Save as visualization'); await page.getByLabelText('Visualization name', { exact: true }).fill('Reusable progress');
    const create = vi.spyOn(handler, 'create'); vi.spyOn(workspace, 'reloadActiveWorkspace').mockRejectedValueOnce(new Error('Publication unavailable'));
    await click('Save to visualization library'); await vi.waitFor(() => { fixture.detectChanges(); expect(library.refreshRequired()).toBe(true); });
    const guid = library.proposal()!.guid; expect(await harness.getAll('savedVisualizations')).toHaveLength(1);
    await click('Retry library refresh'); await vi.waitFor(() => { fixture.detectChanges(); expect(library.saved()?.guid).toBe(guid); });
    expect(create).toHaveBeenCalledTimes(1); expect(store.homeOwners()).toEqual([]); expect(store.homeDashboards()).toEqual([]);
    const read = readSavedVisualization(store.savedVisualizations()[0]); expect('definition' in read && read.definition.sources[0]).toMatchObject({ reporting: { kind: 'reporting', owner: homeAccountOwner } });
    expect(fixture.nativeElement.textContent).toContain('still uses its built-in configuration');
    await click('Save as visualization');
    await TestBed.inject(HomeCommands).submit(TestBed.inject(HomeCommands).prepareConfigure(homeAccountOwner, { version: 1, initialized: true, dashboardOrder: [], deletedStarters: [], views: { version: 1, catalog: [reference], order: [reference], default: reference, hidden: [], deleted: [] } }));
    await click('Save to visualization library'); await vi.waitFor(() => { fixture.detectChanges(); expect(library.saving()).toBe(false); });
    expect(library.proposal()).toBeDefined(); expect(store.savedVisualizations()).toHaveLength(1); await click('Cancel library save');
  });

  it('explicitly replaces a built-in widget with the reviewed saved link without another library write', async () => {
    await start(true);
    const library = TestBed.inject(HomeLibrarySave);
    await click('Save as visualization'); await click('Save to visualization library');
    await vi.waitFor(() => { fixture.detectChanges(); expect(library.saved()).toBeDefined(); });
    const guid = library.saved()!.guid;
    expect(availableHomeCharts(store.snapshot()!).map(item => item.guid), JSON.stringify({ read: readSavedVisualization(store.savedVisualizations()[0]), snapshot: store.snapshot()?.account })).toContain(guid);
    await author(editor => editor.beginEdit()); await page.getByRole('article', { name: 'Energy rolling improvement', exact: true }).getByRole('combobox', { name: 'Replace with saved visualization', exact: true }).selectOptions(guid); await settle();
    expect(TestBed.inject(HomeEditor).canSave()).toBe(false);
    await click('Use selected chart'); await click('Save dashboard'); await saved();
    expect(definition().widgets.find(widget => widget.templateKey === widgetId)).toMatchObject({ kind: 'visualization', visualizationGuid: guid });
    expect(store.savedVisualizations()).toHaveLength(1); expect(store.homeDashboards()).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('committed shared edits apply here');
  });

  it('returns to the reviewed Home widget with session filters, then falls back after deletion without reviving it', async () => {
    await start(true);
    const browse = TestBed.inject(HomeBrowseSession), navigation = TestBed.inject(VisualizationNavigationService), home = TestBed.inject(HomeContext);
    const draft = homeDisplayDraft({ ...homeDisplayRaw({}), period: 'all-history' }, {}); browse.update(draft);
    const token = { accountGuid: account.guid, owner: homeAccountOwner, reference, widgetId, chartGuid: 'chart-a' };
    const main = fixture.nativeElement.querySelector('.v1-workspace__main') as HTMLElement; main.scrollTop = 180; const scroll = main.scrollTop; expect(scroll).toBeGreaterThan(0);
    expect(await navigation.openFromHome(token)).toBe(true); await settle(); expect(router.url).toContain('workbench/chart-a');
    expect(await navigation.returnToDashboard(account.guid)).toBe(true); await settle(); expect(browse.current()?.draft).toEqual(draft); expect(Math.abs(main.scrollTop - scroll)).toBeLessThan(2);
    expect(document.activeElement?.closest('[data-widget-id]')?.getAttribute('data-widget-id')).toBe(widgetId);
    await navigation.openFromHome(token); await settle();
    const commands = TestBed.inject(HomeCommands);
    await commands.submit(commands.prepareConfigure(homeAccountOwner, { version: 1, initialized: true, dashboardOrder: [], deletedStarters: [], views: { version: 1, catalog: [reference], order: [reference], hidden: [], deleted: [reference] } }));
    await navigation.returnToDashboard(account.guid); await settle(); expect(home.entries()).toEqual([]); expect(router.url).toBe('/v1/workspace/account/account-a/home');
    expect(document.activeElement?.id).toBe('home-title');
  });
});
