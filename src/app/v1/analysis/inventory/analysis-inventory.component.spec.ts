import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { LocalStorageService } from 'ngx-webstorage';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { makeFinding } from '@app/v1/status/status.models';
import { presentFinding } from '@app/v1/status/status.catalog';
import { FacilityAnalysisActionsService } from '@app/v1/analysis/facility/facility-analysis-actions.service';
import { AccountAnalysisActionsService } from '../account/account-analysis-actions.service';
import { AnalysisBulkDeletionService } from '../deletion/analysis-bulk-deletion.service';
import { AnalysisInventoryResultsService } from './analysis-inventory-results.service';
import { AnalysisInventoryComponent } from './analysis-inventory.component';
import { AnalysisInventoryWorkspaceService } from './analysis-inventory-workspace.service';
import { AnalysisDraftSlideoutComponent } from './analysis-draft-slideout/analysis-draft-slideout.component';
import { AnalysisInventoryEntry } from '@app/v1/analysis/inventory/analysis-inventory.models';
import { accountEntry, facilityEntry, inventoryAccount, inventoryFacility, inventoryOutcome } from './analysis-inventory.testing';

const facilityDraft = { scope: 'facility', category: 'energy', facilityGuid: 'facility-b', name: 'Plant energy' } as const;

describe('Unified account Analysis dashboard', () => {
  let fixture: ComponentFixture<AnalysisInventoryComponent>;
  let entries: ReturnType<typeof signal<readonly AnalysisInventoryEntry[]>>;
  let account: ReturnType<typeof signal<any>>;
  let state: ReturnType<typeof signal<string>>;
  let categories: ReturnType<typeof signal<readonly ('energy' | 'water')[]>>;
  let route: ReturnType<typeof signal<any>>;
  let results: { states: ReturnType<typeof signal<Record<string, any>>>; setDemand: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.fn>;
  let modal: { activePortal: ReturnType<typeof signal<any>>; show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn> };
  let actions: any, facilityActions: any, storage: any;
  beforeEach(async () => {
    entries = signal([accountEntry(), accountEntry('water', 'water'), facilityEntry(), facilityEntry('alternate'), facilityEntry('other-plant', inventoryFacility('facility-b'))]);
    categories = signal<readonly ('energy' | 'water')[]>(['energy', 'water']);
    account = signal(inventoryAccount); state = signal('ready'); route = signal({ accountGuid: 'account-a' });
    results = { states: signal(Object.fromEntries(entries().map(entry => [entry.key, inventoryOutcome()]))), setDemand: vi.fn() };
    actions = { createAnalysis: vi.fn(), categoryAvailable: vi.fn(() => true), activeEligibility: vi.fn(() => ({ allowed: true })), copyAnalysis: vi.fn(), deleteAnalysis: vi.fn(), setActiveAnalysis: vi.fn() };
    facilityActions = { createAnalysis: vi.fn(), categoryAvailable: vi.fn(() => true), activeEligibility: vi.fn(() => ({ allowed: true })), copyAnalysis: vi.fn(), deleteAnalysis: vi.fn(), setActiveAnalysis: vi.fn() };
    modal = { activePortal: signal(null), show: vi.fn(portal => modal.activePortal.set(portal)), hide: vi.fn(() => modal.activePortal.set(null)) }; storage = { retrieve: () => null, store: vi.fn() };
    await TestBed.configureTestingModule({ imports: [AnalysisInventoryComponent], providers: [
      provideRouter([]), { provide: LocalStorageService, useValue: storage },
      { provide: AnalysisInventoryWorkspaceService, useValue: { account, entries, categories, facilities: signal([inventoryFacility(), inventoryFacility('facility-b')]), workspaceState: state, workspaceError: signal(undefined), statusState: signal('ready'), canWrite: signal(true), hasPending: signal(false), meterGroups: signal([]), statusItems: signal([]), facilityInputs: signal({ meterGroups: [], meters: [], meterData: [], predictorData: [] }), facilityAnalyses: signal(entries().flatMap(e => e.scope === 'facility' ? [e.card.analysis] : [])) } },
      { provide: AccountAnalysisActionsService, useValue: actions }, { provide: FacilityAnalysisActionsService, useValue: facilityActions },
      { provide: AnalysisBulkDeletionService, useValue: {} },
      { provide: WorkspaceNavigationService, useValue: { isSingleSiteWorkspace: () => false, routeState: route, inventoryFacilityGuid: signal<string | undefined>(undefined), headerFacility: () => undefined,
        changeFacilityScope: vi.fn(), facilityInventoryLink: (guid: string) => ({ route: ['/analyses'], queryParams: { facility: guid } }),
        accountAnalysisWorkbenchRoute: (_a: string, id: string) => ['/account-analysis', id], accountAnalysisRoute: () => ['/analyses'],
        facilityAnalysisWorkbenchRoute: (f: string, id: string) => ['/facility', f, 'analysis', id], facilityAnalysisRoute: (f: string) => ['/facility', f, 'analysis'] } },
      { provide: ModalPortalService, useValue: modal }
    ] }).overrideComponent(AnalysisInventoryComponent, { set: { providers: [{ provide: AnalysisInventoryResultsService, useValue: results }] } }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(AnalysisInventoryComponent); fixture.detectChanges();
  });

  it('scopes comparisons, demand, pagination and local controls to facility-owned analyses', () => {
    const host = fixture.componentInstance;
    entries.set([...Array.from({ length: 30 }, (_, i) => facilityEntry(`a-${i}`)), facilityEntry('other', inventoryFacility('facility-b')), accountEntry()]);
    host.filtersForm.controls.scope.setValue('account'); fixture.detectChanges();
    const scope = host.navigation.inventoryFacilityGuid as WritableSignal<string | undefined>;
    scope.set('facility-a'); fixture.detectChanges();
    expect(host.filteredEntries()).toHaveLength(30);
    expect(host.filters().sort).toBe('attention');
    expect(fixture.nativeElement.querySelector('[formControlName="scope"]')).toBeNull();
    expect(host.comparisonOptions().every(entry => entry.facilityGuid === 'facility-a')).toBe(true);
    host.inventory.selectPage(1); fixture.detectChanges();
    host.inventory.detailControl.setValue('summary'); fixture.detectChanges();
    expect(host.resultDemand().every(entry => entry.scope === 'facility' && entry.facility.guid === 'facility-a')).toBe(true);
    scope.set('facility-b'); fixture.detectChanges();
    expect(host.inventory.page()).toBe(0);
    expect(host.filteredEntries().map(entry => entry.card.analysis.guid)).toEqual(['other']);
    host.clearFilters(); fixture.detectChanges();
    expect(scope()).toBe('facility-b'); expect(host.filteredEntries()).toHaveLength(1);
    scope.set(undefined); fixture.detectChanges();
    expect(host.entries()).toHaveLength(32);
  });

  it.each([false, true])('allows Water creation under facility scope with existing energy analyses: %s', async hasEnergyAnalysis => {
    const host = fixture.componentInstance;
    entries.set([accountEntry(), accountEntry('water', 'water'), ...(hasEnergyAnalysis ? [facilityEntry()] : [])]);
    (host.navigation.inventoryFacilityGuid as WritableSignal<string | undefined>).set('facility-a');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[formControlName="category"]')).toBeNull();
    facilityActions.createAnalysis.mockResolvedValue({ accountId: 'account-a', facilityId: 'facility-a', guid: 'new-water-analysis' });
    host.openCreate(); fixture.detectChanges();
    const draft = fixture.debugElement.query(By.directive(AnalysisDraftSlideoutComponent)).componentInstance as AnalysisDraftSlideoutComponent;
    expect(draft.step()).toBe('category');
    draft.selectCategory('water'); draft.form.controls.name.setValue('Plant water'); fixture.detectChanges();
    fixture.nativeElement.querySelector('app-analysis-draft-slideout button[type="submit"]').click();
    await fixture.whenStable();
    expect(facilityActions.createAnalysis).toHaveBeenCalledExactlyOnceWith('water', 'facility-a', 'Plant water');
    expect(actions.createAnalysis).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenLastCalledWith(['/facility', 'facility-a', 'analysis', 'new-water-analysis']);
  });

  it('defaults to simple mixed cards with explicit ownership/reporting and no duplicate active strip', () => {
    const root = fixture.nativeElement;
    expect(root.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(5);
    expect(root.querySelector('h1')?.textContent.trim()).toBe('Analysis');
    expect(root.textContent).toContain('Account analysis');
    expect(root.querySelector('[data-analysis-scope="facility"] app-inventory-card-header')?.textContent).toContain('Plant');
    expect(root.querySelector('app-active-summary-card')).toBeNull();
    expect(root.querySelector('[data-analysis-scope="account"] .portfolio-tile__owner')).toBeNull();
    expect(root.querySelector('[data-analysis-scope="facility"] .portfolio-tile__analysis-scope .portfolio-tile__owner')).not.toBeNull();
    expect(root.querySelector('[data-analysis-scope="facility"] .portfolio-tile__ownership .portfolio-tile__owner')).toBeNull();
    for (const tile of root.querySelectorAll('.portfolio-inventory .portfolio-tile')) {
      expect(tile.querySelectorAll('.portfolio-tile__analysis-scope app-ui-icon')).toHaveLength(1);
      expect(tile.querySelectorAll('.portfolio-tile__heading > app-ui-icon')).toHaveLength(1);
      expect(tile.querySelector('.portfolio-tile__owner app-ui-icon')).toBeNull();
    }
    expect(root.querySelector('.portfolio-tile__analysis-modified')).toBeNull(); expect(root.textContent).not.toContain('12.5%'); expect(fixture.componentInstance.resultDemand()).toEqual([]);
  });
  it.each(['simple', 'summary', 'detailed'] as const)('shows reporting designation on %s cards without a success message', level => {
    fixture.componentInstance.inventory.detailControl.setValue(level);
    fixture.detectChanges();

    const cards = fixture.debugElement.queryAll(By.css('.portfolio-inventory .portfolio-tile'));
    const reporting = cards.map(card => {
      expect(card.nativeElement.textContent).not.toContain('All data valid');
      const designation = card.query(By.css('.portfolio-tile__analysis-reporting'));
      return [designation.nativeElement.textContent.trim(), designation.query(By.directive(IconComponent)).componentInstance.name];
    });
    expect(reporting).toEqual([
      ['Active for account reporting', 'target'],
      ['Exploratory Analysis', 'exploratoryAnalysis'],
      ['Active for facility reporting', 'target'],
      ['Exploratory Analysis', 'exploratoryAnalysis'],
      ['Exploratory Analysis', 'exploratoryAnalysis']
    ]);
  });

  it('renders owner icons, reporting designations and findings while sorting saved table fields', () => {
    const host = fixture.componentInstance;
    const accountAnalysis = accountEntry();
    const facilityAnalysis = facilityEntry();
    const noBaseline = facilityEntry('no-baseline');
    accountAnalysis.card.analysis.baselineYear = 2025;
    facilityAnalysis.card.analysis.baselineYear = 1998;
    noBaseline.card.analysis.baselineYear = 0;
    if (facilityAnalysis.scope !== 'facility') throw new Error('Expected a facility analysis');
    const error = presentFinding(makeFinding('analysis.configuration.invalid', 'error', 'configuration', {
      kind: 'facility-analysis', guid: facilityAnalysis.card.analysis.guid, name: facilityAnalysis.card.analysis.name,
      accountGuid: 'account-a', facilityGuid: facilityAnalysis.facility.guid
    }, { reasons: ['missingBaselineYear'] }));
    const warning = { ...error, id: 'test-warning', severity: 'warning' as const, title: 'Review meter readings' };
    const facilityWithFindings = { ...facilityAnalysis, card: { ...facilityAnalysis.card, status: 'error' as const, findings: [error, warning] } };
    entries.set([accountAnalysis, facilityWithFindings, noBaseline]);
    host.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    const names = () => rows().map(row => row.querySelector('th')?.textContent?.trim());
    const print = () => [...root.querySelectorAll('.inventory-table-print tbody th')].map(cell => cell.textContent?.trim());
    const headers = () => [...root.querySelectorAll('.inventory-table-scroll thead button span:first-child')].map(label => label.textContent?.trim());
    expect(headers()).toEqual(['Analysis', 'Owner', 'Category', 'Baseline year', 'Status', 'Last modified']);
    expect(rows()[0].cells[1].textContent?.trim()).toBe('Account');
    const rowIcons = fixture.debugElement.queryAll(By.css('.inventory-table-scroll tbody tr'));
    const iconAt = (row: number, selector: string) => rowIcons[row].query(By.css(selector)).injector.get(IconComponent).name;
    expect(iconAt(0, 'td:first-of-type app-ui-icon')).toBe('account');
    expect(iconAt(1, 'td:first-of-type app-ui-icon')).toBe('facility');
    expect(rows()[0].cells[3].textContent?.trim()).toBe('2025');
    expect(rows()[0].cells[4].textContent?.trim()).toBe('Active');
    expect(iconAt(0, '.analysis-table-reporting app-ui-icon')).toBe('target');
    expect(rows()[2].cells[4].textContent?.trim()).toBe('Exploratory');
    expect(iconAt(2, '.analysis-table-reporting app-ui-icon')).toBe('exploratoryAnalysis');
    expect(rows()[1].cells[4].textContent).toContain(error.title);
    expect(rows()[1].cells[4].textContent).toContain('Review meter readings');
    expect(iconAt(1, '.analysis-table-note[data-tone="danger"] app-ui-icon')).toBe('danger');
    expect(iconAt(1, '.analysis-table-note[data-tone="warning"] app-ui-icon')).toBe('warning');
    expect(host.resultDemand()).toEqual([]);

    const sort = root.querySelector<HTMLSelectElement>('select[aria-label="Analysis sort"]')!;
    sort.value = 'baseline';
    sort.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(names()).toEqual(['facility-a-energy', 'account-energy', 'no-baseline']);
    host.sortColumn('baselineYear'); fixture.detectChanges();
    expect(names()).toEqual(['facility-a-energy', 'account-energy', 'no-baseline']);
    host.sortColumn('baselineYear'); fixture.detectChanges();
    expect(names()).toEqual(['account-energy', 'facility-a-energy', 'no-baseline']);
    expect(print()).toEqual(names());
    expect(host.effectiveSort.value).toBe('baselineYear:descending');
    host.sortColumn('status'); fixture.detectChanges();
    expect(names()).toEqual(['facility-a-energy', 'account-energy', 'no-baseline']);

    // Missing account selections can elevate the overall status when the only saved finding is a warning.
    if (accountAnalysis.scope !== 'account') throw new Error('Expected an account analysis');
    entries.set([{ ...accountAnalysis, card: { ...accountAnalysis.card, status: 'error', findings: [warning] } }, facilityWithFindings, noBaseline]);
    fixture.detectChanges();
    const accountStatus = rows().find(row => row.querySelector('th')?.textContent?.trim() === 'account-energy')!.cells[4];
    expect(accountStatus.querySelector('[data-tone="danger"]')?.textContent).toContain('Has errors');
    expect(accountStatus.querySelector('[data-tone="warning"]')?.textContent).toContain('Review meter readings');

    host.sortColumn('category'); fixture.detectChanges();
    categories.set(['energy']); fixture.detectChanges();
    expect(host.effectiveSort.value).toBe('account-first');
    expect(root.querySelector('.inventory-table-scroll button')?.textContent).toContain('Analysis');
    expect(headers()).not.toContain('Category');
  });

  it('loads only expanded cards and clears overrides when the global level changes', () => {
    const host = fixture.componentInstance;
    host.inventory.setTileDetail({ guid: 'facility:alternate', level: 'detailed' }); fixture.detectChanges();
    expect(host.resultDemand().map(e => e.key)).toEqual(['facility:alternate']);
    expect(fixture.nativeElement.textContent).toContain('12.5%');
    host.inventory.detailControl.setValue('summary'); fixture.detectChanges();
    expect(host.inventory.overrides()).toEqual({}); expect(host.resultDemand()).toHaveLength(5);
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile__analysis-modified')).toHaveLength(5);
    expect(fixture.nativeElement.querySelector('.portfolio-tile__context .portfolio-tile__analysis-modified')?.textContent).toContain('Updated');
  });
  it('defaults to account-first ordering before pagination and restores a chosen alternative sort', () => {
    const host = fixture.componentInstance;
    expect(host.filters().sort).toBe('account-first');
    expect((fixture.nativeElement.querySelector('[aria-label="Analysis sort"]') as HTMLSelectElement).selectedOptions[0].textContent).toBe('Account analyses first');
    entries.set([...Array.from({ length: 25 }, (_, index) => facilityEntry(`A-${index}`)), accountEntry('Z-account')]); fixture.detectChanges();
    expect(host.inventory.visibleIds()[0]).toBe('account:Z-account');
    host.filtersForm.controls.sort.setValue('name'); fixture.detectChanges();
    expect(host.inventory.visibleIds()[0]).toBe('facility:A-0');
    fixture.destroy(); fixture = TestBed.createComponent(AnalysisInventoryComponent); fixture.detectChanges();
    expect(fixture.componentInstance.filters().sort).toBe('name');
    fixture.componentInstance.clearFilters(); fixture.detectChanges();
    expect(fixture.componentInstance.filters().sort).toBe('account-first');
    expect(fixture.componentInstance.inventory.visibleIds()[0]).toBe('account:Z-account');
  });
  it('shows category text with matching icons at every detail level when both categories apply', () => {
    for (const level of ['simple', 'summary', 'detailed'] as const) {
      fixture.componentInstance.inventory.detailControl.setValue(level); fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[formControlName="category"]')).not.toBeNull();
      const chips = fixture.debugElement.queryAll(By.css('.portfolio-inventory .portfolio-tile__chip'));
      expect(chips).toHaveLength(5);
      expect(chips.map(chip => chip.query(By.css('app-ui-icon')).componentInstance.name).sort()).toEqual(['droplet', 'energy', 'energy', 'energy', 'energy']);
      expect(chips.filter(chip => chip.nativeElement.textContent.trim() === 'Water')).toHaveLength(1);
    }
  });
  for (const category of ['energy', 'water'] as const) {
    it(`hides redundant categories for ${category}-only accounts and ignores a remembered opposite-category filter`, () => {
      const host = fixture.componentInstance;
      host.filtersForm.controls.category.setValue(category === 'energy' ? 'water' : 'energy');
      entries.set([accountEntry('single', category)]); categories.set([category]); fixture.detectChanges();
      expect(host.filteredEntries()).toHaveLength(1);
      expect(fixture.nativeElement.querySelector('[formControlName="category"]')).toBeNull();
      expect(fixture.nativeElement.querySelector('.portfolio-tile__chip')).toBeNull();
      host.detailsGuid.set('account:single'); fixture.detectChanges();
      expect(Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('dt')).map(node => node.textContent)).not.toContain('Category');
      expect(fixture.nativeElement.textContent).toContain('Basis and units');
      host.detailsGuid.set(undefined);
      // Adding the second category restores the remembered selection and visible control.
      categories.set(['energy', 'water']); fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[formControlName="category"]')).not.toBeNull();
      expect(host.filters().category).toBe(category === 'energy' ? 'water' : 'energy');
    });
  }

  it.each(['energy', 'water'] as const)('uses the account’s tracked %s to decide whether to offer a category step', category => {
    categories.set([category]);
    facilityActions.categoryAvailable.mockReturnValue(false);
    fixture.componentInstance.openCreate(); fixture.detectChanges();
    const draft = fixture.debugElement.query(By.directive(AnalysisDraftSlideoutComponent)).componentInstance as AnalysisDraftSlideoutComponent;
    draft.selectScope('account');
    expect(draft.step()).toBe(category === 'water' ? 'category' : 'name');
  });
  it('hides category rows in facility details and both comparison slideouts for a single-category account', () => {
    const host = fixture.componentInstance;
    categories.set(['energy']); entries.update(items => items.filter(entry => entry.card.category === 'energy'));
    host.detailsGuid.set('facility:alternate'); fixture.detectChanges();
    expect(Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('dt')).map(node => node.textContent)).not.toContain('Category');
    host.detailsGuid.set(undefined);
    host.openComparison(entries()[1]); host.comparison.select({ first: entries()[1].key, second: entries()[2].key }); fixture.detectChanges();
    expect(host.facilityComparison()?.cards).toHaveLength(2);
    expect(Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('th')).map(node => node.textContent?.trim())).not.toContain('Category');
    host.clearComparison(); entries.update(items => [...items, accountEntry('second')]);
    host.openComparison(entries()[0]); host.comparison.select({ first: entries()[0].key, second: entries()[4].key }); fixture.detectChanges();
    expect(host.accountComparisonCards()).toHaveLength(2);
    expect(Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('th')).map(node => node.textContent?.trim())).not.toContain('Category');
  });
  it('searches owner names and filters both levels before pagination', () => {
    const host = fixture.componentInstance;
    host.filtersForm.patchValue({ search: 'Cedar', scope: 'facility' }); fixture.detectChanges();
    expect(host.filteredEntries().map(e => e.key)).toEqual(['facility:other-plant']);
    host.filtersForm.patchValue({ category: 'water' }); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No analyses match');
    host.clearFilters(); fixture.detectChanges(); expect(host.filteredEntries()).toHaveLength(5);
  });
  it('pages 24 records, bounds result demand, preserves page on detail changes, and clamps deletions', () => {
    entries.set(Array.from({ length: 55 }, (_, i) => accountEntry(`item-${String(i).padStart(2, '0')}`))); fixture.detectChanges();
    const host = fixture.componentInstance; host.inventory.selectPage(2); host.inventory.detailControl.setValue('summary'); fixture.detectChanges();
    expect(host.inventory.page()).toBe(2); expect(host.resultDemand()).toHaveLength(7);
    entries.update(all => all.slice(0, 25)); fixture.detectChanges(); expect(host.inventory.page()).toBe(1);
  });
  it('opens the owning workbench and filters the inventory through facility header links', async () => {
    fixture.componentInstance.open(entries()[2]); expect(navigate).toHaveBeenCalledWith(['/facility', 'facility-a', 'analysis', 'facility-a-energy']);
    const link = fixture.nativeElement.querySelector('.portfolio-tile__owner[href="/analyses?facility=facility-a"]') as HTMLAnchorElement;
    link.click(); expect(TestBed.inject(WorkspaceNavigationService).changeFacilityScope).toHaveBeenCalledExactlyOnceWith({ kind: 'facility', facilityGuid: 'facility-a' });
    expect(navigate).toHaveBeenCalledTimes(1);
  });
  it('opens comparison from a card, preserves slot order, and rejects incompatible pairs', () => {
    const host = fixture.componentInstance;
    host.openComparison(entries()[3]);
    expect(modal.show).toHaveBeenCalledOnce();
    expect(host.comparison.selection()).toEqual({ first: 'facility:alternate', second: null });
    host.comparison.select({ first: 'facility:alternate', second: 'account:account-energy' });
    expect(host.comparison.selection().second).toBeNull();
    host.comparison.select({ first: 'facility:alternate', second: 'facility:other-plant' });
    expect(host.comparison.selection().second).toBeNull();
    host.comparison.select({ first: 'facility:alternate', second: 'facility:facility-a-energy' }); fixture.detectChanges();
    expect(host.facilityComparison()?.cards.map(card => card.analysis.guid)).toEqual(['alternate', 'facility-a-energy']);
    host.clearComparison(); fixture.detectChanges();
    expect(host.comparisonGuids()).toEqual([]); expect(host.resultDemand()).toEqual([]);
    host.openComparison(); expect(host.comparison.selection()).toEqual({ first: null, second: null });
  });
  it('dispatches facility copy/activate/delete using the explicit owner and a portal confirmation', async () => {
    const host = fixture.componentInstance, entry = entries()[3];
    facilityActions.copyAnalysis.mockResolvedValue({ accountId: 'account-a', guid: 'copy' });
    await host.copy(entry); expect(facilityActions.copyAnalysis).toHaveBeenCalledWith('alternate', 'facility-a');
    host.requestActive(entry); expect(modal.show).toHaveBeenCalledOnce(); await host.confirmActive();
    expect(facilityActions.setActiveAnalysis).toHaveBeenCalledWith('alternate', 'facility-a');
    host.requestDelete(entry); await host.confirmDelete();
    expect(facilityActions.deleteAnalysis).toHaveBeenCalledWith('alternate', 'facility-a'); expect(actions.deleteAnalysis).not.toHaveBeenCalled();
  });
  it('offers Add Analysis without an existing account category and creates either type in its owning workbench', async () => {
    const host = fixture.componentInstance;
    actions.categoryAvailable.mockReturnValue(false);
    const add = fixture.nativeElement.querySelector('.analysis-inventory__header .v1-btn--action') as HTMLButtonElement;
    expect(add.textContent?.trim()).toBe('Add Analysis'); expect(add.disabled).toBe(false);
    add.click(); fixture.detectChanges(); expect(host.createOpen()).toBe(true);
    facilityActions.createAnalysis.mockResolvedValue({ accountId: 'account-a', facilityId: 'facility-b', guid: 'new-facility' });
    await host.create(facilityDraft);
    expect(facilityActions.createAnalysis).toHaveBeenCalledWith('energy', 'facility-b', 'Plant energy');
    expect(navigate).toHaveBeenLastCalledWith(['/facility', 'facility-b', 'analysis', 'new-facility']);
    expect(actions.createAnalysis).not.toHaveBeenCalled(); expect(host.createOpen()).toBe(false);
    actions.createAnalysis.mockResolvedValue({ accountId: 'account-a', guid: 'new-account' });
    host.openCreate(); await host.create({ scope: 'account', category: 'water', name: 'Portfolio water', useFacilityReportingAnalyses: true });
    expect(actions.createAnalysis).toHaveBeenCalledWith('water', 'Portfolio water', true);
    expect(navigate).toHaveBeenLastCalledWith(['/account-analysis', 'new-account']);
  });
  it('keeps creation errors in the slideout and suppresses navigation after an account switch', async () => {
    const host = fixture.componentInstance; host.openCreate();
    facilityActions.createAnalysis.mockRejectedValue(new Error('The facility was removed'));
    await host.create(facilityDraft); fixture.detectChanges();
    expect(host.createOpen()).toBe(true); expect(fixture.nativeElement.textContent).toContain('The facility was removed');
    expect(host.saving()).toBe(false); expect(navigate).not.toHaveBeenCalled();
    let complete!: (value: any) => void;
    facilityActions.createAnalysis.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const pending = host.create(facilityDraft);
    await host.create(facilityDraft);
    expect(facilityActions.createAnalysis).toHaveBeenCalledTimes(2);
    state.set('switching'); fixture.detectChanges();
    route.set({ accountGuid: 'account-b' }); account.set({ ...inventoryAccount, guid: 'account-b' }); state.set('ready'); fixture.detectChanges();
    complete({ accountId: 'account-a', facilityId: 'facility-b', guid: 'new' }); await pending;
    expect(navigate).not.toHaveBeenCalled(); expect(host.actionError()).toBeUndefined();
  });
  it.each(['account', 'facility'] as const)('releases the %s copy navigation lock only after persistence succeeds', async scope => {
    const host = fixture.componentInstance;
    const entry = scope === 'account' ? entries()[0] : entries()[3];
    const action = scope === 'account' ? actions.copyAnalysis : facilityActions.copyAnalysis;
    let complete!: (value: any) => void;
    action.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const changes = TestBed.inject(UnsavedChangesService);
    navigate.mockImplementation(async () => changes.confirmDiscard());
    const copying = host.copy(entry);
    expect(changes.confirmDiscard()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    complete({ accountId: 'account-a', facilityId: 'facility-a', guid: 'copied-analysis' });
    await copying;
    expect(navigate).toHaveBeenCalledOnce();
    expect(host.actionError()).toBeUndefined();
    expect(host.saving()).toBe(false);
  });
  it.each(['create', 'copy'] as const)('does not navigate after %s completes on a destroyed inventory', async operation => {
    const host = fixture.componentInstance;
    let complete!: (value: any) => void;
    const action = operation === 'create' ? facilityActions.createAnalysis : facilityActions.copyAnalysis;
    action.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const pending = operation === 'create'
      ? host.create(facilityDraft) : host.copy(entries()[3]);
    fixture.destroy();
    complete({ accountId: 'account-a', facilityId: 'facility-b', guid: 'committed-analysis' });
    await pending;
    expect(action).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });
  it('ignores a completed action after leaving and returning to the same inventory scope', async () => {
    const host = fixture.componentInstance;
    let complete!: (value: any) => void;
    facilityActions.createAnalysis.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const pending = host.create(facilityDraft);
    const scope = host.navigation.inventoryFacilityGuid as WritableSignal<string | undefined>;
    scope.set('facility-a'); fixture.detectChanges();
    scope.set(undefined); fixture.detectChanges();
    complete({ accountId: 'account-a', facilityId: 'facility-b', guid: 'committed-analysis' });
    await pending;
    expect(navigate).not.toHaveBeenCalled();
    expect(host.actionError()).toBeUndefined();
  });
  it('ignores a rejected command after destruction', async () => {
    const host = fixture.componentInstance;
    let fail!: (error: Error) => void;
    facilityActions.createAnalysis.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    const pending = host.create(facilityDraft);
    fixture.destroy(); fail(new Error('Late failure')); await pending;
    expect(host.actionError()).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
  });
  it.each(['cancelled', 'rejected'] as const)('reports %s create navigation after commit without reopening creation', async outcome => {
    const host = fixture.componentInstance;
    facilityActions.createAnalysis.mockResolvedValue({ accountId: 'account-a', facilityId: 'facility-b', guid: 'committed-analysis' });
    if (outcome === 'cancelled') navigate.mockResolvedValue(false);
    else navigate.mockRejectedValue(new Error('Router failed'));
    host.openCreate();
    await host.create(facilityDraft);
    expect(host.createOpen()).toBe(false);
    expect(host.saving()).toBe(false);
    expect(host.actionError()).toContain('Select it from the list');
    expect(facilityActions.createAnalysis).toHaveBeenCalledOnce();
  });
  it('preserves nonzero, blocked, and failed result labels rather than replacing them with zero', () => {
    results.states.set({ 'account:account-energy': { state: 'blocked', message: 'Setup incomplete' }, 'facility:alternate': { state: 'error', message: 'Calculation failed' } });
    fixture.componentInstance.inventory.detailControl.setValue('summary'); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Setup incomplete'); expect(fixture.nativeElement.textContent).toContain('Calculation failed');
    expect(fixture.nativeElement.textContent).not.toContain('0%');
  });
  it('hides retained content during an account switch and restores account-scoped filters on return', () => {
    const host = fixture.componentInstance;
    host.filtersForm.controls.search.setValue('alternate'); fixture.detectChanges(); host.requestActive(entries()[3]);
    state.set('switching'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-inventory-grid')).toBeNull(); expect(host.activeCandidate()).toBeUndefined(); expect(modal.hide).toHaveBeenCalled();
    route.set({ accountGuid: 'account-b' }); account.set({ ...inventoryAccount, guid: 'account-b' }); state.set('ready'); fixture.detectChanges();
    expect(host.filters().search).toBe('');
    route.set({ accountGuid: 'account-a' }); account.set(inventoryAccount); fixture.detectChanges();
    expect(host.filters().search).toBe('alternate');
  });
  it('restores filters, page and overrides after leaving and returning, but persists only global detail', () => {
    const host = fixture.componentInstance; host.filtersForm.controls.scope.setValue('facility'); fixture.detectChanges();
    host.inventory.detailControl.setValue('summary'); host.inventory.setTileDetail({ guid: 'facility:alternate', level: 'detailed' }); fixture.detectChanges();
    fixture.destroy(); fixture = TestBed.createComponent(AnalysisInventoryComponent); fixture.detectChanges();
    expect(fixture.componentInstance.filters().scope).toBe('facility'); expect(fixture.componentInstance.inventory.overrides()['facility:alternate']).toBe('detailed');
    expect(storage.store).toHaveBeenCalledOnce(); expect(JSON.stringify(storage.store.mock.calls)).not.toContain('alternate');
  });
});
