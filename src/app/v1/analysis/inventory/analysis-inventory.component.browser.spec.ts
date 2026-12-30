import { WorkspaceBottomSheetComponent } from '@app/v1/shared/workspace-bottom-sheet/workspace-bottom-sheet.component';
import { PortalModule } from '@angular/cdk/portal';
import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationCancel, Router, RouterLink, RouterOutlet, provideRouter } from '@angular/router';
import { Location } from '@angular/common';
import { filter, firstValueFrom } from 'rxjs';
import { cdp, page, userEvent } from 'vitest/browser';
import { LocalStorageService } from 'ngx-webstorage';
import { ApplicationLifecycleService } from '@app/application-lifecycle/application-lifecycle.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AnalysisDeletionPreview, AnalysisDeletionTarget } from '@data/account-workspace/analysis-deletion';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { presentFinding } from '@app/v1/status/status.catalog';
import { makeFinding, type StatusItem } from '@app/v1/status/status.models';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { inventoryScopeChangeGuard } from '@app/v1/shell/inventory-scope-change.guard';
import { inventoryLeaveGuard } from '@app/v1/shell/inventory-leave.guard';
import { flushPendingChangesGuard } from '@app/v1/shared/navigation/unsaved-changes.guard';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { NavigationMotionDirective } from '@app/v1/shared/navigation/navigation-motion/navigation-motion.directive';
import { FacilityAnalysisActionsService } from '@app/v1/analysis/facility/facility-analysis-actions.service';
import { PORTFOLIO_PALETTES, colorContrast, textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import { AnalysisInventoryComponent } from './analysis-inventory.component';
import { AnalysisInventoryWorkspaceService } from './analysis-inventory-workspace.service';
import { AccountAnalysisActionsService } from '../account/account-analysis-actions.service';
import { AnalysisBulkDeletionService } from '../deletion/analysis-bulk-deletion.service';
import { AnalysisInventoryResultsService } from './analysis-inventory-results.service';
import { accountEntry, facilityEntry, inventoryAccount, inventoryFacility, inventoryOutcome } from './analysis-inventory.testing';

const dashboardUrl = '/v1/workspace/account/account-a/analysis/dashboard';
@Component({ standalone: true, imports: [RouterOutlet, NavigationMotionDirective, PortalModule], template: '<main class="v1-root" style="height:600px;min-height:0;overflow:auto;width:100%"><div [attr.inert]="portal.workspaceBlocked() ? &quot;&quot; : null" [appNavigationMotion]="navigation.routeMotion()" [navigationMotionKey]="navigation.routeMotionKey()"><router-outlet/></div><ng-template [cdkPortalOutlet]="portal.activePortal()"/></main>' })
class AnalysisBrowserHost { readonly portal = inject(ModalPortalService); readonly navigation = inject(WorkspaceNavigationService); }
@Component({ standalone: true, imports: [RouterLink], template: '<h1>Facility analysis workbench</h1>@if (navigation.account(); as account) { <a [routerLink]="navigation.accountAnalysisRoute(account.guid)">Account Analysis</a> } @if (navigation.facility(); as facility) { <a [routerLink]="navigation.facilityInventoryLink(facility.guid, &quot;analysis&quot;).route" [queryParams]="navigation.facilityInventoryLink(facility.guid, &quot;analysis&quot;).queryParams">Facility Analysis</a> }' })
class FacilityDestination { readonly navigation = inject(WorkspaceNavigationService); }
@Component({ standalone: true, template: '<h1>Account analysis workbench</h1>' })
class AccountDestination {}
@Component({ selector: 'app-analysis-test-data-destination', standalone: true, template: '<h1>Data inventory</h1>' })
class DataDestination {}

function setup(count = 35) {
  const entries = signal([accountEntry(), accountEntry('water', 'water'), ...Array.from({ length: count }, (_, i) => facilityEntry(`Analysis ${String(i).padStart(2,'0')}`))]);
  const account = signal(inventoryAccount), facilities = signal([inventoryFacility(), inventoryFacility('facility-b')]);
  const selectedFacility = signal(facilities()[0]);
  const facilityActions = { categoryAvailable: (category: string, guid: string) => guid === 'facility-b' ? category === 'water' : category === 'energy', createAnalysis: vi.fn() };
  const accountActions = {
    categoryAvailable: () => true, createAnalysis: vi.fn(), copyAnalysis: vi.fn(), deleteAnalysis: vi.fn(),
    activeEligibility: vi.fn(() => ({ allowed: true })), setActiveAnalysis: vi.fn()
  };
  const blocker = signal('');
  const bulkDeletion = {
    review: vi.fn((accountGuid: string, targets: readonly AnalysisDeletionTarget[]): AnalysisDeletionPreview[] =>
      targets.map((target, i) => ({ ...target, accountGuid, recordId: i + 1, analysisName: target.analysisGuid,
        ownerName: target.scope === 'account' ? account().name : facilities()[0].name, clearsActiveSelection: i === 0,
        linkedAccountAnalyses: [], pairedAccountAnalysisGuids: [], blockedReason: i === 0 ? blocker() : '' }))),
    delete: vi.fn<AnalysisBulkDeletionService['delete']>(),
    recoverPublication: vi.fn<AnalysisBulkDeletionService['recoverPublication']>()
  };
  const status = signal('ready');
  const statusItems = signal<StatusItem[]>([]);
  const categories = signal<readonly ('energy' | 'water')[]>(['energy', 'water']);
  const results = { states: signal(Object.fromEntries(entries().map(entry => [entry.key, inventoryOutcome()]))), setDemand: vi.fn() };
  const canEnter = signal(true), canLeave = signal(true);
  TestBed.configureTestingModule({ imports: [AnalysisBrowserHost], providers: [provideRouter([
    { path: 'v1/workspace/account/:accountGuid', canActivateChild: [inventoryScopeChangeGuard], children: [
      { path: 'data/portfolio/meters', component: DataDestination, canDeactivate: [inventoryLeaveGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
      { path: 'analysis/dashboard', component: AnalysisInventoryComponent, canDeactivate: [inventoryLeaveGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' },
      { path: 'analysis/workbench/:analysisGuid/setup', component: AccountDestination, canActivate: [flushPendingChangesGuard] }
    ] },
    { path: 'v1/workspace/facility/:facilityGuid/analysis/workbench/:analysisGuid/setup', component: FacilityDestination, canActivate: [() => canEnter()], canDeactivate: [() => canLeave()] }
  ]),
    { provide: AccountWorkspaceStore, useValue: { account, facilities, selectedFacility, status, hasPending: () => false } },
    { provide: AccountWorkspaceService, useValue: {} }, { provide: ApplicationLifecycleService, useValue: { usableAccounts: () => [inventoryAccount] } },
    { provide: WorkspaceStatusService, useValue: { state: status, items: signal([]) } },
    { provide: AnalysisInventoryWorkspaceService, useValue: { account, entries, categories, facilities, workspaceState: status, workspaceError: signal(undefined), statusState: status, canWrite: signal(true), hasPending: signal(false), meterGroups: signal([]), statusItems, facilityInputs: signal({ meterGroups: [], meters: [], meterData: [], predictorData: [] }), facilityAnalyses: signal([]) } },
    { provide: AccountAnalysisActionsService, useValue: accountActions },
    { provide: FacilityAnalysisActionsService, useValue: facilityActions },
    { provide: AnalysisBulkDeletionService, useValue: bulkDeletion },
    { provide: LocalStorageService, useValue: { retrieve: () => null, store: vi.fn() } }
  ] }).overrideComponent(AnalysisInventoryComponent, { set: { providers: [{ provide: AnalysisInventoryResultsService, useValue: results }] } });
  const fixture = TestBed.createComponent(AnalysisBrowserHost); fixture.detectChanges();
  const router = TestBed.inject(Router); router.setUpLocationChangeListener();
  const host = () => fixture.debugElement.query(By.directive(AnalysisInventoryComponent)).componentInstance as AnalysisInventoryComponent;
  return { fixture, entries, categories, results, router, host, canEnter, canLeave, selectedFacility, accountActions, facilityActions,
    bulkDeletion, blocker, status, statusItems, root: fixture.nativeElement.querySelector('main') as HTMLElement };
}
async function settle(fixture: ReturnType<typeof setup>['fixture']): Promise<void> {
  fixture.detectChanges(); await fixture.whenStable();
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  fixture.detectChanges();
}

describe('account Analysis inventory browser journeys', () => {
  it('restores focus after a confirmed table action removes its opener', async () => {
    const view = setup(3);
    view.accountActions.setActiveAnalysis.mockImplementation(async (guid: string) => {
      view.entries.update(entries => entries.map(entry => entry.scope === 'account' && entry.card.analysis.guid === guid
        ? { ...entry, card: { ...entry.card, isActiveForReporting: true } } : entry));
    });
    view.accountActions.deleteAnalysis.mockImplementation(async (guid: string) => {
      view.entries.update(entries => entries.filter(entry => entry.key !== `account:${guid}`));
    });
    const row = () => view.root.querySelector<HTMLTableRowElement>('tr:has(a[data-browse-id="account:water"][data-browse-control="name"])');
    try {
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      await page.getByRole('combobox', { name: 'Detail level', exact: true }).selectOptions('table'); await settle(view.fixture);
      row()!.querySelector<HTMLButtonElement>('[data-browse-control="action-active"]')!.focus();
      await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      const activate = page.getByRole('dialog', { name: 'Set active for reporting?', exact: true });
      await activate.getByRole('button', { name: 'Set active', exact: true }).click(); await settle(view.fixture);
      expect(view.accountActions.setActiveAnalysis).toHaveBeenCalledWith('water');
      expect(row()!.querySelector('[data-browse-control="action-active"]')).toBeNull();
      await vi.waitFor(() => expect(document.activeElement).toBe(row()!.querySelector('th a')));

      row()!.querySelector<HTMLButtonElement>('[data-browse-control="action-delete"]')!.focus();
      await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      const deletion = page.getByRole('dialog', { name: 'Delete analysis?', exact: true });
      await deletion.getByRole('button', { name: 'Delete analysis', exact: true }).click(); await settle(view.fixture);
      expect(view.accountActions.deleteAnalysis).toHaveBeenCalledWith('water');
      expect(row()).toBeNull();
      await vi.waitFor(() => expect(document.activeElement).toBe(view.root.querySelector('#v1-account-analysis-title')));
    } finally {
      view.fixture.destroy();
    }
  });

  it('sorts, compares, selects, prints, and restores the Analysis table', async () => {
    await page.viewport(1440, 850);
    const view = setup(26);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    const rows = () => [...view.root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    const names = () => rows().map(row => row.querySelector('th')?.textContent?.trim());
    const rowLink = () => rows()[0].querySelector<HTMLAnchorElement>('th a')!;
    const actionTops = () => [...rows()[0].querySelectorAll('.analysis-table-actions button')].map(button => button.getBoundingClientRect().top);
    try {
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      await page.getByRole('combobox', { name: 'Detail level', exact: true }).selectOptions('table'); await settle(view.fixture);
      const table = page.getByRole('region', { name: 'Analysis table', exact: true });
      expect(names()[0]).toBe('account-energy');
      expect(actionTops()).toHaveLength(4);
      expect(new Set(actionTops()).size).toBe(1);
      const sort = table.getByRole('button', { name: 'Analysis', exact: true }).element() as HTMLButtonElement;
      sort.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      await userEvent.keyboard(' '); await settle(view.fixture);
      expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('descending');
      expect(names()[0]).toBe('water');
      expect(actionTops()).toHaveLength(5);
      expect(new Set(actionTops()).size).toBe(1);

      const size = page.getByRole('combobox', { name: 'Items per page', exact: true });
      await size.selectOptions(size.getByRole('option', { name: '12', exact: true })); await settle(view.fixture);
      expect(rows()).toHaveLength(12);
      expect(view.host().resultDemand()).toEqual([]);
      await page.getByRole('button', { name: 'Select analyses', exact: true }).click(); await settle(view.fixture);
      const firstCheckbox = rows()[0].querySelector<HTMLInputElement>('input')!;
      firstCheckbox.focus(); await userEvent.keyboard(' '); await settle(view.fixture);
      await page.getByRole('button', { name: 'Next', exact: true }).click(); await settle(view.fixture);
      const pageTwo = names();
      expect(view.host().selected()).toEqual(['account:water']);
      await page.getByRole('button', { name: 'Cancel selection', exact: true }).click(); await settle(view.fixture);

      const compare = rows()[0].querySelector<HTMLButtonElement>('[data-browse-control="action-compare"]')!;
      compare.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      const comparedKey = rowLink().dataset['browseId'];
      expect(view.host().comparison.selection().first).toBe(comparedKey);
      expect(view.host().resultDemand().map(entry => entry.key)).toEqual([comparedKey]);
      await page.getByRole('button', { name: 'Close comparison', exact: true }).click(); await settle(view.fixture);
      await vi.waitFor(() => {
        view.fixture.detectChanges();
        expect(document.activeElement).toBe(compare);
      });
      expect(view.host().resultDemand()).toEqual([]);

      await page.viewport(720, 850);
      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      const print = view.root.querySelector<HTMLElement>('.inventory-table-print')!;
      expect(getComputedStyle(print).display).toBe('block');
      expect(print.querySelectorAll('tbody tr')).toHaveLength(28);
      expect(print.querySelector('tbody th')?.textContent?.trim()).toBe('water');
      expect(print.textContent).toContain('Exploratory');
      expect(print.querySelector('a, input, button')).toBeNull();
      expect(print.scrollWidth).toBeLessThanOrEqual(print.clientWidth + 1);
      await client.send('Emulation.setEmulatedMedia', { media: '' });

      await page.viewport(390, 850);
      expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
      expect(new Set(actionTops()).size).toBe(1);
      const destination = rowLink().getAttribute('href');
      rowLink().focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
      expect(view.router.url).toBe(destination);
      TestBed.inject(Location).back();
      await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
      expect(names()).toEqual(pageTwo);
      await vi.waitFor(() => expect(document.activeElement).toBe(rowLink()));
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      view.fixture.destroy();
      await page.viewport(1200, 900);
    }
  });

  it('selects across pages and clears selection when filters or facility scope change', async () => {
    await page.viewport(1200, 900);
    const view = setup(26);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const toggle = page.getByRole('button', { name: 'Select analyses', exact: true });
    await toggle.click(); await settle(view.fixture);
    expect(toggle.element().getAttribute('aria-pressed')).toBe('true');
    const checkbox = page.getByRole('checkbox', { name: 'Select account analysis: account-energy', exact: true });
    (checkbox.element() as HTMLInputElement).focus();
    await userEvent.keyboard(' '); await settle(view.fixture);
    const actions = page.getByRole('group', { name: 'Analysis selection actions' });
    expect(actions.element().textContent).toContain('1 selected');
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await settle(view.fixture);
    expect(actions.element().textContent).toContain('1 selected');
    await actions.getByRole('button', { name: 'Select all', exact: true }).click(); await settle(view.fixture);
    expect(actions.element().textContent).toContain('28 selected');
    expect(view.root.querySelectorAll('input.portfolio-tile__selection:checked')).toHaveLength(4);
    await page.getByRole('button', { name: 'Previous', exact: true }).click(); await settle(view.fixture);
    expect(checkbox.element()).toMatchObject({ checked: true });

    await page.getByRole('combobox', { name: 'Analysis level' }).selectOptions('facility'); await settle(view.fixture);
    expect(toggle.element().getAttribute('aria-pressed')).toBe('false');
    expect(view.root.querySelector('input.portfolio-tile__selection')).toBeNull();
    await toggle.click(); await settle(view.fixture);
    await actions.getByRole('button', { name: 'Select all', exact: true }).click(); await settle(view.fixture);
    expect(actions.element().textContent).toContain('26 selected');
    await view.router.navigateByUrl(`${dashboardUrl}?facility=facility-a`); await settle(view.fixture);
    expect(toggle.element().getAttribute('aria-pressed')).toBe('false');
    expect(view.root.querySelector('input.portfolio-tile__selection')).toBeNull();

    await toggle.click(); await settle(view.fixture);
    await actions.getByRole('button', { name: 'Select all', exact: true }).click(); await settle(view.fixture);
    await actions.getByRole('button', { name: 'Delete selected', exact: true }).click(); await settle(view.fixture);
    let publish!: () => void;
    view.bulkDeletion.delete.mockImplementation(async () => {
      view.status.set('loading');
      await new Promise<void>(resolve => { publish = resolve; });
      view.entries.update(entries => entries.filter(entry => entry.scope === 'account'));
      view.status.set('ready');
    });
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Delete selected', exact: true }).click(); view.fixture.detectChanges();
    expect(dialog.element().getAttribute('aria-labelledby')).toBe('analysis-bulk-delete-title');
    expect(dialog.getByRole('button', { name: 'Delete selected', exact: true }).element()).toMatchObject({ disabled: true });
    publish(); await settle(view.fixture);
    expect(view.root.querySelector('[role="dialog"]')).toBeNull();
    expect(toggle.element()).toMatchObject({ disabled: true });
    expect(document.activeElement).toBe(view.root.querySelector('#v1-account-analysis-title'));
    view.fixture.destroy();
  });

  it('reviews mixed owners, blocks protected batches, and retries publication without deleting twice', async () => {
    await page.viewport(390, 800);
    const view = setup(1);
    const message = 'Remove this analysis from 1 linked account report(s) before deleting it.';
    view.blocker.set(message);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const toggle = page.getByRole('button', { name: 'Select analyses', exact: true });
    await toggle.click(); await settle(view.fixture);
    const actions = page.getByRole('group', { name: 'Analysis selection actions' });
    await actions.getByRole('button', { name: 'Select all', exact: true }).click(); await settle(view.fixture);
    const openReview = actions.getByRole('button', { name: 'Delete selected', exact: true });
    await openReview.click(); await settle(view.fixture);
    const dialog = page.getByRole('dialog');
    expect(dialog.element().textContent).toContain('account analysis · Portfolio A');
    expect(dialog.element().textContent).toContain('facility analysis · Riverbend Plant');
    expect(dialog.element().textContent).toContain(message);
    expect(dialog.getByRole('button', { name: 'Delete selected', exact: true }).element()).toMatchObject({ disabled: true });
    await userEvent.keyboard('{Escape}'); await settle(view.fixture);
    expect(view.bulkDeletion.delete).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(openReview.element());

    view.blocker.set('');
    view.bulkDeletion.delete.mockRejectedValueOnce(new WorkspaceWriteError('persistence-failed', 'Publication failed', undefined, true));
    view.bulkDeletion.recoverPublication.mockImplementation(async () => view.entries.set([accountEntry('survivor')]));
    await openReview.click(); await settle(view.fixture);
    await dialog.getByRole('button', { name: 'Delete selected', exact: true }).click(); await settle(view.fixture);
    expect(view.bulkDeletion.review).toHaveBeenLastCalledWith('account-a', expect.arrayContaining([
      { scope: 'account', analysisGuid: 'account-energy' },
      { scope: 'account', analysisGuid: 'water' },
      { scope: 'facility', analysisGuid: 'Analysis 00', facilityGuid: 'facility-a' }
    ]));
    expect(dialog.element().textContent).toContain('The analyses were deleted.');
    await dialog.getByRole('button', { name: 'Retry refresh', exact: true }).click(); await settle(view.fixture);
    expect(view.bulkDeletion.delete).toHaveBeenCalledOnce();
    expect(view.bulkDeletion.recoverPublication).toHaveBeenCalledWith('account-a');
    expect(view.root.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(toggle.element());
    expect(toggle.element().getAttribute('aria-pressed')).toBe('false');
    view.fixture.destroy();
  });

  it.each(['create', 'copy', 'delete'] as const)('retains the actual Analysis inventory through Back and same-scope exits during deferred %s', async operation => {
    const view = setup(1);
    const dataUrl = '/v1/workspace/account/account-a/data/portfolio/meters';
    try {
      await view.router.navigateByUrl(dataUrl); await settle(view.fixture);
      await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
      const dashboard = view.host();
      const entry = view.entries()[0];
      const committed = { ...entry.card.analysis, guid: `committed-${operation}` };
      let complete!: (value?: unknown) => void;
      const action = operation === 'create' ? view.accountActions.createAnalysis
        : operation === 'copy' ? view.accountActions.copyAnalysis : view.accountActions.deleteAnalysis;
      action.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
      let work: Promise<void>;
      if (operation === 'create') {
        dashboard.openCreate();
        work = dashboard.create({ scope: 'account', category: 'energy', name: 'Portfolio energy', useFacilityReportingAnalyses: false });
      } else if (operation === 'copy') work = dashboard.copy(entry);
      else {
        dashboard.requestDelete(entry);
        work = dashboard.confirmDelete();
      }
      view.fixture.detectChanges();
      expect(action).toHaveBeenCalledOnce();
      expect(dashboard.saving()).toBe(true);

      const cancelled = firstValueFrom(view.router.events.pipe(filter(event => event instanceof NavigationCancel)));
      TestBed.inject(Location).back(); await cancelled; await settle(view.fixture);
      expect(view.router.url).toBe(dashboardUrl);
      expect(view.host()).toBe(dashboard);
      expect(await view.router.navigateByUrl(dataUrl)).toBe(false);
      expect(view.host()).toBe(dashboard);
      expect(dashboard.saving()).toBe(true);

      if (operation === 'delete') view.entries.update(entries => entries.filter(item => item.key !== entry.key));
      complete(operation === 'delete' ? undefined : committed);
      await work; await settle(view.fixture);
      if (operation === 'delete') {
        expect(view.router.url).toBe(dashboardUrl);
        expect(view.host()).toBe(dashboard);
        expect(dashboard.entries().some(item => item.key === entry.key)).toBe(false);
        expect(dashboard.saving()).toBe(false);
        expect(view.root.querySelector('[role="dialog"]')).toBeNull();
      } else {
        expect(view.router.url).toBe(`/v1/workspace/account/account-a/analysis/workbench/${committed.guid}/setup`);
        expect(view.root.textContent).toContain('Account analysis workbench');
      }
      expect(action).toHaveBeenCalledOnce();
    } finally { view.fixture.destroy(); }
  });
  it('filters the unified Analysis inventory when a card facility header is selected', async () => {
    const view = setup(3); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const link = view.root.querySelector<HTMLAnchorElement>('.portfolio-tile__header-owner')!;
    const facilityGuid = new URL(link.href).searchParams.get('facility')!;
    expect(facilityGuid).toBeTruthy(); link.click(); await settle(view.fixture);
    expect(view.router.url).toBe(`${dashboardUrl}?facility=${facilityGuid}`);
    expect(view.host().filteredEntries().length).toBeGreaterThan(0);
    expect(view.host().filteredEntries().every(entry => entry.scope === 'facility' && entry.facility.guid === facilityGuid)).toBe(true);
    view.fixture.destroy();
  });
  afterEach(async () => { await (cdp() as any).send('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); });
  it('blocks scope changes during creation and opens the saved account analysis from All facilities', async () => {
    const view = setup(1);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    let complete!: (analysis: ReturnType<typeof accountEntry>['card']['analysis']) => void;
    view.accountActions.createAnalysis.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    await page.getByRole('button', { name: 'Add Analysis', exact: true }).click(); await settle(view.fixture);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Account Analysis', exact: true }).click(); await settle(view.fixture);
    await dialog.getByRole('button', { name: 'Energy Analysis', exact: true }).click(); await settle(view.fixture);
    await dialog.getByRole('textbox', { name: 'Analysis name' }).fill('Portfolio energy');
    await userEvent.keyboard('{Tab}');
    const reporting = dialog.getByRole('checkbox', { name: 'Use Facility Analysis Selected for Reporting' });
    await expect.element(reporting).toHaveFocus();
    const checkbox = reporting.element();
    const panel = dialog.element();
    const originalTheme = view.root.className;
    for (const palette of PORTFOLIO_PALETTES) for (const dark of [false, true]) {
      view.root.className = `v1-root v1-palette-${palette}${dark ? ' v1-theme-dark' : ''}`;
      const contrast = colorContrast(getComputedStyle(checkbox).borderTopColor, getComputedStyle(panel).backgroundColor);
      expect(contrast, `${palette}, dark=${dark}`).toBeGreaterThanOrEqual(3);
    }
    view.root.className = originalTheme;
    await userEvent.keyboard(' ');
    await expect.element(reporting).toBeChecked();
    await dialog.getByRole('button', { name: 'Create analysis', exact: true }).click();
    expect(await TestBed.inject(WorkspaceNavigationService).changeFacilityScope({ kind: 'facility', facilityGuid: 'facility-a' })).toBe(false);
    expect(view.router.url).toBe(dashboardUrl);
    complete({ ...accountEntry().card.analysis, guid: 'new-account-analysis' });
    await settle(view.fixture);
    expect(view.accountActions.createAnalysis).toHaveBeenCalledExactlyOnceWith('energy', 'Portfolio energy', true);
    expect(view.router.url).toBe('/v1/workspace/account/account-a/analysis/workbench/new-account-analysis/setup');
    expect(view.root.textContent).toContain('Account analysis workbench');
  });
  it('opens Compare from a card menu, focuses the second slot, preserves pair order, and clears on close', async () => {
    await page.viewport(1200, 900);
    const view = setup(4); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.host().filtersForm.controls.scope.setValue('facility'); await settle(view.fixture);
    const menu = view.root.querySelector<HTMLButtonElement>('.portfolio-tile__menu-button')!;
    const key = menu.dataset['browseId']!;
    menu.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
    await page.getByRole('menuitem', { name: 'Compare', exact: true }).click(); await settle(view.fixture);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    const dialog = document.querySelector<HTMLElement>('#analysis-comparison-sheet')!;
    expect(dialog).not.toBeNull();
    expect(getComputedStyle(dialog).animationDuration).toBe('0.38s');
    const first = dialog.querySelector<HTMLSelectElement>('[formControlName="first"]')!;
    const second = dialog.querySelector<HTMLSelectElement>('[formControlName="second"]')!;
    expect(first.value).toBe(key); expect(document.activeElement).toBe(second);
    expect(Array.from(first.options).some(option => option.value === 'account:account-energy')).toBe(true);
    const compatible = view.entries().find(entry => entry.scope === 'facility' && entry.key !== key)!.key;
    await page.getByRole('combobox', { name: 'Analysis 2', exact: true }).selectOptions(compatible); await settle(view.fixture);
    expect(view.host().comparisonGuids()).toEqual([key, compatible]);
    expect(dialog.textContent).toContain('Analysis setup'); expect(view.host().resultDemand().map(entry => entry.key)).toEqual(expect.arrayContaining([key, compatible]));
    await userEvent.keyboard('{Escape}'); await settle(view.fixture);
    await vi.waitFor(() => expect(document.querySelector('#analysis-comparison-sheet')).toBeNull());
    expect(view.host().comparisonGuids()).toEqual([]); expect(view.host().resultDemand()).toEqual([]); expect(document.activeElement).toBe(menu);
    view.entries.update(entries => [...entries, accountEntry('Another account analysis')]); await settle(view.fixture);
    await page.getByRole('button', { name: 'Compare', exact: true }).click(); await settle(view.fixture);
    expect(view.host().comparison.selection()).toEqual({ first: null, second: null });
    expect(document.activeElement?.getAttribute('formControlName')).toBe('first');
    await page.getByRole('combobox', { name: 'Analysis 1', exact: true }).selectOptions('account:Another account analysis'); await settle(view.fixture);
    await page.getByRole('combobox', { name: 'Analysis 2', exact: true }).selectOptions('account:account-energy'); await settle(view.fixture);
    expect(view.host().accountComparisonCards().map(card => card.analysis.guid)).toEqual(['Another account analysis', 'account-energy']);
    expect(document.querySelector('#analysis-comparison-sheet')?.textContent).toContain('Facility analysis selections');
    for (const classes of ['v1-root', 'v1-root v1-theme-dark', 'v1-root v1-theme-dark v1-contrast-strong']) {
      view.root.className = classes; await settle(view.fixture);
      const surface = document.querySelector<HTMLElement>('#analysis-comparison-sheet')!;
      expect(getComputedStyle(document.querySelector('.analysis-comparison-selectors label')!).color).toBe(getComputedStyle(surface).color);
      expect(textContrast(surface)).toBeGreaterThanOrEqual(4.5);
    }
    await (cdp() as any).send('Emulation.setEmulatedMedia', { media: 'print', features: [] }); await settle(view.fixture);
    expect(getComputedStyle(document.querySelector('.workspace-bottom-sheet-layer')!).display).toBe('none');
    await (cdp() as any).send('Emulation.setEmulatedMedia', { media: '', features: [] }); await settle(view.fixture);
    await page.getByRole('combobox', { name: 'Analysis 1', exact: true }).selectOptions(key); await settle(view.fixture);
    expect(view.host().comparison.selection().second).toBeNull();
    expect(document.querySelector('#analysis-comparison-sheet')?.textContent).toContain('was cleared');
    const sheet = view.fixture.debugElement.query(By.directive(WorkspaceBottomSheetComponent)).componentInstance as WorkspaceBottomSheetComponent;
    sheet.requestClose(); view.host().openComparison(); // A duplicate open during the closing animation must not create an orphan portal.
    await settle(view.fixture);
    await vi.waitFor(() => expect(view.host().comparison.opened()).toBe(false));
    expect(document.querySelector('#analysis-comparison-sheet')).toBeNull();
    view.fixture.destroy();
  });
  it('supports the facility action menu, narrow layouts, reduced motion, deleted selections, and backdrop dismissal', async () => {
    await page.viewport(390, 800);
    await (cdp() as any).send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const view = setup(3); await view.router.navigateByUrl(dashboardUrl + '?facility=facility-a'); await settle(view.fixture);
    const host = view.fixture.debugElement.query(By.directive(AnalysisInventoryComponent)).componentInstance as AnalysisInventoryComponent;
    const menu = view.root.querySelector<HTMLButtonElement>('button[aria-label^="Options for"]')!;
    await page.elementLocator(menu).click(); await settle(view.fixture);
    await page.getByRole('menuitem', { name: 'Compare', exact: true }).click(); await settle(view.fixture);
    let dialog = document.querySelector<HTMLElement>('#analysis-comparison-sheet')!;
    expect(getComputedStyle(dialog).animationName).toBe('none'); expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    const seeded = host.comparison.selection().first!;
    const second = host.comparison.secondOptions()[0].key;
    await page.getByRole('combobox', { name: 'Analysis 2', exact: true }).selectOptions(second); await settle(view.fixture);
    expect(host.comparison.selection()).toEqual({ first: seeded, second }); expect(dialog.textContent).toContain('Group modeling setup');
    view.entries.update(entries => entries.filter(entry => entry.key !== seeded)); await settle(view.fixture);
    expect(host.comparison.selection()).toEqual({ first: null, second }); expect(dialog.textContent).toContain('no longer available');
    await page.getByRole('button', { name: 'Dismiss comparison', exact: true }).click({ position: { x: 2, y: 2 } }); await settle(view.fixture);
    expect(host.comparison.opened()).toBe(false); expect(host.comparison.selection()).toEqual({ first: null, second: null });
    expect(document.activeElement?.getAttribute('aria-controls')).toBe('analysis-comparison-sheet');
    await page.getByRole('button', { name: 'Compare', exact: true }).click(); await settle(view.fixture);
    expect(host.comparison.selection()).toEqual({ first: null, second: null });
    await page.getByRole('button', { name: 'Close comparison', exact: true }).click(); await settle(view.fixture);
    expect(document.activeElement?.textContent).toContain('Compare'); view.fixture.destroy();
  });
  it('creates a named facility analysis through the staged account slideout', async () => {
    await page.viewport(390, 800);
    const view = setup(2); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await page.getByRole('button', { name: 'Add Analysis', exact: true }).click(); await settle(view.fixture);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Facility Analysis', exact: true }).click(); await settle(view.fixture);
    const facilityName = view.host().creationFacilities().find(facility => facility.guid === 'facility-b')!.name;
    await dialog.getByRole('searchbox', { name: 'Find facility' }).fill(facilityName);
    await dialog.getByRole('button', { name: facilityName, exact: true }).click(); await settle(view.fixture);
    await expect.element(dialog.getByRole('button', { name: 'Energy Analysis', exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Water Analysis', exact: true }).click(); await settle(view.fixture);
    const name = dialog.getByRole('textbox', { name: 'Analysis name' });
    await expect.element(name).toHaveFocus();
    const input = name.element() as HTMLInputElement;
    for (const dark of [true, false]) {
      view.root.classList.toggle('v1-theme-dark', dark);
      await name.fill('Plant water analysis');
      const style = getComputedStyle(input);
      expect(textContrast(input)).toBeGreaterThanOrEqual(4.5);
      expect(colorContrast(style.caretColor, style.backgroundColor)).toBeGreaterThanOrEqual(4.5);
      input.blur();
      expect(textContrast(input)).toBeGreaterThanOrEqual(4.5);
    }
    expect(view.selectedFacility().guid).toBe('facility-a');
    const panel = view.root.querySelector<HTMLElement>('.v1-workspace-slideout')!;
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    view.facilityActions.createAnalysis.mockResolvedValue({ accountId: 'account-a', facilityId: 'facility-b', guid: 'new-facility-analysis' });
    await dialog.getByRole('button', { name: 'Create analysis', exact: true }).click(); await settle(view.fixture);
    expect(view.facilityActions.createAnalysis).toHaveBeenCalledWith('water', 'facility-b', 'Plant water analysis');
    expect(view.router.url).toBe('/v1/workspace/facility/facility-b/analysis/workbench/new-facility-analysis/setup');
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-in');
    view.fixture.destroy();
  });
  it.each(['cancel', 'create'] as const)('clears the Home energy request after %s', async action => {
    const view = setup(0);
    const scopedUrl = dashboardUrl + '?facility=facility-a';
    const requestUrl = scopedUrl + '&createEnergyFor=facility-a';
    await view.router.navigateByUrl(requestUrl);
    await settle(view.fixture);
    const dialog = page.getByRole('dialog');
    expect(dialog.query()).toBeNull();

    view.statusItems.set([presentFinding(makeFinding('facility.analysis.energy.create', 'warning', 'readiness', {
      kind: 'facility', guid: 'facility-a', accountGuid: 'account-a', facilityGuid: 'facility-a', name: 'Facility A'
    }, { baselineYear: 2025 }))]);
    await settle(view.fixture);
    const name = dialog.getByRole('textbox', { name: 'Analysis name' });
    await expect.element(name).toHaveFocus();
    await expect.element(dialog.getByText('Energy Analysis', { exact: true })).toBeVisible();

    if (action === 'cancel') {
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await settle(view.fixture);
      expect(view.facilityActions.createAnalysis).not.toHaveBeenCalled();
    } else {
      view.facilityActions.createAnalysis.mockResolvedValue({ accountId: 'account-a', facilityId: 'facility-a', guid: 'first-energy' });
      await name.fill('First energy analysis');
      await dialog.getByRole('button', { name: 'Create analysis', exact: true }).click();
      await settle(view.fixture);
      expect(view.facilityActions.createAnalysis).toHaveBeenCalledExactlyOnceWith('energy', 'facility-a', 'First energy analysis', 2025);
      expect(view.router.url).toBe('/v1/workspace/facility/facility-a/analysis/workbench/first-energy/setup');
      TestBed.inject(Location).back();
      await vi.waitFor(() => expect(view.router.url).toBe(scopedUrl));
      await settle(view.fixture);
    }

    expect(view.router.url).toBe(scopedUrl);
    expect(dialog.query()).toBeNull();
    view.fixture.destroy();
  });
  it('drills into the owning workbench and restores filters, page, detail, scroll and focus on breadcrumb return and browser Back', async () => {
    await page.viewport(1200, 900);
    const view = setup(); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.host().filtersForm.controls.scope.setValue('facility'); await settle(view.fixture);
    view.host().inventory.selectPage(1); await settle(view.fixture);
    const id = view.host().inventory.visibleIds()[0];
    view.host().inventory.setTileDetail({ guid: id, level: 'detailed' }); await settle(view.fixture);
    const anchor = view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!;
    anchor.focus(); view.root.scrollTop = 300; const scroll = view.root.scrollTop;
    anchor.click(); await settle(view.fixture);
    expect(view.router.url).toContain('/facility/facility-a/analysis/workbench/');
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-in');
    const movingPage = view.root.querySelector('router-outlet + *')!;
    const animation = movingPage.getAnimations()[0];
    expect(animation.effect!.getTiming().duration).toBe(480);
    expect(view.root.getAnimations()).toHaveLength(0);
    const back = view.root.querySelector<HTMLAnchorElement>('a')!;
    view.canLeave.set(false); back.click(); await settle(view.fixture);
    expect(view.router.url).toContain('/facility/facility-a/analysis/workbench/');
    view.canLeave.set(true); back.click(); await settle(view.fixture);
    await vi.waitFor(() => {
      expect(view.host().filters().scope).toBe('facility'); expect(view.host().inventory.page()).toBe(1);
      expect(view.host().inventory.overrides()[id]).toBe('detailed'); expect(view.root.scrollTop).toBeCloseTo(scroll, 0);
      expect((document.activeElement as HTMLElement).dataset['browseId']).toBe(id);
    });
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-out');
    view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!.click(); await settle(view.fixture);
    TestBed.inject(Location).back(); await settle(view.fixture);
    await vi.waitFor(() => expect(view.router.url).toBe(dashboardUrl)); await settle(view.fixture);
    expect(view.host().inventory.page()).toBe(1);
  });
  it('keeps a canceled drill-in on the dashboard and falls back to its heading after deletion while away', async () => {
    await page.viewport(1200, 900);
    const view = setup(); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    const id = 'facility:Analysis 00';
    view.canEnter.set(false);
    const link = () => view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!;
    link().focus(); link().click(); await settle(view.fixture); expect(view.router.url).toBe(dashboardUrl);
    view.canEnter.set(true); link().click(); await settle(view.fixture);
    view.entries.update(entries => entries.filter(entry => entry.key !== id));
    view.root.querySelector<HTMLAnchorElement>('a')!.click(); await settle(view.fixture);
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).id).toBe('v1-account-analysis-title'));
    view.fixture.destroy();
  });
  it('returns to the originating card after asynchronous results settle and the CSS grid renders', async () => {
    await page.viewport(1200, 900);
    const view = setup(); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    view.host().filtersForm.controls.scope.setValue('facility');
    view.host().inventory.detailControl.setValue('summary'); await settle(view.fixture);
    view.host().inventory.selectPage(1); await settle(view.fixture);
    const id = view.host().inventory.visibleIds().at(-1)!;
    const link = view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!;
    link.focus(); view.root.scrollTop = view.root.scrollHeight;
    link.click(); await settle(view.fixture);
    const ready = view.results.states();
    view.results.states.set(Object.fromEntries(Object.keys(ready).map(key => [key, { state: 'loading', message: 'Calculating…' }])));
    view.root.querySelector<HTMLAnchorElement>('a')!.click(); await settle(view.fixture);
    expect(view.host().browseReady()).toBe(false);
    view.results.states.set(ready); await settle(view.fixture);
    await vi.waitFor(() => {
      expect(view.host().browseReady()).toBe(true);
      expect(view.host().inventory.page()).toBe(1);
      expect((document.activeElement as HTMLElement).dataset['browseId']).toBe(id);
      // Header collapse can change the maximum scroll offset; the originating card must remain in view.
      const restoredLink = view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!;
      const bounds = restoredLink.getBoundingClientRect();
      const toolbar = view.root.querySelector<HTMLElement>('.analysis-inventory__toolbar')!.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(toolbar.bottom);
      expect(bounds.bottom).toBeLessThanOrEqual(view.root.getBoundingClientRect().bottom);
    });
    view.fixture.destroy();
  });

  it('restores scoped inventory controls, originating-card visibility and focus on breadcrumb return and Back', async () => {
    await page.viewport(1200, 900);
    const view = setup(); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    await view.router.navigateByUrl(dashboardUrl + '?facility=facility-a'); await settle(view.fixture);
    const dashboard = () => view.fixture.debugElement.query(By.directive(AnalysisInventoryComponent)).componentInstance as AnalysisInventoryComponent;
    const facilityUrl = view.router.url;
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('none');
    expect(view.root.querySelector('h1')?.textContent).toContain('Analysis');
    expect(view.root.querySelector('app-inventory-card-header .portfolio-tile__owner')).not.toBeNull();
    dashboard().filtersForm.controls.search.setValue('Analysis'); await settle(view.fixture);
    dashboard().inventory.selectPage(1); dashboard().inventory.detailControl.setValue('summary'); await settle(view.fixture);
    const id = dashboard().inventory.visibleIds().at(-1)!;
    dashboard().inventory.setTileDetail({ guid: id, level: 'detailed' }); await settle(view.fixture);
    const origin = () => view.root.querySelector<HTMLAnchorElement>(`a.portfolio-tile__name[data-browse-id="${id}"]`)!;
    origin().focus(); origin().scrollIntoView({ block: 'center' });
    origin().click(); await settle(view.fixture);
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-in');
    view.root.querySelectorAll<HTMLAnchorElement>('a')[1].click(); await settle(view.fixture);
    await vi.waitFor(() => {
      expect(view.router.url).toBe(facilityUrl);
      expect(dashboard().filters().search).toBe('Analysis'); expect(dashboard().inventory.page()).toBe(1);
      expect(dashboard().inventory.overrides()[id]).toBe('detailed');
      expect((document.activeElement as HTMLElement).dataset['browseId']).toBe(id);
      const bounds = origin().getBoundingClientRect();
      expect(bounds.top).toBeGreaterThanOrEqual(view.root.querySelector('.analysis-inventory__toolbar')!.getBoundingClientRect().bottom);
      expect(bounds.bottom).toBeLessThanOrEqual(view.root.getBoundingClientRect().bottom);
    });
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-out');
    origin().click(); await settle(view.fixture); TestBed.inject(Location).back(); await settle(view.fixture);
    await vi.waitFor(() => expect(view.router.url).toBe(facilityUrl)); await settle(view.fixture);
    expect(dashboard().inventory.page()).toBe(1);
    await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    expect(view.router.url).toBe(dashboardUrl);
    view.fixture.destroy();
  });

  it('keeps canceled facility navigation in place and falls back to the dashboard heading after an origin is deleted', async () => {
    await page.viewport(1200, 900);
    const view = setup(3); await view.router.navigateByUrl(dashboardUrl + '?facility=facility-a'); await settle(view.fixture);
    const link = () => view.root.querySelector<HTMLAnchorElement>('a.portfolio-tile__name')!;
    const id = link().dataset['browseId'];
    view.canEnter.set(false); link().focus(); link().click(); await settle(view.fixture);
    expect(view.router.url).toContain('/analysis/dashboard');
    view.canEnter.set(true); link().click(); await settle(view.fixture);
    view.canLeave.set(false); view.root.querySelectorAll<HTMLAnchorElement>('a')[1].click(); await settle(view.fixture);
    expect(view.router.url).toContain('/analysis/workbench/');
    view.entries.update(entries => entries.filter(entry => entry.key !== id));
    view.canLeave.set(true); view.root.querySelectorAll<HTMLAnchorElement>('a')[1].click(); await settle(view.fixture);
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).id).toBe('v1-account-analysis-title'));
    expect(TestBed.inject(WorkspaceNavigationService).routeMotion()).toBe('drill-out');
    view.fixture.destroy();
  });

  it('supports all detail levels, themed scope labels, keyboard menus, narrow layouts and print', async () => {
    await page.viewport(1200, 900);
    const view = setup(4); await view.router.navigateByUrl(dashboardUrl); await settle(view.fixture);
    for (const level of ['simple', 'summary', 'detailed'] as const) {
      view.host().inventory.detailControl.setValue(level); await settle(view.fixture);
      expect(view.root.querySelectorAll(`.portfolio-inventory [data-detail="${level}"]`)).toHaveLength(6);
      for (const tile of view.root.querySelectorAll<HTMLElement>('.portfolio-inventory .portfolio-tile')) {
        expect(!!tile.querySelector('.portfolio-tile__context .portfolio-tile__analysis-modified')).toBe(level !== 'simple');
        if (level === 'detailed') {
          const heading = tile.querySelector<HTMLElement>('.analysis-snapshot__section-heading')!;
          const button = heading.querySelector<HTMLButtonElement>('button')!;
          expect(button.querySelector('app-ui-icon')?.getAttribute('name')).toBe('monocle');
          expect(button.getBoundingClientRect().height).toBeLessThanOrEqual(44);
          expect(tile.querySelector('.analysis-snapshot__usage')?.textContent).toContain('Used By');
          expect(tile.textContent).not.toContain('Configured');
        }
        const bounds = tile.getBoundingClientRect(), header = tile.querySelector<HTMLElement>('.portfolio-tile__analysis-scope')!.getBoundingClientRect();
        expect(header.top).toBeCloseTo(bounds.top + parseFloat(getComputedStyle(tile).borderTopWidth), 0);
        expect(header.left).toBeCloseTo(bounds.left + parseFloat(getComputedStyle(tile).borderLeftWidth), 0);
        expect(header.right).toBeCloseTo(bounds.right - parseFloat(getComputedStyle(tile).borderRightWidth), 0);
        const chip = tile.querySelector<HTMLElement>('.portfolio-tile__chip')!;
        const icon = chip.querySelector<HTMLElement>('app-ui-icon')!;
        expect(icon).not.toBeNull();
        expect(chip.textContent?.trim()).toMatch(/^(Energy|Water)$/);
        expect(Math.abs(icon.getBoundingClientRect().top + icon.getBoundingClientRect().height / 2 - (chip.getBoundingClientRect().top + chip.getBoundingClientRect().height / 2))).toBeLessThan(2);
      }
    }
    const pageHeader = view.root.querySelector<HTMLElement>('.analysis-inventory__header')!;
    const add = pageHeader.querySelector<HTMLButtonElement>('button')!;
    expect(add.getBoundingClientRect().width).toBeLessThan(pageHeader.getBoundingClientRect().width / 2);
    expect(getComputedStyle(view.root.querySelector('.analysis-inventory__sticky')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(view.root.textContent).not.toMatch(/\bReady\b/);
    for (const palette of PORTFOLIO_PALETTES) for (const dark of [false, true]) for (const contrast of [false, true]) {
      view.root.className = `v1-root v1-palette-${palette}${dark ? ' v1-theme-dark' : ''}${contrast ? ' v1-contrast-strong' : ''}`;
      await settle(view.fixture);
      for (const label of view.root.querySelectorAll<HTMLElement>('.portfolio-inventory .portfolio-tile__analysis-scope')) expect(textContrast(label), `${palette},dark=${dark}`).toBeGreaterThanOrEqual(4.5);
    }
    view.root.className = 'v1-root v1-theme-dark';
    const menu = view.root.querySelector<HTMLButtonElement>('.portfolio-tile__menu-button')!;
    menu.focus(); await userEvent.keyboard('{Enter}'); await settle(view.fixture);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await userEvent.keyboard('{Escape}'); await settle(view.fixture); expect(document.activeElement).toBe(menu);
    await page.viewport(390, 800); await settle(view.fixture);
    expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
    view.entries.update(entries => entries.filter(entry => entry.card.category === 'energy')); view.categories.set(['energy']);
    await settle(view.fixture);
    expect(view.root.querySelector('[formControlName="category"]')).toBeNull();
    expect(view.root.querySelector('.portfolio-tile__chip')).toBeNull();
    expect(view.root.scrollWidth).toBeLessThanOrEqual(view.root.clientWidth + 1);
    await (cdp() as any).send('Emulation.setEmulatedMedia', { media: 'print', features: [] }); await settle(view.fixture);
    expect(getComputedStyle(view.root.querySelector('.analysis-inventory__toolbar')!).display).toBe('none');
    expect(getComputedStyle(view.root.querySelector('.portfolio-inventory-print')!).display).not.toBe('none');
    view.fixture.destroy();
  });
});
