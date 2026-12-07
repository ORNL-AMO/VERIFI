import { InventoryHeaderActionsRegistry } from '@app/v1/data/inventory/inventory-header-actions.service';
import { signal, WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterModule } from '@angular/router';
import { vi } from 'vitest';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { presentFinding } from '@app/v1/status/status.catalog';
import { makeFinding } from '@app/v1/status/status.models';
import { account, group, meter, reading } from '../facility-meters.testing';
import { DataModule } from '@app/v1/data/data.module';
import { InventoryActionsComponent } from '@app/v1/data/inventory/inventory-actions/inventory-actions.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { MetersInventoryComponent } from './meters-inventory.component';

describe('MetersInventoryComponent', () => {
  it('uses shared scope before local filters and retains it when local filters are cleared', () => {
    const fixture = setup(); fixture.detectChanges();
    const scope = TestBed.inject(WorkspaceNavigationService).inventoryFacilityGuid as WritableSignal<string | undefined>;
    scope.set('facility-b'); fixture.detectChanges();
    expect(cardTitles(fixture)).toEqual(['City Water']);
    expect(fixture.nativeElement.textContent).toContain('Showing 1 of 1 meters');
    expect(fixture.nativeElement.querySelector('[formControlName="facilityGuid"]')).toBeNull();
    fixture.componentInstance.filtersForm.controls.search.setValue('missing'); fixture.detectChanges();
    expect(fixture.componentInstance.filteredMeters()).toHaveLength(0);
    fixture.componentInstance.clearFilters(); fixture.detectChanges();
    expect(scope()).toBe('facility-b'); expect(cardTitles(fixture)).toEqual(['City Water']);
    scope.set(undefined); fixture.detectChanges();
    expect(cardTitles(fixture)).toHaveLength(2);
  });

  it('restores account meter filters when returning from a drilled-in page', () => {
    const fixture = setup(); fixture.detectChanges();
    fixture.componentInstance.filtersForm.patchValue({ search: 'Beta', sort: 'latestReading' }); fixture.detectChanges(); fixture.destroy();
    const restored = TestBed.createComponent(MetersInventoryComponent); restored.detectChanges();
    expect(restored.componentInstance.filtersForm.getRawValue()).toMatchObject({ search: 'Beta', sort: 'latestReading' });
    expect(cardTitles(restored)).toEqual(['City Water']);
  });

  it('renders individual uniform meter tiles with owning-facility labels', () => {
    const fixture = setup();

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile').length).toBe(2);
    expect(fixture.nativeElement.querySelectorAll('.v1-resource-browse-card__actions')).toHaveLength(0);
    expect(text).toContain('Alpha Plant');
    expect(text).toContain('Beta Works');
    expect(text).toContain('Main Electric');
    expect(text).toContain('City Water');
    expect(fixture.nativeElement.querySelectorAll('h2')).toHaveLength(0);
    expect(fixture.nativeElement.querySelectorAll('app-resource-browse-card')).toHaveLength(0);
    expect(text).not.toContain('First reading');
  });

  it('switches to table rows with the same scope, filters, and reading status', () => {
    const fixture = setup();
    const data = TestBed.inject(AccountWorkspaceStore).meterData as WritableSignal<IdbUtilityMeterData[]>;
    data.update(readings => [...readings, reading({
      guid: 'first-water', meterId: 'meter-water', facilityId: 'facility-b', month: 1, day: 15, year: 2026
    })]);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const detail = root.querySelector<HTMLSelectElement>('select[aria-label="Detail level"]')!;
    const rows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];

    detail.value = 'table';
    detail.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(root.querySelector('.portfolio-inventory')).toBeNull();
    const headers = [...root.querySelectorAll('.inventory-table-scroll thead th button span:first-child')].map(label => label.textContent?.trim());
    expect(headers).not.toContain('Readings');
    expect(headers.slice(4, 6)).toEqual(['First reading', 'Latest reading']);
    expect(rows().map(row => row.querySelector('th')?.textContent?.trim())).toEqual(['Main Electric', 'City Water']);
    expect(rows()[0].textContent).toContain('No readings');
    expect(rows()[0].textContent).toContain('Not assigned');
    expect(rows()[0].textContent).toContain('Has warnings');
    expect(rows()[1].querySelector('a[aria-label="Filter by facility Beta Works"]')?.getAttribute('href')).toContain('?facility=facility-b');
    expect([...rows()[1].querySelectorAll('time')].map(date => date.getAttribute('datetime'))).toEqual(['2026-01-15', '2026-02-01']);
    const waterRow = fixture.debugElement.queryAll(By.css('.inventory-table-scroll tbody tr'))[1];
    const icons = waterRow.queryAll(By.css('th app-ui-icon, td:nth-child(2) app-ui-icon, td:nth-child(4) app-ui-icon'));
    expect(icons.map(icon => icon.injector.get(IconComponent).name)).toEqual(['meter', 'facility', 'meterGroupItem']);

    const scope = TestBed.inject(WorkspaceNavigationService).inventoryFacilityGuid as WritableSignal<string | undefined>;
    scope.set('facility-b');
    fixture.detectChanges();
    fixture.componentInstance.filtersForm.controls.status.setValue('valid');
    fixture.detectChanges();
    expect(rows().map(row => row.querySelector('th')?.textContent?.trim())).toEqual(['City Water']);
    fixture.componentInstance.filtersForm.controls.search.setValue('Alpha');
    fixture.detectChanges();
    expect(rows()).toHaveLength(0);
    expect(root.textContent).toContain('No meters match these filters');
  });

  it('sorts first and latest readings by the displayed dates and leaves undated meters last in both directions', () => {
    const fixture = setup();
    const workspace = TestBed.inject(AccountWorkspaceStore);
    const meters = workspace.meters as WritableSignal<ReturnType<typeof meter>[]>;
    const data = workspace.meterData as WritableSignal<IdbUtilityMeterData[]>;
    meters.update(items => [...items, meter({ guid: 'meter-gas', name: 'Gas', source: 'Natural Gas', facilityId: 'facility-a' })]);
    data.update(readings => [
      ...readings,
      reading({ guid: 'invalid-date', meterId: 'meter-electric', facilityId: 'facility-a', month: 2, day: 31, year: 2027 }),
      reading({ guid: 'foreign-reading', meterId: 'meter-water', facilityId: 'facility-a', month: 1, day: 1, year: 2028 }),
      reading({ guid: 'water-first', meterId: 'meter-water', facilityId: 'facility-b', month: 1, day: 3, year: 1000 }),
      reading({ guid: 'water-latest', meterId: 'meter-water', facilityId: 'facility-b', month: 12, day: 1, year: 2026 }),
      reading({ guid: 'gas-first', meterId: 'meter-gas', facilityId: 'facility-a', month: 1, day: 3, year: 999 }),
      reading({ guid: 'gas-latest', meterId: 'meter-gas', facilityId: 'facility-a', month: 12, day: 2, year: 2026 })
    ]);
    fixture.detectChanges();
    fixture.componentInstance.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const currentOrder = () => [...root.querySelectorAll('.inventory-table-scroll tbody th')].map(cell => cell.textContent?.trim());
    const sortBy = (label: string) => {
      const buttons = [...root.querySelectorAll<HTMLButtonElement>('.inventory-table-scroll thead button')];
      buttons.find(button => button.firstElementChild?.textContent?.trim() === label)!.click();
      fixture.detectChanges();
      return root.querySelector('.inventory-table-scroll [aria-sort]');
    };

    expect(sortBy('First reading')?.getAttribute('aria-sort')).toBe('ascending');
    expect(currentOrder()).toEqual(['Gas', 'City Water', 'Main Electric']);
    expect(sortBy('First reading')?.getAttribute('aria-sort')).toBe('descending');
    expect(currentOrder()).toEqual(['City Water', 'Gas', 'Main Electric']);
    expect(sortBy('Latest reading')?.getAttribute('aria-sort')).toBe('ascending');
    expect(currentOrder()).toEqual(['City Water', 'Gas', 'Main Electric']);
    expect(sortBy('Latest reading')?.getAttribute('aria-sort')).toBe('descending');
    expect(currentOrder()).toEqual(['Gas', 'City Water', 'Main Electric']);
    expect(root.querySelectorAll('.inventory-table-scroll [aria-sort]')).toHaveLength(1);

    const sortPreset = root.querySelector<HTMLSelectElement>('select[formcontrolname="sort"]')!;
    sortPreset.value = 'latestReading';
    sortPreset.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(currentOrder()).toEqual(['Gas', 'City Water', 'Main Electric']);
  });

  it('uses the owning routes and reviewed meter actions from table rows', () => {
    const fixture = setup(true);
    const navigation = TestBed.inject(WorkspaceNavigationService);
    vi.spyOn(navigation, 'isSingleSiteWorkspace').mockReturnValue(true);
    fixture.detectChanges();
    fixture.componentInstance.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const table = root.querySelector<HTMLElement>('.inventory-table-scroll')!;
    expect(table.querySelectorAll('thead th').length).toBe(7);
    expect(table.querySelector('[aria-label^="Filter by facility"]')).toBeNull();
    const readingsLink = table.querySelector<HTMLAnchorElement>('a[aria-label="Feb 1, 2026: open readings for City Water"]')!;
    expect(readingsLink.getAttribute('href')).toBe('#/v1/workspace/facility/facility-b/data/meters/meter-water/readings');
    readingsLink.click();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(
      ['/v1', 'workspace', 'facility', 'facility-b', 'data', 'meters', 'meter-water', 'readings']
    );

    const review = fixture.debugElement.query(By.directive(InventoryActionsComponent)).injector.get(InventoryActionsComponent);
    const remove = table.querySelector<HTMLButtonElement>('button[aria-label="Delete meter: City Water"]')!;
    remove.click();
    expect(review.pending()).toMatchObject({ request: { guid: 'meter-water', action: 'delete' }, readingCount: 1 });
    review.dismiss();
    (TestBed.inject(AccountWorkspaceStore).hasPending as WritableSignal<boolean>).set(true);
    fixture.detectChanges();
    expect(remove.disabled).toBe(true);
  });

  it('owns meter search, status filtering, and sort order', () => {
    const fixture = setup();
    fixture.detectChanges();

    expect(cardTitles(fixture)).toEqual(['Main Electric', 'City Water']);

    fixture.componentInstance.filtersForm.controls.search.setValue('beta');
    fixture.detectChanges();
    expect(cardTitles(fixture)).toEqual(['City Water']);

    fixture.componentInstance.filtersForm.controls.search.setValue('');
    fixture.componentInstance.filtersForm.controls.status.setValue('missingGroup');
    fixture.detectChanges();
    expect(cardTitles(fixture)).toEqual(['Main Electric']);

    fixture.componentInstance.filtersForm.controls.status.setValue('valid');
    fixture.detectChanges();
    expect(cardTitles(fixture)).toEqual(['City Water']);

    fixture.componentInstance.filtersForm.controls.status.setValue('all');
    fixture.componentInstance.filtersForm.controls.sort.setValue('facilityName');
    fixture.detectChanges();
    expect(cardTitles(fixture)).toEqual(['Main Electric', 'City Water']);
  });

  it('updates groups after inventory changes and clears unmatched filters', () => {
    const fixture = setup();
    const workspace = TestBed.inject(AccountWorkspaceStore);
    fixture.detectChanges();
    fixture.componentInstance.filtersForm.controls.search.setValue('missing');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No meters match');
    fixture.componentInstance.clearFilters();
    fixture.detectChanges();
    expect(cardTitles(fixture)).toHaveLength(2);
    (workspace.meters as unknown as { set(value: unknown[]): void }).set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No meters');
    expect(fixture.nativeElement.querySelector('app-inventory-grid')).toBeNull();
  });

  it('refreshes the reading snapshot when committed readings change without resetting the chosen detail level', () => {
    const fixture = setup(); fixture.detectChanges();
    fixture.componentInstance.inventory.detailControl.setValue('detailed'); fixture.detectChanges();
    const data = TestBed.inject(AccountWorkspaceStore).meterData as WritableSignal<IdbUtilityMeterData[]>;
    data.set([reading({ guid:'new',meterId:'meter-electric',facilityId:'facility-a',year:2026,month:7,totalEnergyUse:0,totalCost:0 })]);
    fixture.detectChanges();
    const tile = fixture.nativeElement.querySelector('.portfolio-inventory .portfolio-tile__name[data-browse-id="meter-electric"]').closest('article') as HTMLElement;
    expect(tile.getAttribute('data-detail')).toBe('detailed');
    expect(tile.querySelector('.reading-snapshot__range')?.textContent).toBe('Jul 2026');
    expect(tile.querySelector('.reading-snapshot__reading-heading strong')?.textContent).toBe('1');
    expect(tile.querySelectorAll('.reading-snapshot__recent-reading')).toHaveLength(1);
    expect(tile.querySelector('.reading-snapshot__recent-reading time')?.textContent).toBe('Jul 1, 2026');
  });

  it('reports navigation failure without changing the inventory', async () => {
    const fixture = setup();
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    vi.mocked(router.navigate).mockRejectedValueOnce(new Error('Navigation failed'));
    await fixture.componentInstance.navigateRoute(['/v1', 'workspace', 'facility', 'facility-b', 'data', 'meters', 'meter-water', 'settings']);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('could not be opened');
    expect(router.navigate).toHaveBeenCalledTimes(1);
  });

  it('links each tile owner to the current inventory filtered by its facility', () => {
    const fixture = setup();
    fixture.detectChanges();
    const headings = [...fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile__owner')] as HTMLAnchorElement[];
    expect(headings.map(link => link.getAttribute('href'))).toEqual([
      '/v1/workspace/account/account-a/data/portfolio/meters?facility=facility-a',
      '/v1/workspace/account/account-a/data/portfolio/meters?facility=facility-b'
    ]);
  });

  it('opens meter routes through the entry owning facility', () => {
    const fixture = setup();
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };

    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.portfolio-inventory > li:last-child .portfolio-tile__name') as HTMLButtonElement).click();

    expect(router.navigate).toHaveBeenCalledWith([
      '/v1',
      'workspace',
      'facility',
      'facility-b',
      'data',
      'meters',
      'meter-water',
      'settings'
    ]);
  });
});

function setup(useHash = false): ComponentFixture<MetersInventoryComponent> {
  const facilities = signal([
    facilityFixture('facility-a', 'Alpha Plant'),
    facilityFixture('facility-b', 'Beta Works')
  ]);
  const electricFinding = presentFinding(makeFinding('meter.currency.stale', 'warning', 'currency', {
    kind: 'meter', guid: 'meter-electric', name: 'Main Electric', accountGuid: 'account-a', facilityGuid: 'facility-a'
  }, { latestPeriod: '2026-01', thresholdMonths: 3 }));

  TestBed.configureTestingModule({
    imports: [
      RouterModule.forRoot([], { useHash }),
      DataModule
    ],
    providers: [InventoryHeaderActionsRegistry,
      {
        provide: AccountWorkspaceStore,
        useValue: {
          account: signal(account()),
          facilities,
          meters: signal([
            meter({ guid: 'meter-electric', name: 'Main Electric', source: 'Electricity', facilityId: 'facility-a', groupId: undefined }),
            meter({ guid: 'meter-water', name: 'City Water', source: 'Water Intake', facilityId: 'facility-b', groupId: 'group-water' })
          ]),
          meterData: signal([
            reading({ guid: 'reading-water', meterId: 'meter-water', facilityId: 'facility-b', month: 2, year: 2026 })
          ]),
          meterGroups: signal([
            group({ guid: 'group-water', name: 'Water', facilityId: 'facility-b', groupType: 'Water' })
          ]),
          canWrite: signal(true),
          hasPending: signal(false)
        }
      },
      { provide: WorkspaceStatusService, useValue: { state: signal('ready'), items: signal([electricFinding]) } },
      {
        provide: WorkspaceNavigationService,
        useValue: { isSingleSiteWorkspace: () => false,
          inventoryFacilityGuid: signal<string | undefined>(undefined),
          facilityInventoryLink: (guid: string, resource: string) => ({ route: ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', resource], queryParams: { facility: guid } }),
          facilityDataToolRoute: (facilityGuid: string, detail: string) => ['/v1', 'workspace', 'facility', facilityGuid, 'data', detail],
          facilityMeterGroupRoute: (facilityGuid: string, groupGuid: string, tab: string) => ['/v1', 'workspace', 'facility', facilityGuid, 'data', 'meter-grouping', groupGuid, tab],
          facilityMeterRoute: (facilityGuid: string, meterGuid: string, tab = 'settings') => [
            '/v1',
            'workspace',
            'facility',
            facilityGuid,
            'data',
            'meters',
            meterGuid,
            tab
          ]
        }
      }
    ]
  });

  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return TestBed.createComponent(MetersInventoryComponent);
}

function cardTitles(fixture: ComponentFixture<MetersInventoryComponent>): string[] {
  return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.portfolio-inventory .portfolio-tile__name'))
    .map(element => element.textContent!.trim());
}

function facilityFixture(guid: string, name: string): IdbFacility {
  return {
    guid,
    accountId: 'account-a',
    name,
    energyUnit: 'MMBtu',
    electricityUnit: 'kWh',
    volumeLiquidUnit: 'gal'
  } as IdbFacility;
}
