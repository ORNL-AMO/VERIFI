import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { PortalModule } from '@angular/cdk/portal';
import { Component, Provider, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Location } from '@angular/common';
import { NavigationCancel, NavigationEnd, NavigationStart, Router, RouterOutlet, provideRouter } from '@angular/router';
import { BehaviorSubject, filter, firstValueFrom, take } from 'rxjs';
import { cdp, page, userEvent } from 'vitest/browser';
import { LocalStorageService } from 'ngx-webstorage';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { getNewIdbAccountReport, type IdbAccountReport } from '@data/models/idbModels/accountReport';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewIdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { ReportsInventoryComponent } from './reports-inventory.component';
import { PORTFOLIO_PALETTES, colorContrast, textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import { FacilityReportsModule } from '@app/v1/reports/facility/facility-reports.module';
import { FACILITY_REPORT_ROUTES } from '@app/v1/reports/facility/facility-reports.routes';
import { FacilityReportActionsService } from '@app/v1/reports/facility/facility-report-actions.service';
import { reportAccount, reportFacility, reportFixture, reportSnapshot } from '@app/v1/reports/facility/testing/report-test-fixtures';
import { AccountReportsModule } from '@app/v1/reports/account/account-reports.module';
import { ACCOUNT_REPORT_ROUTES } from '@app/v1/reports/account/account-reports.routes';
import { AccountReportActionsService } from '@app/v1/reports/account/account-report-actions.service';
import { AccountReportSetupChanges, accountReportAnalysisSetupKey } from '@data/account-workspace/account-report-setup.models';
import { accountReportSnapshot } from '@app/v1/reports/account/testing/account-report-test-fixtures';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { WorkspaceCalendarizationBaseResult } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { GoalChoiceCommandHandler } from '@data/account-workspace/handlers/goal-choice-command-handler.service';
import { SingleFacilitySettingsCommandHandler } from '@data/account-workspace/handlers/single-facility-settings-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { ReportCommandHandler } from '@data/account-workspace/handlers/report-command-handler.service';
import { AccountReportDbService } from '@data/indexedDB/account-report-db.service';
import { FacilityReportsDbService } from '@data/indexedDB/facility-reports-db.service';
import { IndexedDbAccessService } from '@data/indexedDB/indexed-db-access.service';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { dbConfig } from '@data/indexedDB/_dbConfig';
import { singleFacilityAnalysisPairGuard } from '@app/v1/analysis/single-facility-analysis-pair.guard';
import { SingleFacilityAnalysisPairService } from '@app/v1/analysis/single-facility-analysis-pair.service';
import { presentFinding } from '@app/v1/status/status.catalog';
import { resolveReportStatusItem } from '@app/v1/status/report-status-destination';
import { makeFinding, StatusItem } from '@app/v1/status/status.models';
import { getNewAnalysisGroup } from '@data/models/idbModels/analysisItem';
import { ReportAnalysisReturnService } from '../shared/analysis-inspection/report-analysis-return.service';

const dashboardUrl = '/v1/workspace/account/account-a/reports/dashboard';
@Component({ standalone: true, imports: [RouterOutlet, PortalModule], template: '<main class="v1-root" style="height:600px;min-height:0;overflow:auto;width:100%"><div style="position:relative;isolation:isolate"><router-outlet/></div><ng-template [cdkPortalOutlet]="modal.activePortal()"/></main>' })
class ReportsBrowserHost { readonly modal = inject(ModalPortalService); }
@Component({ standalone: true, providers: [ReportAnalysisReturnService], template: '<h1>Analysis Setup</h1>@if (reportReturn.origin()) { <button type="button" (click)="reportReturn.returnToReport()">Return to Report</button> }' })
class StatusAnalysisTarget { readonly reportReturn = inject(ReportAnalysisReturnService); }
function setup(count = 30, realStatus = false, existingStore?: AccountWorkspaceStore, providers: Provider[] = []) {
  const store = existingStore ?? new AccountWorkspaceStore();
  const report: IdbAccountReport = { ...getNewIdbAccountReport(reportAccount, [reportFacility], []), guid: 'account-report', id: 4, name: 'Saved account report', reportType: 'analysis', reportYear: 2024 };
  if (!existingStore) store.publish({ ...reportSnapshot(Array.from({ length: count }, (_, i) => reportFixture({ guid: `report-${i}`, id: i + 10, name: `Report ${String(i).padStart(2, '0')}` }))), accountReports: [report] }, { facility: reportFacility });
  const accountActions = { updateName: vi.fn(async (_guid: string, _name: string) => report), create: vi.fn(), copy: vi.fn(), delete: vi.fn(),
    updateSetup: vi.fn(async (guid: string, changes: AccountReportSetupChanges) => {
      const latest = store.accountReports().find(item => item.guid === guid)!;
      const key = accountReportAnalysisSetupKey(latest.reportType);
      const updated = { ...latest, ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(key && changes.analysis !== undefined ? { [key]: { ...latest[key], analysisItemId: changes.analysis?.analysisGuid } } : {}) };
      store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] }); return updated;
    }) };
  const status = signal<'ready' | 'evaluating'>('ready');
  const findingItems = signal<StatusItem[]>([]);
  const coverage = new BehaviorSubject<WorkspaceCalendarizationBaseResult>({ state: 'ready', accountGuid: 'account-a', inputFingerprint: 'reports-status', meters: [] });
  TestBed.configureTestingModule({ imports: [ReportsBrowserHost, AccountReportsModule, FacilityReportsModule], providers: [provideRouter([
    { path: 'v1/workspace/account/:accountGuid/reports', children: ACCOUNT_REPORT_ROUTES },
    { path: 'v1/workspace/account/:accountGuid/analysis/workbench/:analysisGuid/setup', component: StatusAnalysisTarget },
    { path: 'v1/workspace/facility/:facilityGuid/reports', children: FACILITY_REPORT_ROUTES },
    { path: 'v1/workspace/facility/:facilityGuid/analysis', canActivateChild: [singleFacilityAnalysisPairGuard], children: [
      { path: 'workbench/:analysisGuid/setup', component: StatusAnalysisTarget }
    ] }
  ]), { provide: AccountWorkspaceStore, useValue: store }, { provide: AccountWorkspaceService, useValue: {} },
    { provide: ApplicationLifecycleService, useValue: { usableAccounts: () => [reportAccount] } },
    ...(realStatus ? [WorkspaceStatusService,
      { provide: WorkspaceCalendarizationService, useValue: { calendarizeBase: () => coverage.asObservable(), currentInputFingerprint: () => 'reports-status', project: () => ({ state: 'ready', meters: [] }), retry: vi.fn() } },
      { provide: AccountCommandHandler, useValue: {} },
      { provide: GoalChoiceCommandHandler, useValue: {} },
      { provide: SingleFacilitySettingsCommandHandler, useValue: {} },
      { provide: WorkspaceCommandBoundary, useValue: {} }]
      : [{ provide: WorkspaceStatusService, useValue: { state: status, items: findingItems } }]),
    { provide: AccountReportActionsService, useValue: accountActions }, { provide: FacilityReportActionsService, useValue: {} },
    { provide: SingleFacilityAnalysisPairService, useValue: { ensurePairs: vi.fn(async () => true) } },
    { provide: WorkbenchLayoutService, useFactory: () => { const factsExpanded = signal(true); return { factsExpanded, toggleFacts: () => factsExpanded.update(value => !value) }; } },
    { provide: LocalStorageService, useValue: { retrieve: () => null, store: vi.fn() } }, ...providers
  ] });
  const fixture = TestBed.createComponent(ReportsBrowserHost); fixture.detectChanges();
  const router = TestBed.inject(Router); router.setUpLocationChangeListener();
  const dashboard = () => fixture.debugElement.query(By.directive(ReportsInventoryComponent)).componentInstance as ReportsInventoryComponent;
  return { fixture, router, store, status, findingItems, coverage, accountActions, dashboard, root: fixture.nativeElement.querySelector('main') as HTMLElement };
}
async function settle(fixture: ReturnType<typeof setup>['fixture']): Promise<void> {
  fixture.detectChanges(); await fixture.whenStable();
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  fixture.detectChanges();
}
describe('report inventory browser journeys and presentation', () => {
  it('keeps the Better Plants report name and caret readable in dark mode', async () => {
    const view = setup(1);
    view.root.classList.add('v1-theme-dark');
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await page.getByRole('button', { name: 'Add report', exact: true }).click(); await settle(view.fixture);
    await page.getByRole('button', { name: 'Account Report', exact: true }).click(); await settle(view.fixture);
    await page.getByRole('button', { name: 'Better Plants', exact: true }).click(); await settle(view.fixture);
    const name = page.getByRole('textbox', { name: 'Report name', exact: true });
    await name.fill('Annual Better Plants report');
    const input = name.element() as HTMLInputElement;
    const style = getComputedStyle(input);
    expect(textContrast(input)).toBeGreaterThanOrEqual(4.5);
    expect(colorContrast(style.caretColor, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    input.blur();
    expect(textContrast(input)).toBeGreaterThanOrEqual(4.5);
    view.fixture.destroy();
  });
  it('preserves keyboard focus after report table actions end in the dashboard', async () => {
    const view = setup(1);
    view.accountActions.updateName.mockImplementation(async (guid, name) => {
      const report = { ...view.store.accountReports().find(item => item.guid === guid)!, name };
      view.store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [report] }] });
      return report;
    });
    let rejectCopy: (reason: Error) => void;
    view.accountActions.copy.mockImplementation(() => new Promise((_, reject) => { rejectCopy = reject; }));
    view.accountActions.delete.mockImplementation(async () => {
      view.store.publishCommittedPatch({ collections: [{ collection: 'accountReports', deleteIds: [4] }] });
    });
    try {
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      await page.getByRole('combobox', { name: 'Detail level', exact: true }).selectOptions('table');
      const table = page.getByRole('region', { name: 'Reports table', exact: true });
      const heading = page.getByRole('heading', { name: 'Reports', exact: true });
      const rename = table.getByRole('button', { name: 'Rename report: Saved account report', exact: true });
      (rename.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
      const editor = page.getByRole('dialog', { name: 'Rename report', exact: true });
      await expect.element(editor.getByRole('textbox', { name: 'Report name', exact: true })).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      await expect.element(editor).not.toBeInTheDocument();
      await expect.element(rename).toHaveFocus();

      (rename.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
      await editor.getByRole('textbox', { name: 'Report name', exact: true }).fill('Discard this name');
      await userEvent.keyboard('{Escape}');
      const discard = page.getByRole('dialog', { name: 'Discard report edits?', exact: true });
      await discard.getByRole('button', { name: 'Discard edits', exact: true }).click();
      await expect.element(discard).not.toBeInTheDocument();
      await expect.element(editor).not.toBeInTheDocument();
      await vi.waitFor(() => expect([rename.element(), heading.element()]).toContain(document.activeElement));
      expect(view.accountActions.updateName).not.toHaveBeenCalled();

      const copy = table.getByRole('button', { name: 'Copy report: Saved account report', exact: true });
      (copy.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
      await expect.element(copy).toHaveAttribute('aria-disabled', 'true');
      await userEvent.keyboard('{Enter}');
      expect(view.accountActions.copy).toHaveBeenCalledExactlyOnceWith('account-report');
      rejectCopy!(new Error('The copy could not be saved.'));
      await expect.element(page.getByRole('alert')).toHaveTextContent('The copy could not be saved.');
      await expect.element(copy).toHaveFocus();

      const search = page.getByRole('searchbox', { name: 'Find report, owner, type, analysis, or period', exact: true });
      await search.fill('Saved account report');
      (rename.element() as HTMLButtonElement).focus(); await userEvent.keyboard('{Enter}');
      await editor.getByRole('textbox', { name: 'Report name', exact: true }).fill('Updated report');
      await editor.getByRole('button', { name: 'Save name', exact: true }).click();
      await expect.element(heading).toHaveFocus();
      await expect.element(table).not.toBeInTheDocument();
      await search.fill('');

      const remove = table.getByRole('button', { name: 'Delete report: Updated report', exact: true }).element() as HTMLButtonElement;
      remove.focus(); await userEvent.keyboard('{Enter}');
      const dialog = page.getByRole('dialog', { name: 'Delete report?', exact: true });
      const confirm = dialog.getByRole('button', { name: 'Delete report', exact: true }).element() as HTMLButtonElement;
      confirm.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      expect(view.accountActions.delete).toHaveBeenCalledWith('account-report');
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(table.getByRole('link', { name: 'Updated report', exact: true })).not.toBeInTheDocument();
      await expect.element(heading).toHaveFocus();
    } finally { view.fixture.destroy(); }
  });

  it('sorts, selects, prints and restores the Reports table', async () => {
    await page.viewport(1440, 850);
    const view = setup(14);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    const table = page.getByRole('region', { name: 'Reports table', exact: true });
    const detail = page.getByRole('combobox', { name: 'Detail level', exact: true });
    const rows = () => [...view.root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    const names = () => rows().map(row => row.querySelector('th')?.textContent?.trim());
    const actionTops = () => [...rows()[0].querySelectorAll('[data-browse-control^="action-"]')].map(button => button.getBoundingClientRect().top);
    const accountLink = () => table.getByRole('link', { name: 'Saved account report', exact: true }).element() as HTMLAnchorElement;
    const snapshot = view.store.snapshot()!;
    view.store.publish({ ...snapshot, facilityReports: snapshot.facilityReports.map(report =>
      report.guid === 'report-1' ? { ...report, facilityReportType: 'overview' } : report) });
    const analysisReport = { kind: 'facility-report' as const, guid: 'report-0', accountGuid: 'account-a', facilityGuid: reportFacility.guid, name: 'Report 00' };
    const overviewReport = { ...analysisReport, guid: 'report-1', name: 'Report 01' };
    const resolve = (finding: ReturnType<typeof makeFinding>) => resolveReportStatusItem(presentFinding(finding), view.store.snapshot());
    const analysisFindings = [
      resolve(makeFinding('report.analysis.invalid', 'error', 'readiness', analysisReport)),
      resolve(makeFinding('report.configuration.invalid', 'error', 'configuration', analysisReport, { reasons: ['missingReportYear'] }))
    ];
    const dateFinding = resolve(makeFinding('report.dates.invalid', 'error', 'configuration', overviewReport, { reasons: ['invalidDateRange'] }));
    const unavailableReason = 'Report date settings are pending migration.';
    view.findingItems.set([...analysisFindings, dateFinding]);
    try {
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      await detail.selectOptions('table'); await settle(view.fixture);
      expect(names()[0]).toBe('Saved account report');
      expect(rows()[0].textContent).toContain('2024');
      const sort = table.getByRole('button', { name: 'Report', exact: true }).element() as HTMLButtonElement;
      sort.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
      expect(names()[0]).toBe('Report 00');
      expect(rows()[0].textContent).toContain('Setup incomplete');
      for (const finding of analysisFindings) {
        expect(rows()[0].textContent).toContain(finding.title);
        expect(rows()[0].textContent).toContain(finding.description);
        await expect.element(table.getByRole('link', { name: new RegExp('^' + finding.actionLabel + ' for Report 00') })).toBeVisible();
      }
      await expect.element(table.getByText(unavailableReason, { exact: true })).toBeVisible();
      expect(actionTops()).toHaveLength(3);
      expect(new Set(actionTops()).size).toBe(1);
      await table.getByRole('button', { name: /^Delete report: Report 00/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete report?', exact: true });
      await expect.element(dialog.getByText('Report 00', { exact: true })).toBeVisible();
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();

      const size = page.getByRole('combobox', { name: 'Items per page', exact: true });
      await size.selectOptions(size.getByRole('option', { name: '12', exact: true })); await settle(view.fixture);
      expect(rows()).toHaveLength(12);
      await page.getByRole('button', { name: 'Select reports', exact: true }).click();
      await table.getByRole('checkbox', { name: /^Select Report 00/ }).click();
      const pagination = page.getByRole('navigation', { name: 'Inventory pages' });
      await pagination.getByRole('button', { name: 'Next', exact: true }).click();
      await expect.element(page.getByRole('group', { name: 'Report selection actions' }).getByRole('status')).toHaveTextContent('1 selected');
      expect(names()).toEqual(['Report 12', 'Report 13', 'Saved account report']);
      await page.getByRole('button', { name: 'Cancel selection', exact: true }).click();

      await page.viewport(720, 850);
      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      const print = view.root.querySelector<HTMLElement>('.inventory-table-print')!;
      expect(getComputedStyle(print).display).toBe('block');
      expect(print.querySelectorAll('tbody tr')).toHaveLength(15);
      expect(print.querySelector('tbody th')?.textContent?.trim()).toBe('Report 00');
      for (const finding of analysisFindings) expect(print.textContent).toContain(finding.description);
      expect(print.textContent).toContain(unavailableReason);
      expect(print.querySelector('a, input, button')).toBeNull();
      expect(print.scrollWidth).toBeLessThanOrEqual(print.clientWidth + 1);
      await client.send('Emulation.setEmulatedMedia', { media: '' });

      await page.viewport(390, 850);
      expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
      expect(new Set(actionTops()).size).toBe(1);
      const destination = accountLink().getAttribute('href');
      accountLink().focus(); await userEvent.keyboard('{Enter}');
      await vi.waitFor(() => expect(view.router.url).toBe(destination));
      TestBed.inject(Location).back();
      await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
      expect(names()).toEqual(['Report 12', 'Report 13', 'Saved account report']);
      await vi.waitFor(() => expect(document.activeElement).toBe(accountLink()));

      await table.getByRole('link', { name: 'Filter by facility ' + reportFacility.name, exact: true }).first().click();
      await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl + '?facility=' + reportFacility.guid));
      await expect.element(table.getByRole('link', { name: 'Saved account report', exact: true })).not.toBeInTheDocument();
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      view.fixture.destroy();
      await page.viewport(1280, 900);
    }
  });

  it('presents combined single-facility formats through a guarded workbench and browser Back', async () => {
    const view = setup(2);
    view.store.publish({ ...view.store.snapshot()!, account: { ...view.store.account()!, isSingleFacilityCompany: true } });
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    expect(view.dashboard().filteredEntries()).toHaveLength(3);
    expect(view.root.querySelector('[formControlName="scope"]')).toBeNull();
    expect(view.root.querySelector('.portfolio-tile__header-owner')).toBeNull();
    expect(view.root.textContent).toContain('Account format'); expect(view.root.textContent).toContain('Facility format');
    const link = view.root.querySelector<HTMLAnchorElement>('a[href*="account/account-a/reports/workbench"]')!;
    expect(link).not.toBeNull(); link.click(); await settle(view.fixture);
    expect(view.root.textContent).toContain('Account format');
    // The resource breadcrumb is an ancestor; it does not repeat account/facility identity.
    expect(view.root.querySelector('[aria-label="Breadcrumb"]')?.textContent ?? view.root.querySelector('nav')?.textContent).toContain('Reports');
    TestBed.inject(Location).back(); await settle(view.fixture);
    expect(view.router.url).toBe(dashboardUrl);
    expect(view.dashboard().filteredEntries()).toHaveLength(3);
    view.fixture.destroy();
  });
  it('filters the unified Reports inventory when a card facility header is selected', async () => {
    const view = setup(3); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const link = view.root.querySelector<HTMLAnchorElement>('.portfolio-tile__header-owner')!;
    const facilityGuid = new URL(link.href).searchParams.get('facility')!;
    expect(facilityGuid).toBeTruthy(); link.click(); await settle(view.fixture);
    expect(view.router.url).toBe(`${dashboardUrl}?facility=${facilityGuid}`);
    expect(view.dashboard().filteredEntries().length).toBeGreaterThan(0);
    expect(view.dashboard().filteredEntries().every(entry => entry.scope === 'facility' && entry.facilityGuid === facilityGuid)).toBe(true);
    view.fixture.destroy();
  });
  let database: IndexedDbTestHarness | undefined;
  afterEach(async () => { await database?.destroy(); database = undefined; });

  it('keeps checked reports across pages and limits Select all to the filtered facility inventory', async () => {
    await page.viewport(1280, 900);
    const view = setup(30);
    const toggle = page.getByRole('button', { name: 'Select reports', exact: true });
    const selectAll = page.getByRole('button', { name: 'Select all', exact: true });
    const actions = page.getByRole('group', { name: 'Report selection actions' });
    const firstReport = page.getByRole('checkbox', { name: /Select account report: Saved account report/ });
    try {
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      await toggle.click();
      await firstReport.click();
      const pagination = page.getByRole('navigation', { name: 'Inventory pages' });
      await pagination.getByRole('button', { name: 'Next', exact: true }).click();
      await expect.element(actions.getByRole('status')).toHaveTextContent('1 selected');
      await selectAll.click();
      await expect.element(actions.getByRole('status')).toHaveTextContent('31 selected');
      await pagination.getByRole('button', { name: 'Previous', exact: true }).click();
      await expect.element(firstReport).toBeChecked();

      const search = page.getByRole('searchbox', { name: 'Find report, owner, type, analysis, or period' });
      await search.fill('Report 0');
      await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
      await toggle.click();
      await selectAll.click();
      await expect.element(actions.getByRole('status')).toHaveTextContent('10 selected');
      await page.getByRole('button', { name: 'Delete selected', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete selected reports?' });
      await expect.element(dialog.getByText('Report 00', { exact: true })).toBeVisible();
      expect(dialog.query()?.textContent).not.toContain('Saved account report');
      await userEvent.keyboard('{Escape}');
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(page.getByRole('button', { name: 'Delete selected', exact: true })).toHaveFocus();
      await expect.element(actions.getByRole('status')).toHaveTextContent('10 selected');

      const facilityUrl = `${dashboardUrl}?facility=${reportFacility.guid}`;
      expect(await view.router.navigateByUrl(facilityUrl)).toBe(true);
      await expect.element(toggle).toHaveAttribute('aria-pressed', 'false');
      await search.fill('');
      await toggle.click();
      await selectAll.click();
      await expect.element(actions.getByRole('status')).toHaveTextContent('30 selected');
      await page.getByRole('button', { name: 'Cancel selection', exact: true }).click();
      await expect.element(actions).not.toBeInTheDocument();
      await expect.element(toggle).toHaveFocus();
    } finally { view.fixture.destroy(); }
  });

  it.each(['unchanged', 'changed after review', 'publication failed'] as const)(
    'deletes reviewed account and facility reports atomically: %s', async scenario => {
      await page.viewport(1280, 900);
      const snapshot = accountReportSnapshot(true);
      const [accountReport] = snapshot.accountReports;
      const facilityReport = reportFixture({ guid: accountReport.guid, name: 'Saved facility report', analysisItemId: snapshot.facilityAnalyses[0].guid });
      const untouched = reportFixture({ id: 11, guid: 'keep', name: 'Keep this copy' });
      const reports = [facilityReport, untouched];
      const meter = { ...getNewIdbUtilityMeter(reportFacility.guid, snapshot.account.guid, true, 'MMBtu'), id: 1 };
      const reading = { ...getNewIdbUtilityMeterData(meter, []), id: 1 };
      const db = database = await IndexedDbTestHarness.create('report-bulk-delete');
      await db.seed({
        accounts: [snapshot.account], facilities: snapshot.facilities,
        accountReports: [{ ...accountReport }], facilityReports: reports.map(report => ({ ...report })),
        analysisItems: snapshot.facilityAnalyses.map(analysis => ({ ...analysis })),
        accountAnalysisItems: snapshot.accountAnalyses.map(analysis => ({ ...analysis })),
        utilityMeter: [meter], utilityMeterData: [reading]
      });
      const store = new AccountWorkspaceStore();
      store.publish({ ...snapshot, facilityReports: reports, meters: [meter], meterData: [reading] });
      const access = new IndexedDbAccessService(db.dbService);
      const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: db.databaseName } });
      const handler = new ReportCommandHandler(new FacilityReportsDbService(db.dbService, access), new AccountReportDbService(db.dbService, access), store, transactions);
      const persist = vi.spyOn(handler, 'deleteReviewedReportsAtomic');
      const reloadActiveWorkspace = vi.fn(async (committed = false) => {
        store.beginLoad(false);
        const [accountReports, facilityReports] = await Promise.all([
          firstValueFrom(db.dbService.getAll<typeof accountReport>('accountReports')),
          firstValueFrom(db.dbService.getAll<typeof facilityReport>('facilityReports'))
        ]);
        const refreshed = { ...snapshot, accountReports, facilityReports, meters: [meter], meterData: [reading] };
        if (committed) store.publishCommitted(refreshed, {});
        else store.publish(refreshed);
        return 'published' as const;
      });
      if (scenario === 'publication failed') reloadActiveWorkspace.mockRejectedValueOnce(new Error('Reload interrupted'));
      TestBed.resetTestingModule();
      const view = setup(0, false, store, [
        { provide: AccountWorkspaceService, useValue: { reloadActiveWorkspace } }, { provide: ReportCommandHandler, useValue: handler }
      ]);
      try {
        await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
        await page.getByRole('searchbox').fill('Saved');
        await page.getByRole('button', { name: 'Select reports', exact: true }).click();
        await page.getByRole('button', { name: 'Select all', exact: true }).click();
        await page.getByRole('button', { name: 'Delete selected', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Delete selected reports?' });
        await expect.element(dialog.getByText(/account report · Account A/)).toBeVisible();
        await expect.element(dialog.getByText(/facility report · Facility A/)).toBeVisible();
        expect(await view.router.navigateByUrl(`${dashboardUrl}?facility=${reportFacility.guid}`)).toBe(false);

        const includeEnergySection = !facilityReport.dataOverviewReportSettings.includeEnergySection;
        if (scenario === 'changed after review') {
          await transactions.runTransaction(['facilityReports'], 'readwrite', tx => tx.put('facilityReports', {
            ...facilityReport, dataOverviewReportSettings: { ...facilityReport.dataOverviewReportSettings, includeEnergySection }
          }));
        }
        await dialog.getByRole('button', { name: 'Delete selected', exact: true }).click();

        if (scenario === 'changed after review') {
          await expect.element(page.getByRole('alert')).toHaveTextContent('No reports were deleted. The inventory was refreshed.');
          expect(reloadActiveWorkspace.mock.calls).toEqual([[false]]);
          expect(store.facilityReports()[0].dataOverviewReportSettings.includeEnergySection).toBe(includeEnergySection);
          expect((await db.getAll('accountReports')).map(report => report.guid)).toEqual([accountReport.guid]);
          expect((await db.getAll('facilityReports')).map(report => report.guid)).toEqual([facilityReport.guid, untouched.guid]);
        } else {
          if (scenario === 'publication failed') {
            const refresh = page.getByRole('dialog', { name: 'Refresh reports' });
            await expect.element(refresh).toHaveTextContent('The reports were deleted.');
            expect(refresh.query()?.querySelectorAll('button')).toHaveLength(1);
            expect(view.root.querySelector('button.v1-modal-backdrop')).toBeNull();
            await userEvent.keyboard('{Escape}');
            await expect.element(refresh).toBeVisible();
            expect(await db.getAll('accountReports')).toEqual([]);
            await refresh.getByRole('button', { name: 'Retry refresh' }).click();
          }
          await expect.element(page.getByRole('heading', { name: 'No reports match these filters' })).toBeVisible();
          expect(store.accountReports()).toEqual([]);
          expect((await db.getAll('facilityReports')).map(report => report.guid)).toEqual([untouched.guid]);
          expect(await db.getAll('accountReports')).toEqual([]);
          expect(reloadActiveWorkspace.mock.calls).toEqual(scenario === 'publication failed' ? [[true], [true]] : [[true]]);
        }
        expect(persist).toHaveBeenCalledOnce();
        expect(await db.getAll('analysisItems')).toEqual(snapshot.facilityAnalyses);
        expect(await db.getAll('accountAnalysisItems')).toEqual(snapshot.accountAnalyses);
        expect(await db.getAll('utilityMeterData')).toEqual([reading]);
        await expect.element(page.getByRole('group', { name: 'Report selection actions' })).not.toBeInTheDocument();
      } finally { view.fixture.destroy(); }
    }
  );

  it.each(['account', 'facility'] as const)('creates a durable %s report through cards and reopens it', async scope => {
    await page.viewport(1280, 900);
    const snapshot = accountReportSnapshot();
    snapshot.facilities.push({ ...snapshot.facilities[0], id: 3, guid: 'facility-b', name: 'Second facility' });
    database = await IndexedDbTestHarness.create(`report-wizard-${scope}`);
    await database.seed({ accounts: [{ ...snapshot.account }], facilities: snapshot.facilities.map(item => ({ ...item })),
      accountReports: snapshot.accountReports.map(item => ({ ...item })), facilityReports: snapshot.facilityReports.map(item => ({ ...item })) });
    const store = new AccountWorkspaceStore(); store.publish(snapshot);
    const access = new IndexedDbAccessService(database.dbService);
    const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: database.databaseName } });
    const handler = new ReportCommandHandler(new FacilityReportsDbService(database.dbService, access), new AccountReportDbService(database.dbService, access), store, transactions);
    const boundary = new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService);
    TestBed.resetTestingModule();
    const view = setup(0, false, store, [{ provide: WorkspaceCommandBoundary, useValue: boundary },
      { provide: ReportCommandHandler, useValue: handler }, { provide: AccountReportActionsService, useClass: AccountReportActionsService },
      { provide: FacilityReportActionsService, useClass: FacilityReportActionsService }]);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await page.getByRole('button', { name: 'Add report', exact: true }).click(); await settle(view.fixture);
    expect(document.activeElement?.textContent).toBe('Report scope');
    await page.getByRole('button', { name: scope === 'account' ? 'Account Report' : 'Facility Report', exact: true }).click(); await settle(view.fixture);
    if (scope === 'facility') {
      await page.getByRole('button', { name: 'Second facility', exact: true }).click(); await settle(view.fixture);
    }
    expect(document.activeElement?.textContent).toBe('Report type');
    await page.getByRole('button', { name: 'Data Overview Preview pending', exact: true }).click(); await settle(view.fixture);
    expect((document.activeElement as HTMLElement)?.id).toBe('report-name');
    await page.getByRole('textbox', { name: 'Report name', exact: false }).fill('Created through cards');
    await page.getByRole('button', { name: 'Create report', exact: true }).click();
    await vi.waitFor(() => expect(view.router.url).toContain('/workbench/')); await settle(view.fixture);
    const created = scope === 'account' ? store.accountReports().find(item => item.name === 'Created through cards')!
      : store.facilityReports().find(item => item.name === 'Created through cards')!;
    expect(created).toBeDefined(); expect(created.accountId).toBe('account-a');
    if (scope === 'facility') expect('facilityId' in created && created.facilityId).toBe('facility-b');
    const url = view.router.url;
    expect(url).toBe(`/v1/workspace/${scope === 'account' ? 'account/account-a' : 'facility/facility-b'}/reports/workbench/${created.guid}/setup`);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await view.router.navigateByUrl(url); await settle(view.fixture);
    expect(view.root.querySelector<HTMLInputElement>(scope === 'account' ? '#account-report-name' : '#report-workbench-name')!.value).toBe('Created through cards');
    view.fixture.destroy();
    await database.reopen();
    const records = await database.getAll(scope === 'account' ? 'accountReports' : 'facilityReports');
    expect(records.find(item => item.guid === created.guid)?.name).toBe('Created through cards');
  });

  it('keeps square choices keyboard accessible and selections pinned in narrow themed panels', async () => {
    const view = setup(1); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.store.publish({ ...view.store.snapshot()!, facilities: [{ ...view.store.facilities()[0], name: 'A facility with a deliberately long name for checking wrapping in narrow windows' }] });
    for (const name of ['--v1-rail-width', '--v1-section-nav-width', '--v1-support-panel-width']) view.root.style.setProperty(name, '0px');
    await page.getByRole('button', { name: 'Add report', exact: true }).click(); await settle(view.fixture);
    const squares = [...view.root.querySelectorAll<HTMLElement>('.report-choices--scope .report-choice')];
    expect(squares).toHaveLength(2);
    for (const square of squares) expect(square.getBoundingClientRect().width).toBeCloseTo(square.getBoundingClientRect().height, 0);
    expect(view.root.textContent).not.toContain('Continue');
    await userEvent.keyboard('{Tab}{Tab}{Enter}'); await settle(view.fixture);
    expect(view.dashboard().lifecycle.form.controls.scope.value).toBe('facility');
    expect(view.dashboard().lifecycle.step()).toBe('type');
    expect(document.activeElement?.textContent).toBe('Report type');
    for (const [width, classes] of [[1280, ''], [760, 'v1-theme-dark'], [390, 'v1-theme-dark v1-contrast-strong']] as const) {
      await page.viewport(width, 800); view.root.className = `v1-root ${classes}`; await settle(view.fixture);
      const panel = view.root.querySelector<HTMLElement>('.v1-workspace-slideout')!;
      const body = panel.querySelector<HTMLElement>('.v1-workspace-slideout__body')!;
      expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
      const card = panel.querySelector<HTMLElement>('.report-choice')!;
      expect(textContrast(card.querySelector<HTMLElement>('strong')!, card)).toBeGreaterThanOrEqual(4.5);
      expect(panel.querySelector<HTMLElement>('.v1-workspace-slideout__footer')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(800);
      const pinned = panel.querySelector<HTMLElement>('.report-selections')!;
      const initialTop = pinned.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight; await settle(view.fixture);
      expect(pinned.getBoundingClientRect().top).toBeCloseTo(initialTop, 0);
      expect(getComputedStyle(pinned).position).toBe('sticky');
      expect(getComputedStyle(panel.querySelector('.report-choices')!).gridTemplateColumns.split(' ')).toHaveLength(2);
      body.scrollTop = 0; await settle(view.fixture);
    }
    await page.getByRole('button', { name: 'Analysis', exact: true }).click(); await settle(view.fixture);
    expect((document.activeElement as HTMLElement).id).toBe('report-name');
    await page.getByRole('button', { name: 'Change Facility Report', exact: true }).click(); await settle(view.fixture);
    await page.getByRole('button', { name: 'Account Report', exact: true }).click(); await settle(view.fixture);
    expect(view.root.querySelector('.report-selections')!.textContent).not.toContain('Facility Report');
    expect(view.root.querySelector('#report-name')).toBeNull();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await settle(view.fixture);
    expect(page.getByRole('dialog', { name: 'Discard report edits?', exact: true }).element().textContent).toContain('Discard report edits?');
    await page.getByRole('button', { name: 'Discard edits', exact: true }).click(); await settle(view.fixture);
    await expect.element(page.getByRole('button', { name: 'Add report', exact: true })).toHaveFocus();
    view.fixture.destroy(); await page.viewport(1280, 900);
  });
  it('confirms deletion from invalid Setup, returns to Reports, and preserves other reports and source analyses in IndexedDB', async () => {
    await page.viewport(1200, 900);
    const snapshot = accountReportSnapshot();
    snapshot.accountReports.push({ ...snapshot.accountReports[0], id: 41, guid: 'other-report', name: 'Other report' });
    database = await IndexedDbTestHarness.create('report-setup-delete');
    await database.seed({ accounts: [{ ...snapshot.account }], facilities: snapshot.facilities.map(item => ({ ...item })),
      accountReports: snapshot.accountReports.map(item => ({ ...item })),
      analysisItems: snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: snapshot.accountAnalyses.map(item => ({ ...item })) });
    const store = new AccountWorkspaceStore(); store.publish(snapshot);
    const access = new IndexedDbAccessService(database.dbService);
    const transactions = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: database.databaseName } });
    const handler = new ReportCommandHandler(new FacilityReportsDbService(database.dbService, access), new AccountReportDbService(database.dbService, access), store, transactions);
    const boundary = new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService);
    TestBed.resetTestingModule();
    const view = setup(0, false, store, [{ provide: WorkspaceCommandBoundary, useValue: boundary },
      { provide: ReportCommandHandler, useValue: handler }, { provide: AccountReportActionsService, useClass: AccountReportActionsService }]);
    const update = vi.spyOn(TestBed.inject(AccountReportActionsService), 'updateSetup');
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    await page.getByRole('textbox', { name: /^Name/ }).fill('');
    await page.getByRole('button', { name: 'Delete report', exact: true }).click(); await settle(view.fixture);
    expect(page.getByRole('dialog').element().textContent).toContain('Saved account report');
    await userEvent.keyboard('{Escape}'); await settle(view.fixture);
    expect(view.root.querySelector('[role="dialog"]')).toBeNull();
    expect(await database.getAll('accountReports')).toHaveLength(2);
    expect(view.root.querySelector<HTMLInputElement>('#account-report-name')?.value).toBe('');
    await page.getByRole('button', { name: 'Delete report', exact: true }).click(); await settle(view.fixture);
    await page.getByRole('dialog').getByRole('button', { name: 'Delete report', exact: true }).click();
    await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
    expect((await database.getAll('accountReports')).map(item => item.guid)).toEqual(['other-report']);
    expect(await database.getAll('analysisItems')).toHaveLength(1); expect(await database.getAll('accountAnalysisItems')).toHaveLength(1);
    expect(view.store.accountReports().map(item => item.guid)).toEqual(['other-report']);
    expect(update).not.toHaveBeenCalled();
    view.fixture.destroy();
  });
  it.each([false, true])('opens an unselected analysis from report inspection and returns without changing the report for a single facility: %s', async single => {
    await page.viewport(1200, 900);
    const view = setup(1), snapshot = accountReportSnapshot(single);
    snapshot.facilityAnalyses[0].groups = [{ ...getNewAnalysisGroup('group', []), analysisType: 'absoluteEnergyConsumption' }];
    if (single) snapshot.facilityAnalyses.push({ ...snapshot.facilityAnalyses[0], id: 21, guid: 'other-analysis', name: 'Another analysis' });
    else snapshot.accountAnalyses.push({ ...snapshot.accountAnalyses[0], id: 31, guid: 'other-analysis', name: 'Another analysis' });
    if (single) snapshot.facilityReports = [...snapshot.facilityReports, reportFixture({ guid: 'linked-report', facilityReportType: 'costSavings', analysisItemId: 'other-analysis', name: 'Facility savings report' })];
    else snapshot.accountReports.push({ ...snapshot.accountReports[0], id: 42, guid: 'linked-report', name: 'Annual plant report', reportType: 'betterPlants',
      betterPlantsReportSetup: { ...snapshot.accountReports[0].betterPlantsReportSetup, analysisItemId: 'other-analysis' } });
    view.store.publish(snapshot);
    view.findingItems.set([presentFinding(single
      ? makeFinding('analysis-group.model.invalid', 'warning', 'quality', { kind: 'analysis-group', guid: 'other-analysis:group', accountGuid: 'account-a', facilityGuid: 'facility-a', name: 'Group' })
      : makeFinding('account-analysis.children.warning', 'warning', 'quality', { kind: 'account-analysis', guid: 'other-analysis', accountGuid: 'account-a', name: 'Another analysis' }))]);
    const reportUrl = '/v1/workspace/account/account-a/reports/workbench/account-report/setup';
    await view.router.navigateByUrl(reportUrl); await settle(view.fixture);
    const before = structuredClone(view.store.snapshot());
    await page.getByRole('button', { name: 'Hide facts' }).click();
    await page.getByRole('button', { name: 'Inspect Another analysis' }).click();
    expect(view.root.querySelector('[role="dialog"]')?.textContent).toContain('Select for report');
    expect(view.root.querySelector('[role="dialog"] footer button')?.textContent).toContain('Select for report');
    const summary = view.root.querySelector<HTMLElement>('[role="dialog"] [aria-label="Analysis status"]')!;
    expect(summary.textContent).toContain(view.findingItems()[0].description);
    expect(view.root.querySelectorAll('[role="dialog"] [aria-label="Analysis validation findings"] li')).toHaveLength(1);
    expect(view.root.querySelector('[role="dialog"] app-analysis-linked-items')?.textContent).toContain(single ? 'Cost Savings · Facility report' : 'Better Plants · Account report');
    for (const dark of [false, true]) {
      view.root.classList.toggle('v1-theme-dark', dark);
      view.root.classList.add('v1-contrast-strong');
      for (const width of [390, 1200]) {
        await page.viewport(width, 900);
        const dialog = view.root.querySelector<HTMLElement>('[role="dialog"]')!;
        expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
        const tableFrame = dialog.querySelector<HTMLElement>('.v1-table-shell');
        if (tableFrame) {
          expect(tableFrame.scrollWidth).toBeLessThanOrEqual(tableFrame.clientWidth + 1);
          expect(getComputedStyle(tableFrame).borderTopStyle).toBe('solid');
          expect(parseFloat(getComputedStyle(tableFrame).borderTopWidth)).toBeGreaterThanOrEqual(1);
          for (const heading of dialog.querySelectorAll<HTMLElement>('.analysis-details-section > h3')) {
            expect(parseInt(getComputedStyle(heading).fontWeight, 10)).toBeGreaterThanOrEqual(700);
            expect(getComputedStyle(heading).marginBottom).toBe('0px');
          }
          if (width === 1200) expect(getComputedStyle(tableFrame.querySelector('td')!).verticalAlign).toBe('middle');
        }
      }
    }
    view.root.classList.remove('v1-theme-dark');
    await page.getByRole('button', { name: 'Go To Analysis', exact: true }).click(); await settle(view.fixture);
    expect(view.router.url).toContain(single ? '/facility/facility-a/analysis/workbench/other-analysis/setup' : '/account/account-a/analysis/workbench/other-analysis/setup');
    expect(view.router.url).toContain('returnReportGuid=account-report');
    await page.getByRole('button', { name: 'Return to Report', exact: true }).click(); await settle(view.fixture);
    expect(view.router.url).toBe(reportUrl);
    expect(view.root.querySelector('.report-analysis-card input:checked')?.closest('label')?.textContent).toContain('Energy analysis');
    expect(view.store.snapshot()).toEqual(before);
    expect(view.accountActions.updateSetup).not.toHaveBeenCalled();
    expect(TestBed.inject(SingleFacilityAnalysisPairService).ensurePairs).not.toHaveBeenCalled();
    view.fixture.destroy();
  });
  it('opens a linked single-facility analysis through its saved pair and keeps browser Forward read-only', async () => {
    const view = setup(1, true), snapshot = accountReportSnapshot(true); snapshot.accountAnalyses[0].name = 'Stale pair metadata'; view.store.publish(snapshot);
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    const before = structuredClone(view.store.snapshot());
    const status = TestBed.inject(WorkspaceStatusService);
    const item = presentFinding(makeFinding('report.analysis.warning', 'warning', 'quality', {
      kind: 'account-report', guid: 'account-report', name: 'Saved account report', accountGuid: 'account-a'
    }));
    const url = '/v1/workspace/facility/facility-a/analysis/workbench/facility-analysis/setup';
    status.navigateTo(item); await vi.waitFor(() => expect(view.router.url).toBe(url)); await settle(view.fixture);
    TestBed.inject(Location).back(); await vi.waitFor(() => expect(view.router.url).toContain('/reports/workbench/account-report/setup')); await settle(view.fixture);
    TestBed.inject(Location).forward(); await vi.waitFor(() => expect(view.router.url).toBe(url)); await settle(view.fixture);
    expect(TestBed.inject(SingleFacilityAnalysisPairService).ensurePairs).not.toHaveBeenCalled();
    expect(view.store.snapshot()).toEqual(before); expect(view.accountActions.updateSetup).not.toHaveBeenCalled(); view.fixture.destroy();
  });
  it.each(['account', 'facility'] as const)('opens a %s finding from saved data and restores browse state without navigation writes', async scope => {
    await page.viewport(1200, 900);
    const snapshot = accountReportSnapshot(false);
    snapshot.accountReports = Array.from({ length: 30 }, (_, index) => ({ ...snapshot.accountReports[0], id: 500 + index, guid: `account-report-${index}`, name: '', reportYear: undefined }));
    snapshot.facilityReports = Array.from({ length: 30 }, (_, index) => reportFixture({ id: 100 + index, guid: `facility-report-${index}`, name: '' }));
    const store = new AccountWorkspaceStore(); store.publish(snapshot, { facility: snapshot.facilities[0] });
    database = await IndexedDbTestHarness.create('report-status-navigation');
    await database.seed({ accounts: [{ ...snapshot.account }], facilities: snapshot.facilities.map(item => ({ ...item })),
      accountReports: snapshot.accountReports.map(item => ({ ...item })), facilityReports: snapshot.facilityReports.map(item => ({ ...item })),
      analysisItems: snapshot.facilityAnalyses.map(item => ({ ...item })), accountAnalysisItems: snapshot.accountAnalyses.map(item => ({ ...item })) });
    const access = new IndexedDbAccessService(database.dbService);
    const transaction = new IndexedDbTransactionService(indexedDB, { default: { ...dbConfig, name: database.databaseName } });
    const handler = new ReportCommandHandler(new FacilityReportsDbService(database.dbService, access), new AccountReportDbService(database.dbService, access), store, transaction);
    const boundary = new WorkspaceCommandBoundary(store, {} as AccountWorkspaceService);
    const writing = vi.spyOn(transaction, 'runTransaction');
    // The database harness instantiates its own TestBed before the routed UI is configured.
    TestBed.resetTestingModule();
    const view = setup(0, true, store, [
      { provide: WorkspaceCommandBoundary, useValue: boundary }, { provide: ReportCommandHandler, useValue: handler },
      { provide: AccountReportActionsService, useClass: AccountReportActionsService }, { provide: FacilityReportActionsService, useClass: FacilityReportActionsService }
    ]);
    const accountNames = vi.spyOn(TestBed.inject(AccountReportActionsService), 'updateName');
    const accountSetup = vi.spyOn(TestBed.inject(AccountReportActionsService), 'updateSetup');
    const facilityNames = vi.spyOn(TestBed.inject(FacilityReportActionsService), 'updateName');
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.dashboard().filtersForm.patchValue({ scope, status: 'error', sort: 'name' }); await settle(view.fixture);
    view.dashboard().inventory.selectPage(1); await settle(view.fixture);
    const entry = view.dashboard().inventory.visibleTiles()[0];
    view.dashboard().inventory.setTileDetail({ guid: entry.guid, level: 'detailed' }); await settle(view.fixture);
    const actionLabel = 'Review setup';
    const action = [...view.root.querySelectorAll<HTMLAnchorElement>('.portfolio-inventory app-report-snapshot a')].find(link => link.textContent === actionLabel)!;
    expect(action.textContent).toContain(actionLabel); action.focus(); view.root.scrollTop = 160;
    let scroll = 0;
    view.router.events.pipe(filter(event => event instanceof NavigationStart), take(1)).subscribe(() => { scroll = view.root.scrollTop; });
    await userEvent.keyboard('{Enter}'); await settle(view.fixture);
    expect(scroll).toBeGreaterThan(0);
    expect(view.router.url).toContain(scope === 'account' ? '/account/account-a/reports/workbench/' : '/facility/facility-a/reports/workbench/');
    expect(view.root.querySelector<HTMLInputElement>(scope === 'account' ? '#account-report-name' : '#report-workbench-name')?.value).toBe('');
    expect(view.root.textContent).toContain(scope === 'facility' ? 'Reporting period' : 'Included content');
    view.coverage.next({ state: 'evaluating', meters: [] });
    TestBed.inject(Location).back(); await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
    expect(view.dashboard().browseReady()).toBe(false);
    view.coverage.next({ state: 'ready', accountGuid: 'account-a', inputFingerprint: 'reports-status', meters: [] }); await settle(view.fixture);
    expect(view.dashboard().filtersForm.controls.scope.value).toBe(scope); expect(view.dashboard().inventory.page()).toBe(1);
    expect(view.dashboard().inventory.overrides()[entry.guid]).toBe('detailed');
    await vi.waitFor(() => { expect((document.activeElement as HTMLElement)?.dataset['browseId']).toBe(entry.guid); expect(view.root.scrollTop).toBeCloseTo(scroll, 0); });
    expect(accountNames).not.toHaveBeenCalled(); expect(accountSetup).not.toHaveBeenCalled(); expect(facilityNames).not.toHaveBeenCalled(); expect(writing).not.toHaveBeenCalled();
    expect(store.selectedFacility()?.guid).toBe('facility-a');
    for (const dark of [false, true]) {
      view.root.className = `v1-root v1-palette-blueprint${dark ? ' v1-theme-dark' : ''} v1-contrast-strong`; await settle(view.fixture);
      const link = view.root.querySelector<HTMLElement>('.portfolio-inventory app-report-snapshot a')!;
      expect(textContrast(link, link.closest<HTMLElement>('.portfolio-tile')!)).toBeGreaterThanOrEqual(4.5);
      for (const width of [1024, 640, 390]) {
        await page.viewport(width, 800); await settle(view.fixture);
        const edge = view.root.getBoundingClientRect().right;
        const overflow = [...view.root.querySelectorAll<HTMLElement>('*')].filter(element => element.getBoundingClientRect().right > edge + 1)
          .map(element => `${element.tagName}.${element.className}: ${element.getBoundingClientRect().right}`).slice(0, 16);
        expect(view.root.scrollWidth, overflow.join('\n')).toBeLessThanOrEqual(view.root.clientWidth + 1);
      }
    }
    view.fixture.destroy();
    await database.reopen();
    expect(await database.getAll('accountReports')).toEqual(snapshot.accountReports);
    expect(await database.getAll('facilityReports')).toEqual(snapshot.facilityReports);
    expect(await database.getAll('accountAnalysisItems')).toEqual(snapshot.accountAnalyses);
  });
  it('protects status navigation during invalid, pending and failed account-report saves', async () => {
    const view = setup(1, true); const saved = view.store.snapshot()!;
    view.store.publish({ ...saved, accountReports: [...saved.accountReports, { ...saved.accountReports[0], guid: 'second-report', id: 50, name: 'Second report' }] });
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    const status = TestBed.inject(WorkspaceStatusService);
    const destination = status.items().find(item => item.entity.guid === 'second-report' && item.code === 'report.analysis.invalid')!;
    await page.getByRole('textbox', { name: /^Name/ }).fill(' '); await settle(view.fixture);
    let completed = firstValueFrom(view.router.events.pipe(filter(event => event instanceof NavigationCancel)));
    status.navigateTo(destination); await completed; expect(view.router.url).toContain('/account-report/setup');
    await page.getByRole('textbox', { name: /^Name/ }).fill('Saved after waiting');
    let release!: () => void;
    const persist = view.accountActions.updateSetup.getMockImplementation()!;
    view.accountActions.updateSetup.mockImplementationOnce((guid, changes) => new Promise(resolve => { release = async () => resolve(await persist(guid, changes)); }));
    const ended = firstValueFrom(view.router.events.pipe(filter(event => event instanceof NavigationEnd)));
    status.navigateTo(destination); await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    expect(view.router.url).toContain('/account-report/setup'); release(); await ended; await settle(view.fixture);
    expect(view.router.url).toContain('/second-report/setup'); expect(view.store.accountReports()[0].name).toBe('Saved after waiting');
    await page.getByRole('textbox', { name: /^Name/ }).fill('Failed draft');
    view.accountActions.updateSetup.mockRejectedValueOnce(new Error('Save failed'));
    const first = status.items().find(item => item.entity.guid === 'account-report' && item.code === 'report.analysis.invalid')!;
    completed = firstValueFrom(view.router.events.pipe(filter(event => event instanceof NavigationCancel)));
    status.navigateTo(first); await completed; await settle(view.fixture);
    expect(view.router.url).toContain('/second-report/setup'); expect(view.root.querySelector<HTMLInputElement>('#account-report-name')!.value).toBe('Failed draft');
    expect(view.root.textContent).toContain('Save failed'); view.fixture.destroy();
  });
  it.each(['account', 'facility'] as const)('restores filters, page, detail, scroll and focus after a %s report drill-in and delayed browser Back', async scope => {
    await page.viewport(1200, 900);
    const view = setup();
    if (scope === 'account') { const saved = view.store.snapshot()!; view.store.publish({ ...saved, accountReports: Array.from({ length: 30 }, (_, index) => ({ ...saved.accountReports[0], guid: `account-report-${index}`, name: `Account report ${String(index).padStart(2, '0')}` })) }); }
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.dashboard().filtersForm.patchValue({ scope, status: 'ready' }); await settle(view.fixture);
    view.dashboard().inventory.selectPage(1); await settle(view.fixture);
    const entry = view.dashboard().inventory.visibleTiles()[0];
    view.dashboard().inventory.setTileDetail({ guid: entry.guid, level: 'detailed' }); await settle(view.fixture);
    const target = view.root.querySelector<HTMLAnchorElement>('.portfolio-inventory .portfolio-tile__name')!;
    target.focus(); view.root.scrollTop = 160; const scroll = view.root.scrollTop;
    target.click(); await settle(view.fixture); expect(view.router.url).toContain(scope === 'facility' ? '/facility/facility-a/reports/workbench/' : '/account/account-a/reports/workbench/');
    view.status.set('evaluating');
    TestBed.inject(Location).back(); await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
    expect(view.dashboard().filtersForm.controls.status.value).toBe('ready');
    expect(view.dashboard().filteredEntries()).toHaveLength(0);
    expect(view.dashboard().inventory.page()).toBe(1);
    expect(view.dashboard().browseReady()).toBe(false);
    view.status.set('ready'); await settle(view.fixture);
    expect(view.dashboard().filtersForm.controls.scope.value).toBe(scope); expect(view.dashboard().inventory.page()).toBe(1);
    expect(view.dashboard().inventory.overrides()[entry.guid]).toBe('detailed');
    await vi.waitFor(() => {
      expect((document.activeElement as HTMLElement)?.dataset['browseId']).toBe(entry.guid);
      expect(view.root.scrollTop).toBeCloseTo(Math.min(scroll, view.root.scrollHeight - view.root.clientHeight), 0);
    });
    view.fixture.destroy();
  });
  it('blocks invalid account-report changes across same-component links and browser history until discarded', async () => {
    const view = setup(1); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    await page.getByRole('textbox', { name: /^Name/ }).fill(' '); await settle(view.fixture);
    expect(await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/missing/setup')).toBe(false);
    TestBed.inject(Location).back(); await settle(view.fixture); expect(view.router.url).toContain('/account-report/setup');
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click(); await settle(view.fixture);
    expect(view.root.querySelector('[role="dialog"]')).not.toBeNull();
    await page.getByRole('button', { name: 'Discard edits', exact: true }).click(); await settle(view.fixture);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    expect(view.accountActions.updateSetup).not.toHaveBeenCalled(); view.fixture.destroy();
  });
  it('edits common setup, keeps account reports accessible for single facilities, and fits practical themed windows', async () => {
    await page.viewport(1200, 900);
    const view = setup(1), snapshot = accountReportSnapshot(true);
    snapshot.accountReports[0].reportType = 'performance';
    snapshot.accountReports[0].performanceReportSetup.analysisItemId = snapshot.accountAnalyses[0].guid;
    view.store.publish(snapshot);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    expect(view.root.querySelector('#account-report-analysis input:checked')?.closest('label')?.textContent).toContain('Energy analysis');
    await page.getByRole('textbox', { name: /^Name/ }).fill('A long account report name that remains readable in a narrow window');
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/report'); await settle(view.fixture);
    expect(view.accountActions.updateSetup).toHaveBeenCalledExactlyOnceWith('account-report', { name: 'A long account report name that remains readable in a narrow window' });
    expect(view.root.querySelector('app-performance-preview')).not.toBeNull();
    expect(view.root.textContent).not.toContain('Report content pending');
    for (const palette of PORTFOLIO_PALETTES) for (const dark of [false, true]) {
      view.root.className = `v1-root v1-palette-${palette}${dark ? ' v1-theme-dark' : ''} v1-contrast-strong`;
      await settle(view.fixture);
      for (const width of [1024, 640, 390]) {
        await page.viewport(width, 800); await settle(view.fixture);
        expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
      }
    }
    await page.getByRole('link', { name: 'Back', exact: true }).click(); await settle(view.fixture);
    await page.getByRole('link', { name: 'Back', exact: true }).click(); await settle(view.fixture);
    const name = view.root.querySelector<HTMLInputElement>('#account-report-name')!; name.focus(); await userEvent.keyboard('{Tab}');
    expect(document.activeElement?.id).toBe('performance-report-year');
    await userEvent.keyboard('{Tab}');
    const baselineFilter = view.root.querySelector('#account-report-analysis-baseline');
    if (document.activeElement !== baselineFilter) {
      expect(document.activeElement?.textContent).toContain('Retry reporting years');
      await userEvent.keyboard('{Tab}');
    }
    expect(document.activeElement?.id).toBe('account-report-analysis-baseline');
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(view.root.querySelector('#account-report-analysis input:checked'));
    view.fixture.destroy();
  });
  it('filters report analysis cards by type and baseline year without saving or replacing a hidden selection', async () => {
    await page.viewport(1200, 900);
    const view = setup(1), snapshot = accountReportSnapshot();
    snapshot.accountAnalyses.push({ ...snapshot.accountAnalyses[0], id: 31, guid: 'water-analysis', name: 'Water analysis', analysisCategory: 'water', baselineYear: 2020 });
    view.store.publish(snapshot);
    await view.router.navigateByUrl('/v1/workspace/account/account-a/reports/workbench/account-report/setup'); await settle(view.fixture);
    await page.getByRole('button', { name: 'Hide facts', exact: true }).click(); await settle(view.fixture);
    const heading = view.root.querySelector<HTMLElement>('#account-report-analysis-title')!.getBoundingClientRect();
    const filters = view.root.querySelector<HTMLElement>('.report-analysis-filters')!.getBoundingClientRect();
    expect(filters.left).toBeGreaterThanOrEqual(heading.left);
    expect(filters.right).toBeLessThanOrEqual(heading.right);
    expect(filters.top).toBeGreaterThanOrEqual(heading.bottom);
    expect(view.root.querySelector('.report-analysis-filters app-ui-icon[name="filter"]')).not.toBeNull();
    const names = () => [...view.root.querySelectorAll('.report-analysis-card:not(.report-analysis-card--empty) strong')].map(item => item.textContent);
    await page.getByRole('combobox', { name: 'Type', exact: true }).selectOptions('water'); await settle(view.fixture);
    expect(names()).toEqual(['Water analysis']);
    const baseline = view.root.querySelector<HTMLSelectElement>('#account-report-analysis-baseline')!;
    await page.getByRole('combobox', { name: 'Baseline year', exact: true }).selectOptions([...baseline.options].find(option => option.textContent?.trim() === '2018')!.value);
    await settle(view.fixture);
    expect(names()).toEqual([]);
    expect(view.root.textContent).toContain('No analyses match these filters');
    expect(view.root.textContent).toContain('Selected analysis: Energy analysis');
    for (const dark of [false, true]) {
      view.root.className = `v1-root v1-palette-blueprint${dark ? ' v1-theme-dark' : ''}`;
      for (const width of [1024, 640, 390]) {
        await page.viewport(width, 800); await settle(view.fixture);
        expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
      }
    }
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click(); await settle(view.fixture);
    expect(names()).toEqual(['Energy analysis', 'Water analysis']);
    expect(view.root.querySelector('#account-report-analysis input:checked')?.closest('label')?.textContent).toContain('Energy analysis');
    expect(view.store.accountReports()[0].analysisReportSetup.analysisItemId).toBe('account-analysis');
    expect(view.accountActions.updateSetup).not.toHaveBeenCalled();
    view.fixture.destroy();
  });
  it('matches Analysis insets and action placement, with flush scope headers and responsive themed cards', async () => {
    await page.viewport(1200, 900);
    const view = setup(1); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const host = view.root.querySelector<HTMLElement>('app-reports-inventory')!;
    const inset = parseFloat(getComputedStyle(host).paddingLeft); expect(inset).toBeGreaterThanOrEqual(16);
    const header = view.root.querySelector<HTMLElement>('.v1-inventory-page-header')!;
    const add = header.querySelector<HTMLButtonElement>('.v1-btn--action')!;
    expect(add.getBoundingClientRect().width).toBeLessThan(header.getBoundingClientRect().width / 2);
    expect(add.getBoundingClientRect().left).toBeGreaterThan(header.querySelector('h1')!.getBoundingClientRect().right);
    for (const level of ['simple', 'summary', 'detailed'] as const) {
      view.dashboard().inventory.detailControl.setValue(level); await settle(view.fixture);
      for (const tile of view.root.querySelectorAll<HTMLElement>('.portfolio-inventory .portfolio-tile')) {
        const bounds = tile.getBoundingClientRect(), scope = tile.querySelector<HTMLElement>('app-inventory-card-header')!.getBoundingClientRect();
        expect(scope.top).toBeCloseTo(bounds.top + parseFloat(getComputedStyle(tile).borderTopWidth), 0);
        expect(scope.left).toBeCloseTo(bounds.left + parseFloat(getComputedStyle(tile).borderLeftWidth), 0);
        expect(scope.right).toBeCloseTo(bounds.right - parseFloat(getComputedStyle(tile).borderRightWidth), 0);
        if (tile.dataset['reportScope'] === 'facility') expect(tile.textContent).not.toContain('Report content pending');
        else expect(tile.textContent).not.toContain('Report content pending');
        if (tile.dataset['reportScope'] === 'facility') {
          expect(tile.querySelector('app-inventory-card-header .portfolio-tile__owner')).not.toBeNull();
          expect(tile.querySelector('.portfolio-tile__ownership .portfolio-tile__owner')).toBeNull();
          expect(tile.querySelector('app-inventory-card-header .portfolio-tile__owner')).not.toBeNull();
        }
      }
    }
    for (const palette of PORTFOLIO_PALETTES) for (const dark of [false, true]) for (const contrast of [false, true]) {
      view.root.className = `v1-root v1-palette-${palette}${dark ? ' v1-theme-dark' : ''}${contrast ? ' v1-contrast-strong' : ''}`;
      await settle(view.fixture);
      for (const label of view.root.querySelectorAll<HTMLElement>('.portfolio-inventory app-inventory-card-header')) expect(textContrast(label)).toBeGreaterThanOrEqual(4.5);
    }
    for (const width of [1024, 640, 390]) {
      await page.viewport(width, 800); await settle(view.fixture);
      expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
      expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(header.getBoundingClientRect().right);
    }
    const menu = view.root.querySelector<HTMLButtonElement>('.portfolio-tile__menu-button')!; menu.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
    expect(document.querySelector('[role="menu"]')).not.toBeNull(); await userEvent.keyboard('{Escape}'); await settle(view.fixture);
    expect(document.activeElement).toBe(menu); view.fixture.destroy();
  });
});
