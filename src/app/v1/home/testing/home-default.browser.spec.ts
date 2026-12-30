import { Location } from '@angular/common';
import { ImportUploadComponent } from '@app/v1/account/imports/import-upload/import-upload.component';
import { FacilitySettingsModule } from '@app/v1/facility/settings/facility-settings.module';
import { FacilitySettingsFinancialComponent, facilityReportingLeaveGuard } from '@app/v1/facility/settings/financial/facility-settings-financial.component';
import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PortalModule } from '@angular/cdk/portal';
import { echarts } from '@app/v1/shared/charts/echarts';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { cdp, page, userEvent } from 'vitest/browser';
import { vi } from 'vitest';
import type { TreemapSeriesOption } from 'echarts/charts';
import { LocalStorageService } from 'ngx-webstorage';
import { IndexedDbTestHarness, IndexedDbTestSeed } from '@data/indexedDB/testing/indexed-db-test-harness';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewIdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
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
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { homeOwnerState } from '@domain/home/testing/home-fixtures';
import { AnalyticsService } from '@platform/analytics/analytics.service';
import { accountAnalysisFixture } from '@domain/visualizations/testing/analysis-fixtures';
import { homeOwnerRoute } from '@app/v1/routing/workspace-route';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { HomeModule } from '../home.module';
import { HOME_ROUTE } from '../home.routes';
import { HomeTemplateCatalog } from '../templates/home-template-catalog.service';
import { HomeContext } from '../context/home-context.service';
import { HomeEditor } from '../dashboard/editing/home-editor.service';
import { HomeGoalsComponent } from '../widgets/goals/goals.component';
import { AnalysisDataSession } from '@app/v1/visualizations/analysis/analysis-data-session.service';
import { singleSiteAccountRedirectGuard } from '@app/v1/routing/canonical-route.guards';
import { BrowserBackupDownloadService } from '@data/backup/browser-backup-download.service';
import { BackupImportCoordinator } from '@data/backup/backup-import-coordinator.service';
import { ExportToExcelTemplateV3Service } from '@shared/helper-services/export-to-excel-template-v3.service';

@Component({ imports: [RouterOutlet, PortalModule, HomeModule],
  template: '<div class="v1-route-stage"><div class="v1-workspace"><app-home-nav/><section class="v1-workspace__main"><router-outlet/></section><div class="v1-workspace__notifications">Transient notice</div></div></div><ng-template [cdkPortalOutlet]="modal.activePortal()"/>',
  styles: '.v1-workspace__main {height: 650px; overflow: auto;}' })
class DefaultHomeHost { readonly modal = inject(ModalPortalService); }

const initialAccount = getNewIdbAccount();
const account = { ...initialAccount, guid: 'account-a', id: 1, name: 'Account A' };
const facility = { ...getNewIdbFacility(account), guid: 'facility-a', id: 1, name: 'Facility A' };
const accountOwner = { kind: 'account' as const, guid: account.guid }, facilityOwner = { kind: 'facility' as const, guid: facility.guid };
const routes = ['account/:accountGuid', 'facility/:facilityGuid'].map(owner => ({
  path: `v1/workspace/${owner}`,
  canActivateChild: owner.startsWith('account') ? [singleSiteAccountRedirectGuard] : undefined,
  children: [
    HOME_ROUTE,
    ...(owner.startsWith('account') ? [{ path: 'imports/upload', component: ImportUploadComponent }]
      : [{ path: 'settings/financial', component: FacilitySettingsFinancialComponent, canDeactivate: [facilityReportingLeaveGuard] }]),
    { path: '**', redirectTo: 'home' }
  ]
}));

describe('complete production Home first entry', () => {
  let harness: IndexedDbTestHarness, fixture: ComponentFixture<DefaultHomeHost>, store: AccountWorkspaceStore, router: Router;
  async function start(seed: IndexedDbTestSeed) {
    TestBed.configureTestingModule({ imports: [DefaultHomeHost, HomeModule, FacilitySettingsModule], providers: [provideRouter(routes),
      { provide: AnalyticsService, useValue: { sendEvent: vi.fn() } },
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
  const emulateMedia = (media: '' | 'print', features: { name: string; value: string }[] = []) =>
    (cdp() as {send(method: string, params: unknown): Promise<void>}).send('Emulation.setEmulatedMedia', { media, features });
  const ids = () => [...fixture.nativeElement.querySelectorAll('[data-widget-id]')].map((element: HTMLElement) => element.dataset['widgetId']);
  const quickLinks = () => (fixture.nativeElement as HTMLElement).querySelector('nav[aria-label="Quick links"]');
  const quickLinkAnchors = () => [...(quickLinks()?.querySelectorAll('a') ?? [])];
  async function database() {
    return Object.fromEntries(await Promise.all(Object.keys(await harness.getSchema()).map(async name => [name, await harness.getAll(name)])));
  }
  afterEach(async () => {
    fixture?.destroy(); vi.restoreAllMocks(); vi.useRealTimers();
    await emulateMedia('');
    await page.viewport(1200, 900); await harness?.destroy();
  });

  it('opens fixed owner-bound Home without writes, regardless of saved preferences, and scopes empty water meters', async () => {
    await page.viewport(1200, 900);
    await start({ accounts: [account], facilities: [facility] });
    const status = TestBed.inject(WorkspaceStatusService);
    const accountTodos = status.accountTodos;
    const showTodos = signal(true);
    vi.spyOn(status, 'accountTodos').mockImplementation(() => showTodos() ? accountTodos() : []);
    const before = await database();
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    expect(router.url).toBe('/v1/workspace/account/account-a/home');
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.actions']);
    await page.getByRole('button', { name: 'Home Settings', exact: true }).click(); await settle();
    const emptySettings = page.getByRole('dialog', { name: 'Home Settings' });
    await emptySettings.getByRole('radio', { name: 'By Fiscal Year', exact: true }).click();
    await expect.element(emptySettings.getByText('No fiscal years have usable monthly utility data.')).toBeVisible();
    expect(emptySettings.getByRole('combobox', { name: 'Fiscal year', exact: true }).elements()).toHaveLength(0);
    await emptySettings.getByRole('radio', { name: 'All history', exact: true }).click();
    await emptySettings.getByRole('button', { name: 'Done' }).click(); await settle();
    expect(fixture.nativeElement.querySelector('#home-facility-totals-period')?.textContent).toBe('All history');
    expect(fixture.nativeElement.querySelector('.home-widget-grid')).toBeNull();
    const grid = fixture.nativeElement.querySelector('.home-landing-grid') as HTMLElement;
    const todos = grid.querySelector('[data-widget-id="HOME.actions"]') as HTMLElement;
    const goals = grid.querySelector('.home-goals-grid') as HTMLElement;
    const activity = grid.querySelector('app-home-recent-activity') as HTMLElement;
    const accountPath = '/v1/workspace/account/account-a';
    const destinations = [
      ['Meters', '/data/portfolio/meters'], ['Predictors', '/data/portfolio/predictors'], ['Energy Uses', '/data/portfolio/energy-uses'],
      ['Analysis', '/analysis/dashboard'], ['Reports', '/reports/dashboard'], ['Visualizations', '/visualization/dashboard'],
      ['Upload Data', '/imports/upload'], ['Settings', '/settings/profile']
    ];
    const links = quickLinkAnchors();
    expect(links.map(link => [link.textContent?.trim(), link.getAttribute('href')])).toEqual(
      destinations.map(([label, destination]) => [label, accountPath + destination])
    );
    const header = fixture.nativeElement.querySelector('.home-header') as HTMLElement;
    const contextNav = () => (fixture.nativeElement as HTMLElement).querySelector('nav[aria-label="Home context"]');
    const heading = () => (fixture.nativeElement as HTMLElement).querySelector('#home-title')?.textContent?.trim();
    const titleIcon = () => (fixture.debugElement.query(By.css('#home-title app-ui-icon')).componentInstance as IconComponent).name;
    expect(contextNav()).toBeNull();
    expect(heading()).toBe(account.name);
    expect(titleIcon()).toBe('account');
    const navBounds = quickLinks()!.getBoundingClientRect();
    expect(navBounds.top).toBeGreaterThan(header.getBoundingClientRect().bottom);
    expect(navBounds.bottom).toBeLessThan(grid.getBoundingClientRect().top);
    expect(links.every(link => link.getBoundingClientRect().top === links[0].getBoundingClientRect().top)).toBe(true);
    expect(goals.querySelectorAll('.goal-progress')).toHaveLength(1);
    expect(goals.querySelector('h2')?.textContent).toBe('Energy Reduction');
    expect(goals.querySelector('h2 app-ui-icon')).not.toBeNull();
    expect(todos.querySelector('h2')?.textContent).toBe('To-dos');
    expect(activity.querySelector('h2')?.textContent).toBe('Recent Activity');
    expect(activity.querySelector('a')?.getAttribute('href')).toContain('/facility/facility-a/settings/profile');
    const totals = grid.querySelector('.facility-totals')!;
    const map = grid.querySelector('app-home-facility-map')!;
    const treemap = grid.querySelector('app-home-utility-treemap')!;
    expect(totals.getBoundingClientRect().top).toBeCloseTo(map.getBoundingClientRect().top);
    expect(totals.getBoundingClientRect().right).toBeLessThan(map.getBoundingClientRect().left);
    expect(map.getBoundingClientRect().bottom).toBeLessThan(treemap.getBoundingClientRect().top);
    expect(todos.offsetWidth).toBeLessThan(grid.clientWidth / 2);
    expect(totals.getBoundingClientRect().bottom).toBeLessThan(goals.getBoundingClientRect().top);
    expect(goals.getBoundingClientRect().bottom).toBeLessThan(todos.getBoundingClientRect().top);
    expect(todos.getBoundingClientRect().bottom).toBeLessThan(activity.getBoundingClientRect().top);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(status.state()).toBe('ready');
    }, { timeout: 5000 });
    expect(todos.querySelector('a[href$="/data/portfolio/meters?facility=facility-a"]')?.textContent).toContain('Add utility meters');
    expect(todos.querySelector('footer')?.getBoundingClientRect().bottom).toBeCloseTo(todos.getBoundingClientRect().bottom - 1);
    const goalHeight = goals.getBoundingClientRect().height;
    todos.style.minHeight = '360px';
    expect(goals.getBoundingClientRect().height).toBeCloseTo(goalHeight);
    expect(goals.getBoundingClientRect().bottom).toBeLessThan(todos.getBoundingClientRect().bottom);
    todos.style.removeProperty('min-height');
    showTodos.set(false); fixture.detectChanges();
    const empty = todos.querySelector('.todo-state--empty')!;
    const body = todos.querySelector('.home-widget-body')!.getBoundingClientRect();
    const badge = empty.firstElementChild!.getBoundingClientRect();
    const icon = empty.querySelector('app-ui-icon')!.getBoundingClientRect();
    const message = empty.lastElementChild!;
    expect(message.textContent).toBe('No to-dos');
    expect(icon.width).toBe(32);
    expect(icon.left + icon.width / 2).toBeCloseTo(body.left + body.width / 2, 0);
    expect((badge.top + message.getBoundingClientRect().bottom) / 2).toBeCloseTo(body.top + body.height / 2, 0);
    expect(goals.getBoundingClientRect().height).toBeCloseTo(goalHeight);
    expect(todos.querySelector('footer')).toBeNull();
    await page.viewport(390, 850);
    expect(todos.offsetWidth).toBe(grid.clientWidth);
    expect(goals.getBoundingClientRect().bottom).toBeLessThan(todos.getBoundingClientRect().top);
    expect(todos.getBoundingClientRect().bottom).toBeLessThan(activity.getBoundingClientRect().top);
    expect(links.at(-1)!.getBoundingClientRect().top).toBeGreaterThan(links[0].getBoundingClientRect().top);
    expect(quickLinks()!.scrollWidth).toBe(quickLinks()!.clientWidth);
    showTodos.set(true); fixture.detectChanges();
    await page.viewport(1200, 900);
    expect(goals.textContent).toContain('25%');
    expect(goals.textContent).toContain('Choose a reporting analysis');
    expect(TestBed.inject(HomeContext).owner()).toEqual(accountOwner); // A one-facility portfolio retains account ownership.
    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home');
    expect(contextNav()?.textContent?.trim()).toBe(account.name);
    expect(heading()).toBe(facility.name);
    expect(titleIcon()).toBe('facility');
    expect(quickLinkAnchors().map(link => link.getAttribute('href'))).toEqual([
      ...destinations.slice(0, 6).map(([, path]) => `${accountPath}${path}?facility=facility-a`),
      `${accountPath}/imports/upload?facilityGuid=facility-a`,
      '/v1/workspace/facility/facility-a/settings/profile'
    ]);
    const snapshot = store.snapshot()!;
    const other = { ...facility, guid: 'other', id: 2 };
    const water = { ...getNewIdbUtilityMeter(other.guid, account.guid, false, 'MMBtu'), source: 'Water Intake' as const };
    store.publishCommitted({ ...snapshot, facilities: [facility, other], meters: [water] }, {}); await settle();
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.actions']);
    store.publishCommitted({ ...snapshot, meters: [{ ...water, facilityId: facility.guid }] }, {}); await settle();
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.actions']);
    const waterOwner = { ...facility, sustainabilityQuestions: { ...facility.sustainabilityQuestions,
      waterReductionGoal: true, waterReductionPercent: 20 } };
    store.publishCommitted({ ...store.snapshot()!, facilities: [waterOwner] }, {}); await settle();
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.water-goal', 'HOME.actions']);
    expect(fixture.nativeElement.querySelector('.home-widget-grid')).toBeNull();
    expect([...fixture.nativeElement.querySelectorAll('.home-goals-grid h2')].map((heading: HTMLElement) => heading.textContent)).toEqual([
      'Energy Reduction', 'Water Reduction'
    ]);
    const [energy, waterGoal] = [...fixture.nativeElement.querySelectorAll('.goal-progress')].map((card: HTMLElement) => card.getBoundingClientRect());
    const newGoals = fixture.nativeElement.querySelector('.home-goals-grid') as HTMLElement;
    expect(energy.left).toBeCloseTo(waterGoal.left);
    expect(energy.width).toBeCloseTo(newGoals.getBoundingClientRect().width);
    expect(waterGoal.width).toBeCloseTo(energy.width);
    expect(energy.bottom).toBeLessThan(waterGoal.top);
    expect(waterGoal.bottom).toBeCloseTo(newGoals.getBoundingClientRect().bottom);
    store.publishCommitted({ ...store.snapshot()!, facilities: [{ ...waterOwner,
      sustainabilityQuestions: { ...waterOwner.sustainabilityQuestions, waterReductionGoal: false, waterGoalOffConfirmed: true } }] }, {});
    await settle();
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.actions']);
    await page.getByRole('navigation', { name: 'Home context' }).getByRole('button', { name: account.name }).click();
    await vi.waitFor(() => expect(router.url).toBe(`${accountPath}/home`));
    await settle();
    expect(contextNav()).toBeNull();
    expect(heading()).toBe(account.name);
    expect(titleIcon()).toBe('account');
    store.publishCommitted({ ...snapshot, account: { ...snapshot.account, isSingleFacilityCompany: true } }, {});
    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home');
    expect(TestBed.inject(HomeContext).owner()).toEqual(facilityOwner);
    expect(contextNav()).toBeNull();
    expect(heading()).toBe(facility.name);
    expect(titleIcon()).toBe('facility');
    expect(fixture.nativeElement.querySelector('app-home-facility-map')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-home-utility-treemap')).not.toBeNull();
    expect(quickLinkAnchors()[0].getAttribute('href')).toBe(`${accountPath}/data/portfolio/meters`);
    store.publishCommitted({ ...snapshot, homeOwners: [getNewIdbHomeOwner(account.guid, facilityOwner, homeOwnerState())] }, {}); await settle();
    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    expect(ids()).toEqual(['HOME.energy-goal', 'HOME.actions']);
    expect(quickLinks()).not.toBeNull();
    expect(await database()).toEqual(before);
  });

  it('returns from Upload to filtered Home using navigation state', async () => {
    await start({ accounts: [account], facilities: [facility] });
    const origin = '/v1/workspace/facility/facility-a/home?review=upload';
    await router.navigateByUrl(origin); await settle();

    await page.getByRole('link', { name: 'Upload Data', exact: true }).click(); await settle();
    expect(router.url).toBe('/v1/workspace/account/account-a/imports/upload?facilityGuid=facility-a');
    expect(TestBed.inject(Location).getState()).toMatchObject({ uploadCancelUrl: origin });

    await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await settle();
    expect(router.url).toBe(origin);
  });

  it('opens scaffold links and handles unavailable deep links and sole-site routes without writes', async () => {
    const emptyDischarge = { ...getNewIdbUtilityMeter(facility.guid, account.guid, false, 'MMBtu'),
      guid: 'water-a', source: 'Water Discharge' as const };
    const other = { ...facility, guid: 'facility-b', name: 'Facility B', id: 2 };
    await start({ accounts: [account], facilities: [facility, other], utilityMeter: [emptyDischarge] });
    const before = await database();
    const accountPath = '/v1/workspace/account/account-a/home', otherPath = '/v1/workspace/facility/facility-b/home';
    await router.navigateByUrl(accountPath); await settle();
    await page.getByRole('link', { name: 'Water Consumption', exact: true }).click(); await settle();
    expect(router.url).toBe(`${accountPath}/water-consumption`);
    await expect.element(page.getByRole('heading', { name: 'Coming soon' })).toBeVisible();
    expect(document.activeElement?.textContent?.trim()).toBe('Water Consumption');
    await expect.element(page.getByRole('link', { name: 'Water Consumption', exact: true })).toHaveAttribute('aria-current', 'page');
    await router.navigateByUrl(`${otherPath}/water-consumption`); await settle();
    await expect.element(page.getByRole('heading', { name: 'This screen is unavailable' })).toBeVisible();
    expect(page.getByRole('link', { name: 'Water Consumption', exact: true }).elements()).toHaveLength(0);
    await expect.element(page.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', otherPath);
    await router.navigateByUrl(`${accountPath}/emissions-overview`); await settle();
    await expect.element(page.getByText('Emissions are disabled in account settings.')).toBeVisible();
    const snapshot = store.snapshot()!;
    store.publishCommitted({ ...snapshot, account: { ...snapshot.account, isSingleFacilityCompany: true, displayEmissions: true },
      facilities: [facility] }, {}); await settle();
    await router.navigateByUrl(`${accountPath}/energy-footprint`); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home/energy-footprint');
    await expect.element(page.getByRole('heading', { name: 'Energy Footprint' })).toBeVisible();
    await page.getByRole('link', { name: 'Emissions Overview', exact: true }).click(); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home/emissions-overview');
    await router.navigateByUrl(`${accountPath}/energy-consumption`); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home/energy-consumption');
    await expect.element(page.getByRole('heading', { name: 'Energy Consumption' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: 'Open Meters' })).toBeVisible();
    await router.navigateByUrl('/v1/workspace/facility/facility-a/home/built-in/home/1'); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-a/home');
    expect(await database()).toEqual(before);
  });

  it('shows measured energy and whole-number charts when drilling from the account into a facility', async () => {
    const data = accountAnalysisFixture();
    const selected = { ...data.snapshot.account, energyUnit: 'kWh', energyIsSource: false, selectedEnergyAnalysisId: data.analysis.guid };
    const facilities = data.snapshot.facilities.map((item, index) => ({ ...item, energyUnit: 'kWh', energyIsSource: false,
      selectedEnergyAnalysisId: data.snapshot.facilityAnalyses[index]?.guid }));
    const meter = data.snapshot.meters[0];
    const april = { ...getNewIdbUtilityMeterData(meter, []), guid: 'april-late-portfolio', day: 1, year: 2022, month: 4, totalEnergyUse: 90.625, totalCost: 4.625 };
    const meterData = data.snapshot.meterData.map(reading => reading.meterId === meter.guid && reading.year === 2021 && reading.month === 1
      ? { ...reading, totalEnergyUse: 81.625 } : reading);
    await page.viewport(1250, 900);
    await start({ accounts: [selected], facilities: [...facilities], utilityMeter: [...data.snapshot.meters],
      utilityMeterData: [...meterData, april], utilityMeterGroups: [...data.snapshot.meterGroups],
      analysisItems: data.snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: [...data.snapshot.accountAnalyses] });
    const acquireAnalysis = vi.spyOn(TestBed.inject(AnalysisDataSession), 'acquire');
    const before = await database();
    const accountPath = '/v1/workspace/account/account-a/home/energy-consumption';
    await router.navigateByUrl(accountPath); await settle();
    const headline = page.getByRole('region', { name: 'Fiscal year to date' });
    const month = page.getByRole('region', { name: 'April 2022 use' });
    await expect.element(headline.getByText('Comparison through March 2022.', { exact: false })).toBeVisible();
    await expect.element(headline.getByText('-0.2%', { exact: true })).toBeVisible();
    await expect.element(headline.getByText('722 kWh', { exact: true })).toBeVisible();
    expect(month.element().querySelector('.energy-metric')?.textContent?.trim()).toMatch(/^91\s*kWh/);
    await expect.element(month.getByText('Incomplete data', { exact: true })).toBeVisible();
    await expect.element(month.getByText('1 of 2 facilities reported', { exact: false })).toBeVisible();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-energy-chart table')).toBeNull();
    const reporting = page.getByRole('region', { name: 'Goal & Analysis' });
    await expect.element(reporting).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading', { name: 'Measured energy', exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByText('kWh · Site energy', { exact: true })).not.toBeInTheDocument();
    const selectedPeriod = page.getByRole('region', { name: 'Selected period use' });
    await expect.element(selectedPeriod.getByText('Energy cost', { exact: true })).toBeVisible();
    expect(selectedPeriod.element().querySelector('strong')?.textContent?.trim()).toMatch(/^\$5(?:\s*Incomplete data)?$/);
    const monthlyChart = page.getByRole('region', { name: 'Monthly use by source' });
    await monthlyChart.getByText('View chart data').click();
    const monthlyValues = monthlyChart.getByRole('table', { name: 'Monthly energy use (kWh)' });
    await expect.element(monthlyValues.getByRole('row', { name: /Apr 22/ }).getByRole('cell', { name: '91', exact: true })).toBeVisible();
    await expect.element(monthlyValues).not.toHaveTextContent(/Incomplete data|meter-months/i);
    const monthlyPlot = monthlyChart.element().querySelector<HTMLElement>('.energy-chart')!;
    const aprilBar = await vi.waitFor(() => {
      const chart = echarts.getInstanceByDom(monthlyPlot);
      const option = chart?.getOption() as {
        xAxis: { data: string[] }[]; series: { data: { value: number | null }[] }[];
      } | undefined;
      expect(option?.xAxis[0].data.at(-1)).toBe('Apr 22');
      const dataIndex = option!.xAxis[0].data.length - 1;
      const seriesIndex = option!.series.findIndex(series => series.data[dataIndex].value === 90.625);
      expect(seriesIndex).toBeGreaterThanOrEqual(0);
      return { chart: chart!, seriesIndex, dataIndex };
    });
    aprilBar.chart.dispatchAction({ type: 'showTip', seriesIndex: aprilBar.seriesIndex, dataIndex: aprilBar.dataIndex });
    await vi.waitFor(() => expect(monthlyPlot.textContent).toMatch(/Apr 22.*Electricity\s*91$/s));
    const sourceChart = page.getByRole('region', { name: 'Total use by source' });
    await sourceChart.getByText('View chart data').click();
    const sourceValues = sourceChart.getByRole('table', { name: 'Total use by source (kWh)' });
    await expect.element(sourceValues).toBeVisible();
    await expect.element(sourceValues).not.toHaveTextContent(/Data coverage|meter-months/i);
    const facilityBreakdown = page.getByRole('region', { name: 'Facility breakdown table' });
    const sourceComparisons = page.getByRole('region', { name: 'Source comparisons table' });
    await expect.element(facilityBreakdown.getByRole('columnheader', { name: 'Cost', exact: true })).toBeVisible();
    await expect.element(sourceComparisons.getByRole('columnheader', { name: 'Cost', exact: true })).toBeVisible();
    await expect.element(sourceComparisons.getByRole('cell', { name: '$5', exact: true })).toBeVisible();
    await expect.element(facilityBreakdown).not.toHaveTextContent(/Data coverage|Incomplete data/i);
    await expect.element(sourceComparisons).not.toHaveTextContent(/Data coverage|Incomplete data/i);
    const heatmap = page.getByRole('region', { name: 'Annual use by facility' });
    heatmap.element().scrollIntoView();
    await vi.waitFor(() => {
      const element = heatmap.element().querySelector<HTMLElement>('.energy-chart')!;
      const chart = echarts.getInstanceByDom(element)?.getOption() as {
        xAxis: { data: string[] }[]; yAxis: { data: string[] }[];
        series: { type: string; data: { value: number[]; cell: { marker: string; text: string } }[] }[];
        visualMap: { formatter: (value: number) => string }[];
      } | undefined;
      expect(chart?.xAxis[0].data).toEqual(['FY 2020', 'FY 2021', 'FY 2022']);
      expect(chart?.yAxis[0].data).toEqual(facilities.slice(0, 2).map(item => item.name));
      const partialYear = chart?.series.find(series => series.type === 'heatmap')?.data.find(item => item.value[0] === 2 && item.value[1] === 0);
      expect(partialYear?.value).toEqual([2, 0, 330.625]);
      expect(partialYear?.cell.marker).toBe('');
      expect(partialYear?.cell.text).toContain('331 kWh');
      expect(partialYear?.cell.text).not.toMatch(/Incomplete data|meter-months/i);
      expect(chart?.visualMap[0].formatter(330.625)).toBe('331 kWh');
    });
    await heatmap.getByText('View chart data').click();
    const annualRow = heatmap.getByRole('row', { name: /FY 2022/ });
    await expect.element(annualRow.getByRole('cell', { name: '331', exact: true })).toBeVisible();
    await expect.element(annualRow).not.toHaveTextContent(/Incomplete data|meter-months/i);

    const opener = page.getByRole('button', { name: 'Home Settings', exact: true });
    await opener.click(); await settle();
    const settings = page.getByRole('dialog', { name: 'Home Settings' });
    expect(settings.getByText('Volume / water units').elements()).toHaveLength(0);
    const boundary = settings.getByRole('group', { name: 'Energy boundary' });
    await expect.element(boundary.getByRole('radio', { name: 'Site energy' })).toBeChecked();
    await expect.element(boundary.getByRole('radio', { name: 'Source energy' })).toBeVisible();
    await settings.getByRole('combobox', { name: 'Energy unit for measured use' }).selectOptions('MWh');
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await expect.element(opener).toHaveFocus();
    await expect.element(selectedPeriod.getByText('MWh', { exact: true })).toBeVisible();
    const second = facilityBreakdown.getByRole('link', { name: 'Second facility' });
    await second.click(); await settle();
    expect(router.url).toBe('/v1/workspace/facility/facility-b/home/energy-consumption');
    await expect.element(page.getByRole('region', { name: 'April 2022 use' }).getByText('No usable energy data for this month.')).toBeVisible();
    await expect.element(selectedPeriod.getByText('MWh', { exact: true })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Meter breakdown' })).toBeVisible();
    await expect.element(page.getByRole('region', { name: 'Meter breakdown table' })).not.toHaveTextContent(/Data coverage|Incomplete data/i);
    await expect.element(reporting).not.toBeInTheDocument();
    await opener.click(); await settle();
    await settings.getByRole('button', { name: 'Use Defaults' }).click();
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await expect.element(page.getByRole('region', { name: 'March 2022 use' })).toBeVisible();
    await expect.element(selectedPeriod.getByText('kWh', { exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Home context' }).getByRole('button', { name: selected.name }).click(); await settle();
    expect(router.url).toBe(accountPath);
    await expect.element(second).toHaveFocus();
    await expect.element(selectedPeriod.getByText('MWh', { exact: true })).toBeVisible();

    await page.viewport(510, 820);
    const cards = root.querySelectorAll('.energy-summary > section');
    expect(cards[1].getBoundingClientRect().top).toBeGreaterThan(cards[0].getBoundingClientRect().bottom);
    await emulateMedia('print'); await settle();
    await expect.element(page.getByRole('table', { name: 'Monthly energy use (MWh)' })).toBeVisible();
    expect(acquireAnalysis).not.toHaveBeenCalled();
    expect(await database()).toEqual(before);
  });

  it('shows scoped utility totals, selected metric maps, and a facility and meter-group treemap', async () => {
    const selected = { ...account, energyUnit: 'MMBtu', volumeLiquidUnit: 'gal', energyIsSource: false,
      portfolioFacilityOrder: ['facility-9', 'facility-b', 'facility-a'] };
    const first = { ...facility, zip: '37830' };
    const other = { ...facility, id: 2, guid: 'facility-b', name: 'Facility B', zip: '10001', energyUnit: 'kWh', energyIsSource: false };
    // facility-9 and facility-a collided in the previous GUID-hashed color palette.
    const waterFacility = { ...facility, id: 3, guid: 'facility-9', name: 'Facility C', zip: '97201' };
    const group = getNewIdbUtilityMeterGroup('Energy', 'Production', first.guid, account.guid);
    const energy = { ...getNewIdbUtilityMeter(facility.guid, account.guid, true, 'MMBtu'), guid: 'energy-a', groupId: group.guid, meterReadingDataApplication: 'fullMonth' as const };
    const otherEnergy = { ...getNewIdbUtilityMeter(other.guid, account.guid, true, 'kWh'), guid: 'energy-b', meterReadingDataApplication: 'fullMonth' as const };
    const water = { ...energy, guid: 'intake-a', groupId: undefined, source: 'Water Intake' as const, startingUnit: 'gal' };
    const otherWater = { ...water, guid: 'intake-c', facilityId: waterFacility.guid };
    const discharge = { ...water, guid: 'discharge-a', source: 'Water Discharge' as const };
    const date = (offset: number) => new Date(2025, 11 + offset, 15);
    const bill = (meter: typeof energy, offset: number, usage: { totalEnergyUse?: number; totalVolume?: number; totalCost?: number }) => {
      const month = date(offset);
      return { ...getNewIdbUtilityMeterData(meter, []), ...usage, guid: `${meter.guid}:${offset}`, day: 15, month: month.getMonth() + 1, year: month.getFullYear() };
    };
    await start({ accounts: [selected], facilities: [waterFacility, other, first], utilityMeterGroups: [{ ...group }], utilityMeter: [energy, otherEnergy, water, otherWater, discharge],
      utilityMeterData: [bill(energy, -12, { totalEnergyUse: 900, totalCost: 900 }), bill(energy, -11, { totalEnergyUse: 20, totalCost: 25 }),
        bill(energy, 0, { totalEnergyUse: 9.7, totalCost: -5.4 }), bill(otherEnergy, -1, { totalEnergyUse: 0, totalCost: 125 }),
        bill(water, 0, { totalVolume: 749.8, totalCost: 0 }), bill(otherWater, 0, { totalVolume: 1500 }), bill(discharge, 1, { totalVolume: 450 })] });
    const before = await database();
    const root = fixture.nativeElement as HTMLElement;
    const panel = () => root.querySelector('app-home-facility-totals')!;
    const totalsCard = () => panel().querySelector('.facility-totals')!;
    const mapCard = () => panel().querySelector('app-home-facility-map')!;
    const headerPeriods = () => ['#home-facility-totals-period', '#home-facility-map-period', '#home-utility-treemap-period']
      .map(selector => panel().querySelector(`header ${selector}`)?.textContent);
    const marker = (name: string) => mapCard().querySelector<HTMLAnchorElement>(`[aria-label^="${name} ·"]`)!;
    const markerWidth = (name: string) => marker(name).getBoundingClientRect().width;
    const values = () => [...panel().querySelectorAll('.facility-total-card__reading strong')].map(cell => cell.textContent?.trim());
    const treemapCanvas = () => panel().querySelector<HTMLElement>('.utility-treemap__chart')!;
    const treemapSeries = () => echarts.getInstanceByDom(treemapCanvas())?.getOption()['series'] as TreemapSeriesOption[] | undefined;
    const facilityTile = (guid: string) => treemapSeries()?.[0].data?.find(tile => tile.id === guid);
    const cards = page.getByRole('group', { name: 'Utility totals by metric' });
    const treemap = page.getByRole('region', { name: /breakdown/ });
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(values()).toEqual(['30', '2,250', '$145']);
      expect(mapCard().querySelectorAll('.facility-map__marker')).toHaveLength(3);
      expect(mapCard().querySelector('.facility-map__marker--selected')).toBeNull();
    }, { timeout: 15000 });
    const highlights = root.querySelector('.home-landing-grid')!.getBoundingClientRect();
    expect(totalsCard().getBoundingClientRect().width).toBeLessThan(highlights.width);
    expect(mapCard().getBoundingClientRect().left).toBeGreaterThan(totalsCard().getBoundingClientRect().right);
    expect(mapCard().getBoundingClientRect().top).toBeCloseTo(totalsCard().getBoundingClientRect().top);
    expect(panel().getBoundingClientRect().left).toBeCloseTo(highlights.left);
    expect(panel().getBoundingClientRect().top).toBeCloseTo(highlights.top);
    expect(panel().querySelector('table')).toBeNull();
    expect(panel().querySelector('.facility-total-card__status')?.textContent).toBe('Partial');
    expect(headerPeriods()).toEqual(Array(3).fill('Jan 2025 – Dec 2025'));

    await expect.element(cards.getByRole('button', { name: /Energy consumption/ })).toHaveAttribute('aria-pressed', 'true');
    expect(markerWidth(first.name)).toBeGreaterThan(markerWidth(other.name));
    const factoryIcon = marker(first.name).querySelector('app-ui-icon')!;
    expect(getComputedStyle(factoryIcon).color).not.toBe(getComputedStyle(marker(first.name)).backgroundColor);
    expect(marker(other.name).getAttribute('aria-label')).toContain('0 MMBtu');
    expect(marker(waterFacility.name).getAttribute('aria-label')).toContain('No total available');

    const mapRegion = page.getByRole('region', { name: 'Facility map' });
    const mapCanvas = mapCard().querySelector<HTMLElement>('.facility-map__canvas')!;
    const chart = echarts.getInstanceByDom(mapCanvas.querySelector<HTMLElement>('.facility-map__chart')!)!;
    expect(chart.getOption()['tooltip']).toEqual([expect.objectContaining({ show: false })]);
    expect(chart.getOption()['geo']).toEqual([expect.objectContaining({
      label: expect.objectContaining({ show: false }), regions: expect.arrayContaining([
        expect.objectContaining({ name: 'Lake Michigan' }), expect.objectContaining({ name: 'Lake Erie' })
      ])
    })]);
    expect(chart.getOption()['series']).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'state-borders' }), expect.objectContaining({ id: 'country-borders' })
    ]));
    const markerX = () => parseFloat(marker(first.name).style.left) / chart.getWidth();
    const initialX = markerX();
    expect(mapCanvas.querySelector('canvas')).not.toBeNull();
    await mapRegion.getByRole('button', { name: 'Zoom out', exact: true }).click(); await settle();
    const [zoomedGeo] = chart.getOption()['geo'] as { zoom: number }[];
    expect(zoomedGeo.zoom).toBeLessThan(1);
    expect(markerX()).not.toBeCloseTo(initialX);
    await mapRegion.getByRole('button', { name: 'Fit facilities' }).click(); await settle();
    expect(markerX()).toBeCloseTo(initialX);

    await mapRegion.getByRole('button', { name: 'Zoom in', exact: true }).click(); await settle();
    expect(chart.getOption()['geo']).toEqual([expect.objectContaining({ zoom: 1.4 })]);
    expect(markerX()).not.toBeCloseTo(initialX);
    const zoomedX = markerX();
    mapCanvas.focus(); await userEvent.keyboard('{ArrowLeft}'); await settle();
    expect(markerX()).toBeGreaterThan(zoomedX);
    await mapRegion.getByRole('button', { name: 'Fit facilities' }).click(); await settle();
    expect(markerX()).toBeCloseTo(initialX);

    const tooltip = () => mapCard().querySelector('.facility-map__tooltip');
    marker(first.name).focus(); await settle();
    expect(tooltip()?.textContent).toContain('30 MMBtu');
    expect(tooltip()?.textContent).toContain('Partial coverage');
    await userEvent.keyboard('{Escape}'); await settle();
    expect(tooltip()).toBeNull();

    const accountUrl = router.url;
    await treemap.getByText('Explore facilities', { exact: true }).click(); await settle();
    expect(treemap.getByText('Production', { exact: true }).elements()).toHaveLength(0);
    const explore = treemap.getByRole('button', { name: 'Explore Facility A' });
    (explore.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); await settle();
    expect(router.url).toBe(accountUrl);
    await expect.element(treemap.getByRole('heading', { name: 'Energy consumption breakdown' })).toHaveFocus();
    await expect.element(treemap.getByText('Production', { exact: true })).toBeVisible();
    expect(headerPeriods()).toEqual(Array(3).fill('Jan 2025 – Dec 2025'));
    expect(treemap.getByText(other.name, { exact: true }).elements()).toHaveLength(0);
    await treemap.getByRole('button', { name: 'All facilities' }).click(); await settle();
    await vi.waitFor(() => {
      expect(treemapSeries()).toEqual([expect.objectContaining({ data: [expect.objectContaining({
        name: first.name, value: expect.closeTo(29.7, 3)
      })] })]);
      expect(facilityTile(first.guid)?.children).toBeUndefined();
    });
    const firstColor = facilityTile(first.guid)!.itemStyle!.color;
    expect(firstColor).toBeTruthy();
    const chartTile = treemapCanvas();
    await page.elementLocator(chartTile).click({ position: { x: chartTile.clientWidth / 2, y: chartTile.clientHeight / 2 } }); await settle();
    await expect.element(treemap.getByRole('button', { name: 'All facilities' })).toBeVisible();
    expect(router.url).toBe(accountUrl);
    await vi.waitFor(() => {
      expect(treemapSeries()).toEqual([expect.objectContaining({ data: [expect.objectContaining({
        name: 'Production', value: expect.closeTo(29.7, 3), itemStyle: expect.objectContaining({ color: firstColor })
      })] })]);
    });
    await treemap.getByRole('button', { name: 'All facilities' }).click(); await settle();
    expect(treemap.getByText('Production', { exact: true }).elements()).toHaveLength(0);
    for (const [label, largest] of [
      ['Water consumption', waterFacility.name],
      ['Cost', other.name]
    ] as const) {
      const card = cards.getByRole('button', { name: new RegExp(label) });
      await card.click(); await settle();
      await expect.element(card).toHaveAttribute('aria-pressed', 'true');
      expect(mapCard().querySelector('header')?.textContent).toContain(label);
      await expect.element(treemap.getByRole('heading', { name: `${label} breakdown` })).toBeVisible();
      expect(markerWidth(largest)).toBeGreaterThan(markerWidth(first.name));
      if (label === 'Water consumption') {
        await vi.waitFor(() => {
          expect(facilityTile(first.guid)?.itemStyle?.color).toBe(firstColor);
          const waterTile = facilityTile(waterFacility.guid);
          expect(waterTile?.itemStyle?.color).toBeTruthy();
          expect(waterTile?.itemStyle?.color).not.toBe(firstColor);
          expect(waterTile?.children).toBeUndefined();
          expect(facilityTile(first.guid)).toMatchObject({
            label: { formatter: `${first.name}\n33.3%` },
            description: `${first.name}\n750 gal\n33% of displayed total`
          });
        });
      } else {
        await vi.waitFor(() => {
          expect(facilityTile(first.guid)).toMatchObject({
            description: `${first.name}\n$20\n14% of displayed total`
          });
        });
      }
    }

    await page.getByRole('button', { name: 'Home Settings', exact: true }).click(); await settle();
    const settings = page.getByRole('dialog', { name: 'Home Settings' });
    await settings.getByRole('radio', { name: 'Selected months' }).click();
    await settings.getByLabelText('Start month').fill('2025-12');
    await settings.getByLabelText('End month').fill('2025-12');
    await settings.getByLabelText('Energy units').selectOptions('kWh');
    await settings.getByLabelText('Volume / water units').selectOptions('kgal');
    await settings.getByRole('radio', { name: 'Source', exact: true }).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(values()).toEqual(['8,528', '2', '-$5']);
      expect(headerPeriods()).toEqual(Array(3).fill('Dec 2025 – Dec 2025'));
      expect(marker(first.name).getAttribute('aria-label')).toContain('-$5');
    });
    await settings.getByLabelText('End month').fill('2025-11');
    await expect.element(settings.getByRole('alert')).toHaveTextContent('last valid');
    expect(values()).toEqual(['8,528', '2', '-$5']);
    expect(headerPeriods()).toEqual(Array(3).fill('Dec 2025 – Dec 2025'));
    await settings.getByLabelText('End month').fill('2025-12');
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await cards.getByRole('button', { name: /Energy consumption/ }).click(); await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(marker(first.name).getAttribute('aria-label')).toContain('8,528 kWh');
      expect(treemapSeries()).toEqual([expect.objectContaining({ data: [expect.objectContaining({
        name: first.name, value: expect.closeTo(8528.37, 1)
      })] })]);
    });
    await cards.getByRole('button', { name: /Water consumption/ }).click(); await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(marker(waterFacility.name).getAttribute('aria-label')).toContain('2 kgal');
      expect(treemapSeries()).toEqual([expect.objectContaining({ data: expect.arrayContaining([expect.objectContaining({
        name: waterFacility.name, value: 1.5
      })]) })]);
    });

    await page.getByRole('button', { name: 'Home Settings', exact: true }).click(); await settle();
    await settings.getByRole('radio', { name: 'All history' }).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(values()[2]).toBe('$1,045');
      expect(headerPeriods()).toEqual(Array(3).fill('Dec 2024 – Dec 2025'));
    });
    expect(settings.getByRole('radio', { name: 'Last 12 completed calendar months' }).elements()).toHaveLength(0);
    await settings.getByRole('button', { name: 'Use Defaults' }).click();
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(values()).toEqual(['30', '2,250', '$145']);
    });

    await page.viewport(390, 850);
    expect(panel().getBoundingClientRect().width).toBeLessThan(390);
    expect(mapCard().getBoundingClientRect().top).toBeGreaterThan(totalsCard().getBoundingClientRect().bottom);

    await cards.getByRole('button', { name: /Cost/ }).click(); await settle();
    await page.getByRole('link', { name: /^Facility B · \$125/ }).click(); await settle();
    const energyCard = cards.getByRole('button', { name: /Energy consumption/ });
    const costCard = cards.getByRole('button', { name: /Cost/ });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(panel().querySelector('table')).toBeNull();
      expect(panel().querySelectorAll('.facility-total-card')).toHaveLength(2);
      const readings = [...panel().querySelectorAll('.facility-total-card__reading strong')].map(element => element.textContent?.trim());
      expect(readings).toEqual(['0', '$125']);
      expect(headerPeriods()).toEqual(Array(3).fill('Dec 2024 – Nov 2025'));
      expect(panel().querySelector('.facility-total-card__unit')?.textContent).toBe('kWh');
      expect(mapCard().querySelectorAll('.facility-map__marker')).toHaveLength(3);
      expect(mapCard().querySelector('.facility-map__marker--selected')).toBe(marker(other.name));
      expect(marker(other.name).getAttribute('aria-current')).toBe('page');
      expect(getComputedStyle(marker(other.name)).backgroundColor).toBe('rgb(255, 96, 0)');
      expect(marker(first.name).getAttribute('aria-current')).toBeNull();
    });
    await energyCard.click(); await settle();
    await expect.element(energyCard).toHaveAttribute('aria-pressed', 'true');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(marker(first.name).getAttribute('aria-label')).toContain('269,626 kWh');
    });
    await userEvent.tab();
    await expect.element(costCard).toHaveFocus();
    await userEvent.keyboard('{Enter}'); await settle();
    await expect.element(costCard).toHaveAttribute('aria-pressed', 'true');
    await expect.element(treemap.getByText(other.name, { exact: true }).first()).toBeVisible();
    expect(treemap.getByRole('button', { name: 'All facilities' }).elements()).toHaveLength(0);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(marker(first.name).getAttribute('aria-label')).toContain('$925');
    });
    await page.getByRole('button', { name: 'Home Settings', exact: true }).click(); await settle();
    await settings.getByRole('radio', { name: 'All history', exact: true }).click();
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(headerPeriods()).toEqual(['Nov 2025', 'Dec 2024 – Dec 2025', 'Nov 2025']);
    });
    const snapshot = store.snapshot()!;
    store.publishCommitted({ ...snapshot, facilities: snapshot.facilities.map(item => item.guid === first.guid ? { ...item, zip: other.zip } : item) }, {});
    await settle();
    await page.getByText('Facilities sharing a map location', { exact: true }).click();
    const sharedLocation = mapRegion.getByRole('list');
    await expect.element(sharedLocation.getByRole('link', { name: first.name, exact: true })).toHaveAttribute('href', `/v1/workspace/facility/${first.guid}/home`);
    await expect.element(sharedLocation.getByRole('link', { name: other.name, exact: true })).toHaveAttribute('aria-current', 'page');
    await emulateMedia('print');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(mapCard()).toBeNull();
      expect(panel().querySelectorAll('.facility-total-card')).toHaveLength(2);
    });
    expect(await database()).toEqual(before);
  });

  it('uses allocated bill months for the overview and excludes the open fiscal year from the account heatmap', async () => {
    vi.setSystemTime(new Date(2026, 3, 25, 12));
    const selected = { ...account, fiscalYear: 'calendarYear' as const, energyUnit: 'kWh' };
    const meter = { ...getNewIdbUtilityMeter(facility.guid, account.guid, true, 'kWh'), meterReadingDataApplication: 'backward' as const };
    const meterData = [0, 1, 4, 7, 10, 13, 16].map((offset, index) => {
      const date = new Date(2024, 11 + offset, 15);
      return { ...getNewIdbUtilityMeterData(meter, []), guid: `bill-${index}`, day: 15, month: date.getMonth() + 1,
        year: date.getFullYear(), totalEnergyUse: 30, totalCost: 60 };
    });
    await start({ accounts: [selected], facilities: [facility], utilityMeter: [meter], utilityMeterData: meterData });
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const overview = page.getByRole('region', { name: 'Utility totals', exact: true });
    await expect.element(overview.getByText('Apr 2025 – Mar 2026')).toBeVisible();
    await expect.element(overview.getByRole('button', { name: /Energy consumption/ })).not.toHaveTextContent('Partial');

    const settings = page.getByRole('dialog', { name: 'Home Settings' });
    const years = settings.getByRole('combobox', { name: 'Fiscal year' });
    const openFiscalYears = async () => {
      await page.getByRole('button', { name: 'Home Settings', exact: true }).click();
      await settings.getByRole('radio', { name: 'By Fiscal Year', exact: true }).click();
      await expect.element(years).toBeVisible();
      expect(years.getByRole('option').elements().map(option => option.textContent)).toEqual(['Choose a fiscal year', 'FY 2026', 'FY 2025']);
    };
    await openFiscalYears();
    await settings.getByRole('button', { name: 'Done' }).click();
    await router.navigateByUrl('/v1/workspace/account/account-a/home/energy-consumption'); await settle();
    const annual = page.getByRole('region', { name: 'Annual use by facility' });
    await expect.element(annual).toBeVisible();
    annual.element().scrollIntoView();
    await vi.waitFor(() => {
      const plot = annual.element().querySelector<HTMLElement>('.energy-chart')!;
      const graph = echarts.getInstanceByDom(plot)?.getOption() as {
        xAxis: { data: string[] }[];
        series: { type: string; data: { value: number[] }[] }[];
        visualMap: { min: number }[];
      } | undefined;
      expect(graph?.xAxis[0].data).toEqual(['FY 2025']);
      const cells = graph?.series.find(series => series.type === 'heatmap')?.data;
      expect(cells).toHaveLength(1);
      expect(graph?.visualMap[0].min).toBe(cells?.[0].value[2]);
    });
    await annual.getByText('View chart data').click();
    await expect.element(annual.getByRole('row', { name: /FY 2025/ })).toBeVisible();
    await expect.element(annual.getByRole('row', { name: /FY 2026/ })).not.toBeInTheDocument();
    await openFiscalYears();
    await years.selectOptions((years.getByRole('option', { name: 'FY 2026', exact: true }).element() as HTMLOptionElement).value);
    await settings.getByRole('button', { name: 'Done' }).click(); await settle();
    await expect.element(page.getByRole('region', { name: 'Selected period use' })).toHaveTextContent('Fiscal year in progress');
    await page.getByRole('region', { name: 'Facility breakdown table' }).getByRole('link', { name: facility.name }).click(); await settle();
    const facilityAnnual = page.getByRole('region', { name: 'Annual use by source' });
    await expect.element(facilityAnnual.getByText('FY 2026 in progress · Through March 2026')).toBeVisible();
  });

  it('shows an empty account heatmap when readings only cover the current fiscal year', async () => {
    vi.setSystemTime(new Date(2026, 3, 25, 12));
    const selected = { ...account, fiscalYear: 'calendarYear' as const };
    const meter = { ...getNewIdbUtilityMeter(facility.guid, account.guid, true, 'kWh'), meterReadingDataApplication: 'fullMonth' as const };
    const reading = { ...getNewIdbUtilityMeterData(meter, []), year: 2026, month: 3, day: 31, totalEnergyUse: 100 };
    await start({ accounts: [selected], facilities: [facility], utilityMeter: [meter], utilityMeterData: [reading] });
    await router.navigateByUrl('/v1/workspace/account/account-a/home/energy-consumption'); await settle();
    const annual = page.getByRole('region', { name: 'Annual use by facility' });
    await expect.element(annual.getByText('No measured values for closed fiscal years.')).toBeVisible();
    await expect.element(annual.getByText('View chart data')).not.toBeInTheDocument();
    await expect.element(page.getByRole('region', { name: 'March 2026 use' })).toBeVisible();
  });

  it('applies a saved Reporting closure to energy coverage, shared-meter comparisons, and Todos', async () => {
    vi.setSystemTime(new Date(2026, 7, 15, 12));
    const selected = { ...account, energyUnit: 'kWh', energyIsSource: false, fiscalYear: 'calendarYear' as const };
    const closing = { ...facility, id: 2, guid: 'facility-b', name: 'Facility B' };
    const makeMeter = (facilityGuid: string, name: string) => ({
      ...getNewIdbUtilityMeter(facilityGuid, selected.guid, true, 'kWh'), name,
      meterReadingDataApplication: 'fullMonth' as const
    });
    const activeMeter = makeMeter(facility.guid, 'Active electricity');
    const closingMeter = makeMeter(closing.guid, 'Closing electricity');
    const reading = (meter: typeof activeMeter, month: number, totalEnergyUse: number) => ({
      ...getNewIdbUtilityMeterData(meter, []), year: 2026, month, day: 1, totalEnergyUse
    });
    await start({ accounts: [selected], facilities: [facility, closing], utilityMeter: [activeMeter, closingMeter],
      utilityMeterData: [reading(closingMeter, 4, 50), reading(closingMeter, 6, 60), reading(activeMeter, 6, 100), reading(activeMeter, 7, 105)] });

    const energyPath = '/v1/workspace/account/account-a/home/energy-consumption';
    await router.navigateByUrl(energyPath); await settle();
    const july = page.getByRole('region', { name: 'July 2026 use' });
    await expect.element(july.getByText('Incomplete data', { exact: true })).toBeVisible();

    const status = TestBed.inject(WorkspaceStatusService);
    const hasTodo = (facilityGuid: string, code: string) =>
      status.accountTodos().some(item => item.entity.facilityGuid === facilityGuid && item.code === code);
    await vi.waitFor(() => expect(hasTodo(closing.guid, 'facility.predictors.missing')).toBe(true));

    TestBed.inject(AccountWorkspaceService).selectFacility(closing.guid);
    await router.navigateByUrl('/v1/workspace/facility/facility-b/settings/financial'); await settle();
    const closure = page.getByRole('region', { name: 'Facility closure' });
    const latestData = closure.getByText('Latest data entered', { exact: true });
    await expect.element(latestData).toBeVisible();
    await expect.element(closure.getByText('June 2026', { exact: false })).toBeVisible();
    const closeFacility = closure.getByRole('button', { name: 'Close this facility', exact: true });
    const latestDataBounds = latestData.element().getBoundingClientRect();
    const closeFacilityBounds = closeFacility.element().getBoundingClientRect();
    expect(closeFacilityBounds.left).toBeCloseTo(latestDataBounds.left, 0);
    expect(closeFacilityBounds.top).toBeGreaterThan(latestDataBounds.bottom);
    await closeFacility.click();
    const editor = closure.getByRole('form', { name: 'Set the closing month' });
    const closingMonth = editor.getByLabelText('Closing month');
    const saveClosingMonth = editor.getByRole('button', { name: 'Save closing month', exact: true });
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    await expect.element(closingMonth).toHaveFocus();
    const monthBounds = closingMonth.element().getBoundingClientRect();
    const saveBounds = saveClosingMonth.element().getBoundingClientRect();
    expect(saveBounds.left).toBeCloseTo(monthBounds.left, 0);
    expect(saveBounds.top).toBeGreaterThan(monthBounds.bottom);
    await page.viewport(520, 800);
    expect(editor.element().scrollWidth).toBeLessThanOrEqual(editor.element().clientWidth + 1);
    await closingMonth.fill('2026-06');
    expect(await router.navigateByUrl(energyPath)).toBe(false);
    await settle();
    await expect.element(editor.getByRole('alert')).toHaveTextContent('Save or cancel the closing month before leaving Reporting.');
    await expect.element(closingMonth).toHaveValue('2026-06');
    await saveClosingMonth.click();
    await expect.element(editor).not.toBeInTheDocument();
    await expect.element(closure.getByRole('button', { name: 'Change closing month' })).toHaveFocus();
    const clearClosingMonth = closure.getByRole('button', { name: 'Clear closing month', exact: true });
    await clearClosingMonth.click();
    const cancelClear = closure.getByRole('form', { name: 'Clear the closing month?' }).getByRole('button', { name: 'Cancel' });
    await expect.element(cancelClear).toHaveFocus();
    await cancelClear.click();
    await expect.element(clearClosingMonth).toHaveFocus();
    expect(await harness.getAll('facilities')).toContainEqual(expect.objectContaining({ guid: closing.guid, closureMonth: '2026-06' }));

    await page.viewport(1200, 900);
    await router.navigateByUrl(energyPath); await settle();
    await expect.element(july.getByText('+5%', { exact: true })).toBeVisible();
    await expect.element(july.getByText(/Shared meters.*105 vs 100/)).toBeVisible();
    await expect.element(july.getByText('Incomplete data', { exact: true })).not.toBeInTheDocument();
    await vi.waitFor(() => {
      expect(hasTodo(facility.guid, 'facility.predictors.missing')).toBe(true);
      expect(hasTodo(closing.guid, 'facility.predictors.missing')).toBe(false);
      expect(hasTodo(closing.guid, 'meter.data.gap')).toBe(true);
    });
  });

  it('displays every eligible facility in a compact row on the account heatmap', async () => {
    vi.setSystemTime(new Date(2026, 3, 25, 12));
    const facilities = Array.from({ length: 15 }, (_, index) => ({
      ...facility, id: index + 1, guid: `heatmap-facility-${index}`, name: `Heatmap facility ${index + 1}`
    }));
    const meters = facilities.map(owner => ({
      ...getNewIdbUtilityMeter(owner.guid, account.guid, true, 'kWh'), meterReadingDataApplication: 'fullMonth' as const
    }));
    const utilityMeterData = meters.map((meter, index) => ({
      ...getNewIdbUtilityMeterData(meter, []), year: 2025, month: 12, day: 31, totalEnergyUse: 100 + index
    }));
    await start({ accounts: [account], facilities, utilityMeter: meters, utilityMeterData });
    await router.navigateByUrl('/v1/workspace/account/account-a/home/energy-consumption'); await settle();
    const annual = page.getByRole('region', { name: 'Annual use by facility' });
    await expect.element(annual).toBeVisible();
    annual.element().scrollIntoView();
    const plot = annual.element().querySelector<HTMLElement>('.energy-chart')!;
    await vi.waitFor(() => {
      const chart = echarts.getInstanceByDom(plot);
      expect(chart).toBeDefined();
      const rowCenters = facilities.map(owner => {
        const center = chart!.convertToPixel({ gridIndex: 0 }, ['FY 2025', owner.name]) as number[];
        expect(chart!.containPixel({ gridIndex: 0 }, center), `${owner.name} is in the plotted grid`).toBe(true);
        return center[1];
      });
      const rowSpacing = (Math.max(...rowCenters) - Math.min(...rowCenters)) / (facilities.length - 1);
      expect(rowSpacing).toBeGreaterThanOrEqual(14);
      expect(rowSpacing).toBeLessThan(20);
    });
  });

  it('offers partial fiscal years with scoped data and uses the selected owner’s dates on both maps', async () => {
    const selected = { ...account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
    const first = { ...facility, zip: '37830' };
    const other = { ...facility, id: 2, guid: 'facility-b', name: 'Facility B', zip: '10001',
      fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 3, fiscalYearCalendarEnd: false };
    const energy = { ...getNewIdbUtilityMeter(first.guid, account.guid, true, 'MMBtu'), guid: 'energy-a', meterReadingDataApplication: 'fullMonth' as const };
    const water = { ...energy, guid: 'intake-b', facilityId: other.guid, source: 'Water Intake' as const, startingUnit: 'gal' };
    const bill = (meter: typeof energy, offset: number, usage: { totalEnergyUse?: number; totalVolume?: number; totalCost?: number }) => {
      const month = new Date(2023, 3 + offset, 15);
      return { ...getNewIdbUtilityMeterData(meter, []), ...usage, guid: `${meter.guid}:${offset}`,
        day: 15, month: month.getMonth() + 1, year: month.getFullYear() };
    };
    await start({ accounts: [selected], facilities: [first, other], utilityMeter: [energy, water], utilityMeterData: [
      bill(energy, -12, { totalEnergyUse: 10 }), bill(energy, 20, { totalEnergyUse: 10, totalCost: 90 }),
      bill(energy, 25, { totalCost: -5 }), bill(water, 2, { totalVolume: 0 }), bill(water, 31, { totalCost: 125 })
    ] });
    const before = await database();
    const root = fixture.nativeElement as HTMLElement;
    const headerPeriods = () => ['#home-facility-totals-period', '#home-facility-map-period', '#home-utility-treemap-period']
      .map(selector => root.querySelector(`header ${selector}`)?.textContent);
    const settings = page.getByRole('dialog', { name: 'Home Settings' });
    const fiscalMode = settings.getByRole('radio', { name: 'By Fiscal Year', exact: true });
    const yearSelect = settings.getByRole('combobox', { name: 'Fiscal year', exact: true });
    const years = () => yearSelect.getByRole('option').elements().map(option => option.textContent);
    const choose = (year: number) => yearSelect.selectOptions((yearSelect.getByRole('option', { name: `FY ${year}`, exact: true }).element() as HTMLOptionElement).value);
    const open = async () => { await page.getByRole('button', { name: 'Home Settings', exact: true }).click(); await settle(); };
    const close = async () => { await settings.getByRole('button', { name: 'Done', exact: true }).click(); await settle(); };
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    await open(); await fiscalMode.click();
    await expect.element(yearSelect).toBeVisible();
    expect(years()).toEqual(['Choose a fiscal year', 'FY 2026', 'FY 2025', 'FY 2023', 'FY 2022']);
    expect(headerPeriods()).toEqual(Array(3).fill('Dec 2024 – Nov 2025'));
    await choose(2025); await close();
    expect(headerPeriods()).toEqual(Array(3).fill('FY 2025 · Jul 2024 – Jun 2025'));

    await page.viewport(390, 850);
    await router.navigate(homeOwnerRoute({ kind: 'facility', guid: other.guid })); await settle();
    await open(); await fiscalMode.click();
    await expect.element(yearSelect).toBeVisible();
    expect(years()).toEqual(['Choose a fiscal year', 'FY 2025', 'FY 2023']);
    await choose(2025); await close();
    expect(headerPeriods()).toEqual(Array(3).fill('FY 2025 · Apr 2025 – Mar 2026'));
    await page.getByRole('button', { name: /Cost/ }).click();
    await expect.element(page.getByRole('link', { name: new RegExp(`^${first.name} · -\\$5`) })).toBeVisible();
    await open();
    await expect.element(yearSelect).toBeVisible();
    expect((yearSelect.element() as HTMLSelectElement).selectedOptions[0].textContent).toBe('FY 2025');
    await close();
    expect(await database()).toEqual(before);
  });

  it('opens the Home transfer panels and downloads a facility workbook with the selected weather option', async () => {
    await start({ accounts: [account], facilities: [facility] });
    const file = { blob: new Blob(['workbook']), fileName: 'Facility-A.xlsx' };
    const createExport = vi.spyOn(TestBed.inject(ExportToExcelTemplateV3Service), 'createExport').mockResolvedValue(file);
    const download = vi.spyOn(TestBed.inject(BrowserBackupDownloadService), 'downloadBlob').mockImplementation(() => {});
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const importButton = page.getByRole('button', { name: 'Import Backup', exact: true });
    await importButton.click(); await settle();
    const importPanel = page.getByRole('dialog', { name: 'Import Backup', exact: true });
    await expect.element(importPanel).toBeVisible();
    const importOverlay = importPanel.element().closest('.home-transfer-overlay')!;
    await emulateMedia('print');
    expect(getComputedStyle(importOverlay).display).toBe('none');
    await emulateMedia('');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click(); await settle();
    await expect.element(importButton).toHaveFocus();

    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    const exportButton = page.getByRole('button', { name: 'Export to Excel', exact: true });
    await exportButton.click(); await settle();
    const exportPanel = page.getByRole('dialog', { name: 'Export to Excel' });
    await expect.element(exportPanel).toHaveTextContent(facility.name);
    await exportPanel.getByRole('checkbox', { name: 'Include weather data' }).click();
    await exportPanel.getByRole('button', { name: 'Download Excel' }).click(); await settle();
    expect(createExport).toHaveBeenCalledWith(true, facility.guid, expect.any(AbortSignal));
    expect(download).toHaveBeenCalledWith(file.blob, file.fileName);
    await expect.element(exportButton).toHaveFocus();
    await expect.element(exportPanel).not.toBeInTheDocument();
  });

  it('reviews both backup file types and only overwrites the chosen facility after confirmation', async () => {
    const other = { ...facility, guid: 'facility-b', id: 2, name: 'Facility B' };
    await start({ accounts: [account], facilities: [facility, other] });
    const replaceFacility = vi.spyOn(TestBed.inject(BackupImportCoordinator), 'replaceFacility');
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const importButton = page.getByRole('button', { name: 'Import Backup', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Import Backup', exact: true });
    const reviewHeading = dialog.getByRole('heading', { name: 'Review overwrite', exact: true });
    const reviewStep = dialog.getByRole('region', { name: 'Review overwrite', exact: true });
    const snapshot = store.snapshot()!;
    const builder = TestBed.inject(WorkspaceBackupSnapshotBuilder);
    const facilityBackup = builder.buildFacilityBackup(snapshot, facility.guid);
    const upload = async (backup: unknown) => {
      await dialog.getByLabelText(/Choose backup file|example.json/).upload(new File([JSON.stringify(backup)], 'example.json', { type: 'application/json' }));
      await settle();
    };
    await importButton.click(); await settle();
    await upload(builder.buildAccountBackup(snapshot));
    await expect.element(dialog.getByRole('article', { name: 'Selected account backup' })).toBeVisible();
    await upload(facilityBackup);
    await expect.element(dialog.getByRole('radio', { name: 'Create as a new facility' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Overwrite an existing facility' }).click(); await settle();
    const review = dialog.getByRole('button', { name: 'Review overwrite' });
    await expect.element(review).toBeDisabled();
    await dialog.getByRole('combobox', { name: 'Facility to overwrite' }).selectOptions(other.guid); await settle();
    const slideout = dialog.element();
    const fileInput = dialog.getByLabelText('example.json').element() as HTMLInputElement;
    await review.click(); await settle();
    expect(dialog.element()).toBe(slideout);
    await expect.element(reviewHeading).toHaveFocus();
    const selections = dialog.getByRole('group', { name: 'Completed import selections' });
    await expect.element(selections.getByRole('button', { name: 'Change backup file for Facility A' })).toBeVisible();
    await expect.element(reviewStep).toHaveTextContent('Overwriting Facility B permanently removes');
    await dialog.getByRole('button', { name: 'Back', exact: true }).click(); await settle();
    expect(replaceFacility).not.toHaveBeenCalled();
    expect(dialog.getByLabelText('example.json').element()).toBe(fileInput);
    expect(fileInput.files?.[0]?.name).toBe('example.json');
    await expect.element(review).toHaveFocus();
    const destination = dialog.getByRole('combobox', { name: 'Facility to overwrite' });
    await expect.element(destination).toHaveValue(other.guid);
    await review.click(); await settle();
    await selections.getByRole('button', { name: 'Change facility to overwrite, Facility B' }).click(); await settle();
    await expect.element(destination).toHaveFocus();
    await expect.element(destination).toHaveValue(other.guid);
    await review.click(); await settle();
    await selections.getByRole('button', { name: 'Change backup file for Facility A' }).click(); await settle();
    await expect.element(dialog.getByLabelText('example.json')).toHaveFocus();
    expect(fileInput.files?.[0]?.name).toBe('example.json');
    await review.click(); await settle();
    const lateMeter = { ...getNewIdbUtilityMeter(other.guid, account.guid, true, 'kWh'), guid: 'entered-after-review', id: 1 };
    await harness.seed({ utilityMeter: [lateMeter] });
    await dialog.getByRole('button', { name: 'Overwrite facility', exact: true }).click(); await settle();
    await expect.element(dialog.getByRole('status')).toHaveTextContent('Facility data changed');
    expect((await harness.getAll<{ guid: string }>('utilityMeter')).map(item => item.guid)).toEqual([lateMeter.guid]);
    expect((await harness.getAll<typeof facility>('facilities')).some(item => item.guid === other.guid)).toBe(true);
    await review.click(); await settle();
    await dialog.getByRole('button', { name: 'Overwrite facility', exact: true }).click(); await settle();
    expect(replaceFacility).toHaveBeenCalledTimes(2);
    expect(replaceFacility).toHaveBeenLastCalledWith(expect.objectContaining({ backupFileType: 'Facility' }),
      expect.objectContaining({ guid: account.guid }), expect.objectContaining({ guid: other.guid }), expect.objectContaining({ facility: expect.objectContaining({ guid: other.guid }) }));
    await expect.element(dialog).not.toBeInTheDocument();
    const imported = store.facilities().find(item => item.guid !== facility.guid && item.guid !== other.guid);
    if (!imported) throw new Error('Expected the replacement facility in the published workspace.');
    await vi.waitFor(() => expect(router.url).toBe(`/v1/workspace/facility/${imported.guid}/home`));
    await settle();
    expect(await harness.getAll('utilityMeter')).toEqual([]);
    expect((await harness.getAll<typeof facility>('facilities')).map(item => item.guid).sort()).toEqual([facility.guid, imported.guid].sort());
  });

  it('requires overwrite review for a facility backup in a single-facility workspace', async () => {
    await start({ accounts: [{ ...account, isSingleFacilityCompany: true }], facilities: [facility] });
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const backup = TestBed.inject(WorkspaceBackupSnapshotBuilder).buildFacilityBackup(store.snapshot()!, facility.guid);
    await page.getByRole('button', { name: 'Import Backup', exact: true }).click(); await settle();
    const dialog = page.getByRole('dialog', { name: 'Import Backup', exact: true });
    await dialog.getByLabelText('Choose backup file').upload(new File([JSON.stringify(backup)], 'facility.json', { type: 'application/json' }));
    await settle();
    await expect.element(dialog.getByRole('article', { name: 'Selected facility backup' })).toBeVisible();
    await expect.element(dialog.getByRole('radio', { name: 'Create as a new facility' })).not.toBeInTheDocument();
    await dialog.getByRole('button', { name: 'Review overwrite' }).click(); await settle();
    await expect.element(dialog.getByRole('heading', { name: 'Review overwrite', exact: true })).toHaveFocus();
    await expect.element(dialog.getByRole('region', { name: 'Review overwrite', exact: true })).toHaveTextContent('Overwriting Facility A permanently removes');
    await expect.element(dialog.getByRole('button', { name: 'Facility to overwrite, Facility A' })).toBeDisabled();
  });

  it('blocks leaving during account backup import and refreshes a committed account without importing it again', async () => {
    await start({ accounts: [account], facilities: [facility] });
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const lifecycle = TestBed.inject(ApplicationLifecycleService);
    const selectAccount = vi.spyOn(TestBed.inject(AccountWorkspaceService), 'selectAccount');
    let failActivation!: (error: Error) => void;
    const activation = vi.spyOn(lifecycle, 'activatePersistedAccount').mockImplementationOnce(() =>
      new Promise((_resolve, reject) => failActivation = reject));
    const builder = TestBed.inject(WorkspaceBackupSnapshotBuilder);
    const backup = builder.buildAccountBackup(store.snapshot()!);
    await page.getByRole('button', { name: 'Import Backup', exact: true }).click(); await settle();
    const dialog = page.getByRole('dialog', { name: 'Import Backup', exact: true });
    await dialog.getByLabelText('Choose backup file').upload(new File([JSON.stringify(backup)], 'account.json', { type: 'application/json' }));
    await settle();
    await dialog.getByRole('button', { name: 'Import backup', exact: true }).click();
    await vi.waitFor(() => expect(activation).toHaveBeenCalledOnce());
    const importedGuid = activation.mock.calls[0][0];
    expect(await router.navigate(homeOwnerRoute(facilityOwner))).toBe(false);
    expect(store.account()?.guid).toBe(account.guid);
    expect(await harness.getAll('accounts')).toHaveLength(2);

    failActivation(new Error('Simulate a failure after the account commits'));
    await settle();
    await expect.element(dialog.getByRole('status')).toHaveTextContent('The backup was imported');
    await dialog.getByRole('button', { name: 'Refresh workspace' }).click(); await settle();
    await vi.waitFor(() => expect(router.url).toBe(`/v1/workspace/account/${importedGuid}/home`));
    expect(store.account()?.guid).toBe(importedGuid);
    expect(selectAccount).toHaveBeenCalledExactlyOnceWith(importedGuid);
    expect(await harness.getAll('accounts')).toHaveLength(2);
  });

  it('refreshes a committed facility after workspace publication fails without creating a duplicate', async () => {
    await start({ accounts: [account], facilities: [facility] });
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const reload = vi.spyOn(TestBed.inject(AccountWorkspaceService), 'reloadActiveWorkspace').mockRejectedValueOnce(new Error('Reload failed'));
    const backup = TestBed.inject(WorkspaceBackupSnapshotBuilder).buildFacilityBackup(store.snapshot()!, facility.guid);
    await page.getByRole('button', { name: 'Import Backup', exact: true }).click(); await settle();
    const dialog = page.getByRole('dialog', { name: 'Import Backup', exact: true });
    await dialog.getByLabelText('Choose backup file').upload(new File([JSON.stringify(backup)], 'facility.json', { type: 'application/json' }));
    await settle();
    await dialog.getByRole('button', { name: 'Import backup', exact: true }).click(); await settle();
    await expect.element(dialog.getByRole('status')).toHaveTextContent('The backup was imported');
    const facilities = await harness.getAll<{ guid: string }>('facilities');
    const imported = facilities.find(item => item.guid !== facility.guid)!;
    expect(facilities).toHaveLength(2);
    expect(store.facilities()).toHaveLength(1);

    await dialog.getByRole('button', { name: 'Refresh workspace' }).click(); await settle();
    await vi.waitFor(() => expect(router.url).toBe(`/v1/workspace/facility/${imported.guid}/home`));
    expect(reload).toHaveBeenCalledTimes(2);
    expect(store.facilities().some(item => item.guid === imported.guid)).toBe(true);
    expect(await harness.getAll('facilities')).toHaveLength(2);
  });

  it('exports a facility-only backup from Facility Home after confirmation', async () => {
    const other = { ...facility, guid: 'facility-b', id: 2, name: 'Facility B' };
    await start({ accounts: [account], facilities: [facility, other] });
    const download = vi.spyOn(TestBed.inject(BrowserBackupDownloadService), 'downloadText').mockImplementation(() => {});
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const exportButton = page.getByRole('button', { name: 'Export Facility', exact: true });
    await expect.element(exportButton).not.toBeInTheDocument();

    await router.navigate(homeOwnerRoute(facilityOwner)); await settle();
    await exportButton.click(); await settle();
    const dialog = page.getByRole('dialog', { name: 'Export Facility A', exact: true });
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await settle();
    expect(download).not.toHaveBeenCalled();
    await expect.element(exportButton).toHaveFocus();

    await exportButton.click(); await settle();
    await dialog.getByRole('button', { name: 'Download JSON backup' }).click(); await settle();
    expect(download).toHaveBeenCalledOnce();
    const [contents, fileName] = download.mock.calls[0];
    expect(fileName).toMatch(/\.json$/);
    expect(JSON.parse(contents)).toMatchObject({ backupFileType: 'Facility', facility: { guid: facility.guid }, facilities: [] });
    expect(store.account()?.lastBackup).toBeUndefined();
    await expect.element(exportButton).toHaveFocus();
  });

  it('keeps the latest utility window independent of goal reporting and prints committed content', async () => {
    await emulateMedia('', [{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    const data = accountAnalysisFixture();
    const selected = { ...data.snapshot.account, energyUnit: 'kWh', energyIsSource: false, selectedEnergyAnalysisId: data.analysis.guid,
      sustainabilityQuestions: { ...data.snapshot.account.sustainabilityQuestions, energyReductionGoal: true, energyReductionPercent: 25,
        energyReductionBaselineYear: 2020, energyReductionTargetYear: 2030, energyIsAbsolute: true } };
    const otherMeter = { ...data.snapshot.meters[0], id: 3, guid: 'meter-c', facilityId: 'facility-c', groupId: undefined };
    const otherReading = { ...getNewIdbUtilityMeterData(otherMeter, []), year: 2022, day: 1 };
    const workers = await start({ accounts: [selected], facilities: [...data.snapshot.facilities], utilityMeter: [...data.snapshot.meters, otherMeter],
      utilityMeterData: [...data.snapshot.meterData,
        { ...otherReading, guid: 'meter-c-march', month: 3, totalEnergyUse: 50, totalCost: 7 },
        { ...otherReading, guid: 'meter-c-april', month: 4, totalEnergyUse: 900, totalCost: 121 }], utilityMeterGroups: [...data.snapshot.meterGroups],
      analysisItems: data.snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: [...data.snapshot.accountAnalyses] });
    const before = await database();
    await router.navigate(homeOwnerRoute(accountOwner)); await settle();
    const goal = () => fixture.debugElement.query(By.directive(HomeGoalsComponent)).componentInstance as HomeGoalsComponent;
    const card = () => fixture.nativeElement.querySelector('.goal-progress') as HTMLElement;
    const achievement = () => card().querySelector('.goal-progress__achievement');
    const track = () => card().querySelector<HTMLElement>('.goal-progress__track')!;
    const fill = () => card().querySelector<HTMLElement>('.goal-progress__fill')!;
    const fillRatio = () => fill().getBoundingClientRect().width / track().getBoundingClientRect().width;
    const totalsPeriod = () => fixture.nativeElement.querySelector('#home-facility-totals-period')?.textContent;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(Object.values(goal().results())[0]?.state).toBe('ready');
      expect(TestBed.inject(WorkspaceStatusService).state()).toBe('ready');
      expect(track().getAttribute('role')).toBe('progressbar');
      expect(Number(track().getAttribute('aria-valuenow'))).toBeCloseTo(80);
      expect(fillRatio()).toBeCloseTo(.8);
    }, { timeout: 15000 });
    expect(getComputedStyle(fill()).transitionDuration).toBe('0.65s');
    await emulateMedia('', [{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    expect(getComputedStyle(fill()).transitionDuration).toBe('0s');
    await emulateMedia('', [{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    expect(workers).toHaveBeenCalledTimes(2); // Shared canonical calendarization and one authoritative account result calculation.
    const analysisLink = card().querySelector('footer a');
    expect(analysisLink?.getAttribute('href')).toContain('/analysis/workbench/account-analysis/setup');
    expect(analysisLink?.textContent).toBe('Portfolio baseline');
    expect(analysisLink?.querySelector('app-ui-icon')).not.toBeNull();
    expect(card().querySelector('header .goal-progress__date')?.textContent).toBe('Through Mar 2022');
    expect(totalsPeriod()).toBe('May 2021 – Apr 2022');
    expect(card().textContent).toContain('2030 (25%)');
    expect(card().querySelector('.goal-progress__reading strong')?.textContent).toBe('20%');
    expect(achievement()).toBeNull();
    expect(card().textContent).not.toMatch(/Rolling 12-month improvement|of target/);
    const trackBounds = track().getBoundingClientRect();
    const body = card().querySelector('.goal-progress__body')!.getBoundingClientRect();
    const baseline = card().querySelector('.goal-progress__baseline')!.getBoundingClientRect();
    const target = card().querySelector('.goal-progress__target')!.getBoundingClientRect();
    expect(trackBounds.width).toBeGreaterThan(body.width * .9);
    expect(trackBounds.height).toBe(12);
    expect(baseline.top).toBeGreaterThan(trackBounds.bottom);
    expect(target.top).toBeGreaterThan(trackBounds.bottom);
    expect(baseline.left).toBeCloseTo(trackBounds.left);
    expect(target.right).toBeCloseTo(trackBounds.right);
    expect(card().querySelector('.goal-progress__target dt')?.textContent).toBe('Goal');
    expect(fixture.nativeElement.querySelector('app-home-chart')).toBeNull();
    const committed = store.snapshot()!;
    store.publishCommitted({ ...committed, account: { ...selected, sustainabilityQuestions: {
      ...selected.sustainabilityQuestions, energyReductionPercent: 10
    } } }, {});
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(track().getAttribute('aria-valuenow')).toBe('100');
      expect(card().querySelector('.goal-progress__reading strong')?.textContent).toBe('20%');
      expect(achievement()?.textContent?.trim()).toBe('Goal Achiever');
    });
    const medal = achievement()!.querySelector('.goal-progress__medal')!;
    expect(getComputedStyle(medal, '::after').animationName).toContain('goal-sparkle');
    await emulateMedia('', [{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    expect(getComputedStyle(medal, '::after').animationName).toBe('none');
    await emulateMedia('', [{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    store.publishCommitted({ ...committed, account: { ...selected, sustainabilityQuestions: {
      ...selected.sustainabilityQuestions, energyReductionPercent: 10, energyReductionBaselineYear: 2019
    } } }, {});
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(card().querySelector('.goal-progress__reading strong')?.textContent).toBe('20%');
      expect(card().textContent).toContain('The analysis uses a 2020 baseline');
      expect(track().hasAttribute('aria-valuenow')).toBe(false);
      expect(fill().style.getPropertyValue('--goal-fill')).toBe('0');
      expect(achievement()).toBeNull();
    });
    store.publishCommitted(committed, {});
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fillRatio()).toBeCloseTo(.8);
      expect(totalsPeriod()).toBe('May 2021 – Apr 2022');
    });
    const committedGoal = card();
    const committedTotals = fixture.nativeElement.querySelector('.facility-totals__cards');
    expect(committedTotals).toBeTruthy();
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); await settle();
    expect(quickLinks()!.getBoundingClientRect().height).toBe(0);
    const draftTodos = (fixture.nativeElement as HTMLElement).querySelector('.home-widget-grid--draft [data-widget-id="HOME.actions"] h2');
    (page.getByRole('button', { name: 'Move To-dos later' }).element() as HTMLButtonElement).focus();
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(document.activeElement).toBe(draftTodos);
    expect(editor.session()?.definition?.widgets[1]?.id).toBe('HOME.actions');
    const energyGoal = editor.session()!.definition!.widgets.find(widget => widget.templateKey === 'HOME.energy-goal')!;
    editor.updateWidget({ ...energyGoal, title: 'Unsaved goal title' }); await settle();
    expect(fixture.nativeElement.textContent).toContain('Unsaved goal title');
    await page.viewport(390, 700);
    expect(fixture.nativeElement.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    await emulateMedia('print', [{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    expect(card()).toBe(committedGoal);
    expect(fixture.nativeElement.querySelector('.facility-totals__cards')).toBe(committedTotals);
    expect(card().querySelector('.goal-progress__reading strong')?.textContent).toBe('20%');
    expect(getComputedStyle(fill()).transitionDuration).toBe('0s');
    expect(fillRatio()).toBeCloseTo(.8);
    expect((fixture.nativeElement as HTMLElement).innerText).not.toContain('Unsaved goal title');
    expect(quickLinks()!.getBoundingClientRect().height).toBe(0);
    expect(editor.session()?.definition?.widgets.find(widget => widget.id === energyGoal.id)?.title).toBe('Unsaved goal title');
    expect(fixture.nativeElement.querySelector('app-home-chart')).toBeNull();
    expect(getComputedStyle(fixture.nativeElement.querySelector('.v1-workspace__main')).overflow).toBe('visible');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.v1-workspace__notifications')).display).toBe('none');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.home-header-actions')).display).toBe('none');
    expect(getComputedStyle(fixture.nativeElement).backgroundImage).toBe('none');
    store.publishCommitted({ ...store.snapshot()!, account: { ...selected, selectedEnergyAnalysisId: undefined } }, {}); await settle();
    expect(card().querySelector('.goal-progress__reading strong')?.textContent).toBe('—');
    expect(track().hasAttribute('aria-valuenow')).toBe(false);
    expect(achievement()).toBeNull();
    expect(card().textContent).toContain('2030 (25%)');
    expect(card().querySelector('footer a')?.textContent).toBe('Choose a reporting analysis');
    expect(totalsPeriod()).toBe('May 2021 – Apr 2022');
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
      }
    }
    expect(record.template?.customized).toBe(true);
    await TestBed.inject(AccountWorkspaceService).selectAccount(destination);
    await router.navigate(homeOwnerRoute(transferredOwner)); await settle();
    expect(TestBed.inject(HomeContext).selected()?.record).toBeUndefined();
    expect(fixture.nativeElement.querySelector('h1')?.textContent).not.toContain('My independent Home');
    expect(fixture.nativeElement.querySelector('.home-landing-grid')).not.toBeNull();
    expect((await TestBed.inject(AccountWorkspaceLoaderService).load(account.guid)).homeDashboards).toEqual(source.homeDashboards);
  });
});
