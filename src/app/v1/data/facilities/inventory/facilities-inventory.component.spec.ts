import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterModule } from '@angular/router';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { IdbFacility } from '@data/models/idbModels/facility';
import { getNewIdbFacilityReport, IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { makeFinding, StatusItem } from '@app/v1/status/status.models';
import { presentFindings } from '@app/v1/status/status.catalog';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { DataModule } from '@app/v1/data/data.module';
import { InventoryActionsComponent } from '@app/v1/data/inventory/inventory-actions/inventory-actions.component';
import { energyUseGroup, energyUseItem } from '@app/v1/data/energy-uses/energy-uses.testing';
import { accountAnalysisRoute, accountReportsRoute } from '@app/v1/routing/workspace-route';
import { FacilitiesInventoryComponent } from './facilities-inventory.component';

function facility(guid: string, name: string, city: string): IdbFacility {
  return { guid, name, accountId: 'account-a', country: 'US', city, state: 'TN', zip: '37830', classification: 'Manufacturing' } as IdbFacility;
}

function setup() {
  const account = signal<{ guid: string; displayEmissions?: boolean; portfolioFacilityOrder?: readonly string[] }>({ guid: 'account-a' });
  const facilities = signal([facility('alpha', 'Alpha Plant', 'Oak Ridge'), facility('beta', 'Beta Works', 'Knoxville')]);
  const navigate = vi.fn(async () => true);
  const items = signal<readonly StatusItem[]>([]);
  const statusState = signal('ready');
  const energyUseGroups = signal<ReturnType<typeof energyUseGroup>[]>([]);
  const energyUseEquipment = signal<ReturnType<typeof energyUseItem>[]>([]);
  const facilityAnalyses = signal<{ accountId: string; facilityId: string }[]>([]);
  const facilityReports = signal<IdbFacilityReport[]>([]);
  TestBed.configureTestingModule({ imports: [RouterModule.forRoot([]), DataModule], providers: [
    { provide: AccountWorkspaceStore, useValue: {
      canWrite: signal(true), hasPending: signal(false), account, facilities, meters: signal([{ facilityId: 'alpha' }]), meterData: signal([]), predictors: signal([]), predictorData: signal([]),
      status: statusState, meterGroups: signal([]), facilityAnalyses, facilityReports, energyUseGroups, energyUseEquipment
    } },
    { provide: WorkspaceStatusService, useValue: { state: statusState, items } },
    { provide: AccountWorkspaceService, useValue: { selectFacility: vi.fn() } },
    { provide: WorkspaceNavigationService, useValue: { isSingleSiteWorkspace: () => false,
      changeFacilityScope: vi.fn(async () => false),
      openFacilityInventory: vi.fn(async () => false),
      facilityInventoryLink: (guid: string, resource: string) => ({
        route: resource === 'analysis' ? accountAnalysisRoute('account-a') : resource === 'reports' ? accountReportsRoute('account-a')
          : ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', resource],
        queryParams: { facility: guid }
      }),
          inventoryFacilityGuid: signal<string | undefined>(undefined),
      accountSettingsRoute: (guid: string) => ['/v1/workspace/account', guid, 'settings/portfolio'],
      facilityDataToolRoute: (guid: string, detail: string) => ['/v1', 'workspace', 'facility', guid, 'data', detail]
    } },
  ] });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
  const fixture = TestBed.createComponent(FacilitiesInventoryComponent);
  fixture.detectChanges();
  return { fixture, account, facilities, navigate, statusState, items, facilityAnalyses, facilityReports, energyUseGroups, energyUseEquipment };
}

describe('FacilitiesInventoryComponent', () => {
  it('defaults to defined order, follows committed preferences, and keeps explicit name sorting', () => {
    const { fixture, account, facilities } = setup();
    const component = fixture.componentInstance;
    const sort = fixture.nativeElement.querySelector('select[formControlName="sort"]') as HTMLSelectElement;
    expect(sort.value).toBe('defined');
    expect(sort.options[0].text).toBe('Defined order');
    const guids = () => component.filteredSummaries().map(item => item.facility.guid);
    expect(guids()).toEqual(['alpha', 'beta']);
    account.set({ guid: 'account-a', portfolioFacilityOrder: ['beta', 'deleted', 'beta', 'alpha'] }); fixture.detectChanges();
    expect(guids()).toEqual(['beta', 'alpha']);
    expect([...fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile__name')].map(item => item.textContent.trim())).toEqual(['Beta Works', 'Alpha Plant']);
    sort.value = 'facilityName'; sort.dispatchEvent(new Event('change', { bubbles: true })); fixture.detectChanges();
    expect(guids()).toEqual(['alpha', 'beta']);
    component.clearFilters(); fixture.detectChanges();
    expect(sort.value).toBe('defined');
    expect(guids()).toEqual(['beta', 'alpha']);
    account.set({ guid: 'account-a', portfolioFacilityOrder: ['alpha', 'beta'] }); fixture.detectChanges();
    expect(guids()).toEqual(['alpha', 'beta']);
    expect(facilities().map(item => item.guid)).toEqual(['alpha', 'beta']);
  });

  it('retains the chosen sort, search, and status filters on reopening', () => {
    const { fixture, account } = setup();
    account.set({ guid: 'account-a', portfolioFacilityOrder: ['beta', 'alpha'] });
    fixture.componentInstance.filtersForm.setValue({ search: 'Works', status: 'noMeters', sort: 'facilityName' });
    fixture.detectChanges(); fixture.destroy();
    const reopened = TestBed.createComponent(FacilitiesInventoryComponent); reopened.detectChanges();
    expect(reopened.componentInstance.filtersForm.getRawValue()).toEqual({ search: 'Works', status: 'noMeters', sort: 'facilityName' });
    expect(reopened.componentInstance.filteredSummaries().map(item => item.facility.guid)).toEqual(['beta']);
    reopened.componentInstance.clearFilters(); reopened.detectChanges();
    expect(reopened.componentInstance.filteredSummaries().map(item => item.facility.guid)).toEqual(['beta', 'alpha']);
  });

  it('orders the whole inventory before pagination and prints every matching facility in defined order', () => {
    const { fixture, account, facilities } = setup();
    facilities.set(Array.from({ length: 25 }, (_, index) => facility(`f${index}`, `Facility ${index}`, 'Oak Ridge')));
    const order = facilities().map(item => item.guid).reverse();
    account.set({ guid: 'account-a', portfolioFacilityOrder: order }); fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.tiles().map(item => item.guid)).toEqual(order);
    expect(component.inventory.visibleIds()).toEqual(order.slice(0, 24));
    component.inventory.selectPage(1); fixture.detectChanges();
    expect(component.inventory.visibleIds()).toEqual(order.slice(24));
    expect([...fixture.nativeElement.querySelectorAll('.portfolio-inventory-print .portfolio-tile__name')].map(item => item.textContent.trim())).toEqual(facilities().map(item => item.name).reverse());
  });
  it('shows only the selected facility card and keeps scope when clearing local filters', () => {
    const { fixture } = setup();
    const scope = TestBed.inject(WorkspaceNavigationService).inventoryFacilityGuid as WritableSignal<string | undefined>;
    scope.set('beta'); fixture.detectChanges();
    expect(fixture.componentInstance.facilitySummaries().map(item => item.facility.guid)).toEqual(['beta']);
    expect(fixture.nativeElement.textContent).toContain('Showing 1 of 1 facilities');
    fixture.componentInstance.filtersForm.controls.search.setValue('missing'); fixture.detectChanges();
    fixture.componentInstance.clearFilters(); fixture.detectChanges();
    expect(scope()).toBe('beta'); expect(fixture.componentInstance.filteredSummaries()).toHaveLength(1);
  });

  it('opens all detail levels when existing account data contains a numeric postal code', () => {
    const { fixture, facilities } = setup();
    facilities.update(items => items.map(item => item.guid === 'alpha' ? { ...item, address:'100 Industrial Drive', zip:43228 as unknown as string } : item));
    for (const level of ['simple','summary','detailed'] as const) {
      fixture.componentInstance.inventory.detailControl.setValue(level);fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(2);
    }
    expect(fixture.nativeElement.querySelector('.portfolio-inventory .portfolio-tile__location')?.textContent).toBe('100 Industrial Drive, Oak Ridge, TN, 43228');
    expect(facilities()[0].zip).toBe(43228);
  });
  it('leaves facility selection to the route guard when navigation is cancelled', async () => {
    const { fixture } = setup();
    (fixture.nativeElement.querySelector('.portfolio-inventory > li:last-child .portfolio-tile__name') as HTMLAnchorElement).click();
    await fixture.whenStable();
    expect(TestBed.inject(WorkspaceNavigationService).changeFacilityScope).toHaveBeenCalledWith({ kind: 'facility', facilityGuid: 'beta' }, 'meters');
    expect(TestBed.inject(AccountWorkspaceService).selectFacility).not.toHaveBeenCalled();
  });

  it('shares facility links, status, filters, and reviewed actions with the table', () => {
    const { fixture, statusState } = setup();
    const component = fixture.componentInstance;
    const root: HTMLElement = fixture.nativeElement;
    const tableRows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    component.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    expect([...root.querySelectorAll('.inventory-table-scroll thead button span:first-child')].map(label => label.textContent?.trim()))
      .toEqual(['Facility', 'Location', 'Meters', 'Predictors', 'Energy Uses', 'Analysis', 'Reports', 'Status']);
    const [alpha, beta] = tableRows();
    expect(alpha.cells[1].textContent?.trim()).toBe('Oak Ridge, TN');
    expect(alpha.cells[2].textContent?.trim()).toBe('1');
    expect(beta.cells[2].textContent?.trim()).toBe('0');

    const scopedLink = beta.querySelector<HTMLAnchorElement>('a[data-browse-control="predictors"]')!;
    expect(scopedLink.getAttribute('href')).toContain('/portfolio/predictors?facility=beta');
    scopedLink.click();
    expect(TestBed.inject(WorkspaceNavigationService).changeFacilityScope).toHaveBeenCalledWith({ kind: 'facility', facilityGuid: 'beta' }, 'predictors');
    beta.querySelector<HTMLAnchorElement>('th a')!.click();
    expect(TestBed.inject(WorkspaceNavigationService).changeFacilityScope).toHaveBeenCalledWith({ kind: 'facility', facilityGuid: 'beta' }, 'meters');

    beta.querySelector<HTMLButtonElement>('button[aria-label="Delete facility: Beta Works"]')!.click();
    const review = fixture.debugElement.query(By.directive(InventoryActionsComponent)).componentInstance as InventoryActionsComponent;
    expect(review.pending()?.request).toEqual({ guid: 'beta', action: 'delete' });
    review.dismiss();
    statusState.set('error');
    component.filtersForm.controls.status.setValue('noMeters');
    fixture.detectChanges();
    expect(tableRows().map(row => row.querySelector('th')?.textContent?.trim())).toEqual(['Beta Works']);
    expect(tableRows()[0].cells[7].textContent?.trim()).toBe('Checks unavailable');
  });

  it('counts and sorts the portfolio resources using their facility and availability rules', () => {
    const { fixture, account, energyUseGroups, energyUseEquipment, facilityAnalyses, facilityReports } = setup();
    energyUseGroups.set([
      energyUseGroup({ facilityId: 'alpha' }),
      energyUseGroup({ guid: 'empty', facilityId: 'alpha' }),
      energyUseGroup({ guid: 'foreign', accountId: 'other', facilityId: 'beta' })
    ]);
    energyUseEquipment.set([
      energyUseItem({ facilityId: 'alpha' }),
      energyUseItem({ guid: 'same-group', facilityId: 'alpha' }),
      energyUseItem({ guid: 'orphan-one', facilityId: 'alpha', energyUseGroupId: 'missing' }),
      energyUseItem({ guid: 'orphan-two', facilityId: 'alpha', energyUseGroupId: 'missing-again' })
    ]);
    facilityAnalyses.set([{ accountId: 'account-a', facilityId: 'alpha' }, { accountId: 'other', facilityId: 'beta' }]);
    facilityReports.set([
      getNewIdbFacilityReport('alpha', 'account-a', 'dataQuality', []),
      getNewIdbFacilityReport('alpha', 'account-a', 'emissionFactors', []),
      getNewIdbFacilityReport('beta', 'other', 'dataQuality', [])
    ]);
    const component = fixture.componentInstance;
    component.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const rows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    const counts = (row: HTMLTableRowElement) => [...row.cells].slice(4, 7).map(cell => cell.textContent?.trim());
    const [alpha, beta] = rows();
    expect(counts(alpha)).toEqual(['3', '1', '1']);
    expect(counts(beta)).toEqual(['0', '0', '0']);

    const navigation = TestBed.inject(WorkspaceNavigationService);
    for (const [resource, path] of [['energy-uses', 'data/portfolio/energy-uses'], ['analysis', 'analysis/dashboard'], ['reports', 'reports/dashboard']]) {
      const link = alpha.querySelector<HTMLAnchorElement>(`a[data-browse-control="${resource}"]`)!;
      expect(link.getAttribute('href')).toContain(`/${path}?facility=alpha`);
      link.click();
    }
    expect(navigation.changeFacilityScope).toHaveBeenCalledWith({ kind: 'facility', facilityGuid: 'alpha' }, 'energy-uses');
    expect(navigation.openFacilityInventory).toHaveBeenCalledWith('alpha', 'analysis');
    expect(navigation.openFacilityInventory).toHaveBeenCalledWith('alpha', 'reports');

    account.update(value => ({ ...value, displayEmissions: true }));
    fixture.detectChanges();
    expect(counts(rows()[0])).toEqual(['3', '1', '2']);
    for (const resource of ['energy-uses', 'analysis', 'reports'] as const) {
      component.sortColumn(resource);
      fixture.detectChanges();
      expect(rows()[0].querySelector('th')?.textContent?.trim()).toBe('Beta Works');
      component.sortColumn(resource);
      fixture.detectChanges();
      expect(rows()[0].querySelector('th')?.textContent?.trim()).toBe('Alpha Plant');
    }
    component.inventory.detailControl.setValue('detailed');
    fixture.detectChanges();
    expect([...root.querySelectorAll('.portfolio-inventory .facility-snapshot__resource-label')].map(label => label.textContent?.trim()))
      .toEqual(['Meters', 'Predictors', 'Meters', 'Predictors']);
  });
  it('updates warnings filtering through the native select change event', async () => {
    const { fixture, items } = setup();
    items.set(presentFindings([
      makeFinding('facility.meters.missing', 'error', 'readiness', {
        kind: 'facility', guid: 'alpha', name: 'Alpha Plant', accountGuid: 'account-a', facilityGuid: 'alpha'
      }),
      makeFinding('facility.meters.missing', 'warning', 'readiness', {
        kind: 'facility', guid: 'beta', name: 'Beta Works', accountGuid: 'account-a', facilityGuid: 'beta'
      })
    ]));
    fixture.autoDetectChanges();
    const status = fixture.nativeElement.querySelector('select[formControlName="status"]') as HTMLSelectElement;
    status.value = 'warning';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    await fixture.whenStable();
    const entries = fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile');
    expect(entries).toHaveLength(1);
    expect(entries[0].textContent).toContain('Beta Works');
    expect(entries[0].getAttribute('data-tone')).toBe('warning');
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('Showing 1 of 2 facilities');
  });

  it('shows uniform simple tiles with search and a screen-local detail control', () => {
    const { fixture } = setup();
    const component = fixture.componentInstance;
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.portfolio-inventory')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-facility-map')).toBeNull();
    expect(fixture.nativeElement.querySelector('select[aria-label="Detail level"]')).not.toBeNull();
    component.filtersForm.controls.search.setValue('knoxville');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(1);
    expect(fixture.nativeElement.textContent).toContain('Beta Works');
    expect(fixture.nativeElement.textContent).not.toContain('Last modified');
    expect(fixture.nativeElement.querySelector('.v1-facility-card__facts')).toBeNull();
    component.clearFilters();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(2);
  });

  it('retains setup filters, neutral status, empty state, and opens facility-filtered account Meters', async () => {
    const { fixture, statusState, navigate } = setup();
    const component = fixture.componentInstance;
    component.filtersForm.controls.status.setValue('noMeters');
    statusState.set('error');
    fixture.detectChanges();
    const tile = fixture.nativeElement.querySelector('.portfolio-inventory .portfolio-tile__name') as HTMLAnchorElement;
    expect(tile.textContent).toContain('Beta Works');
    expect(tile.closest('article')!.textContent).toContain('Checks unavailable');
    tile.click();
    await fixture.whenStable();
    expect(TestBed.inject(WorkspaceNavigationService).changeFacilityScope).toHaveBeenCalledWith({ kind: 'facility', facilityGuid: 'beta' }, 'meters');
    expect(navigate).not.toHaveBeenCalled();
    component.filtersForm.controls.search.setValue('missing');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No facilities match');
  });

  it('uses the same tile layout for small inventories and filtered larger inventories', () => {
    const { fixture, facilities } = setup();
    expect(fixture.nativeElement.querySelector('.portfolio-inventory')).not.toBeNull();
    facilities.update(current => [...current, facility('c', 'Gamma', 'Boston'), facility('d', 'Delta', 'Chicago'), facility('e', 'Epsilon', 'Seattle')]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.portfolio-inventory')).not.toBeNull();
    fixture.componentInstance.filtersForm.controls.search.setValue('alpha');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.portfolio-inventory')).not.toBeNull();
  });

});
