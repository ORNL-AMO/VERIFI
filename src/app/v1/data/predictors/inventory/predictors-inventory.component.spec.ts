import { InventoryHeaderActionsRegistry } from '@app/v1/data/inventory/inventory-header-actions.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter, withHashLocation } from '@angular/router';
import { InventoryActionsComponent } from '@app/v1/data/inventory/inventory-actions/inventory-actions.component';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { PredictorCommandHandler } from '@data/account-workspace/handlers/predictor-command-handler.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { inventoryNavigation, inventoryWorkspace, inventoryReading } from './predictor-inventory.testing';
import { DataModule } from '@app/v1/data/data.module';
import { PredictorsInventoryComponent } from './predictors-inventory.component';

describe('account Predictor inventory', () => {
  it('scopes predictors and printed tiles before local filtering without a duplicate facility control', () => {
    const workspace = inventoryWorkspace(5);
    const scope = signal<string | undefined>('other');
    workspace.predictors.update(items => items.map(item => item.guid === 'p1' ? { ...item, facilityId: 'other' } : item));
    TestBed.configureTestingModule({ imports: [DataModule], providers: [InventoryHeaderActionsRegistry, provideRouter([]),
      { provide: AccountWorkspaceStore, useValue: { ...workspace, facilities: signal([workspace.facility()!, { ...workspace.facility()!, guid: 'other', name: 'Other' }]), predictorData: workspace.predictorReadings } },
      { provide: WorkspaceStatusService, useValue: { items: signal([]), state: workspace.statusState } },
      { provide: WorkspaceNavigationService, useValue: { ...inventoryNavigation, inventoryFacilityGuid: scope } }
    ] });
    const fixture = TestBed.createComponent(PredictorsInventoryComponent); fixture.detectChanges();
    expect(fixture.componentInstance.entries().map(item => item.guid)).toEqual(['p1']);
    expect(fixture.componentInstance.tiles()).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('[formControlName="facilityGuid"]')).toBeNull();
    fixture.componentInstance.clearFilters(); fixture.detectChanges();
    expect(scope()).toBe('other');
    scope.set(undefined); fixture.detectChanges();
    expect(fixture.componentInstance.entries()).toHaveLength(5);
  });

  it('counts individual tiles, combines filters and opens canonical weather routes', () => {
    const workspace = inventoryWorkspace(5);
    const facilities = signal([workspace.facility()!, { ...workspace.facility()!, guid: 'other', name: 'Other' }]);
    workspace.predictors.update(items => items.map(item => item.guid === 'p1' ? { ...item, facilityId: 'other' } : item));
    TestBed.configureTestingModule({ imports: [DataModule], providers: [InventoryHeaderActionsRegistry, provideRouter([]),
      { provide: AccountWorkspaceStore, useValue: { ...workspace, facilities, predictorData: workspace.predictorReadings } },
      { provide: WorkspaceStatusService, useValue: { items: signal([]), state: workspace.statusState } },
      { provide: WorkspaceNavigationService, useValue: inventoryNavigation }] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PredictorsInventoryComponent); fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.entries()).toHaveLength(5); expect(new Set(component.entries().map(item => item.facility.guid)).size).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Showing 5 of 5 predictors');
    expect(fixture.nativeElement.querySelector('app-resource-browse-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Select predictors"]')).toBeNull();
    component.filtersForm.patchValue({ search: 'p2', type: 'weather', status: 'clear' }); fixture.detectChanges();
    expect(component.filteredEntries().map(item => item.guid)).toEqual(['p2']);
    component.inventory.detailControl.setValue('detailed');fixture.detectChanges();
    workspace.predictorReadings.update(items=>[...items,inventoryReading('p2',{guid:'latest',year:2026,month:2,amount:0})]);fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.reading-snapshot__reading-heading strong')?.textContent).toBe('2');
    expect(fixture.nativeElement.querySelector('.reading-snapshot__recent-reading')?.textContent).toContain('0 HDD');
    expect(fixture.nativeElement.querySelector('.reading-snapshot__range')?.textContent).toBe('Jan 2025 – Feb 2026');
    (fixture.nativeElement.querySelector('.portfolio-inventory .portfolio-tile__name') as HTMLAnchorElement).click(); expect(navigate).toHaveBeenCalledWith(inventoryNavigation.facilityWeatherPredictorRoute('facility', 'station:KORD'));
    component.filtersForm.controls.type.setValue('standard'); fixture.detectChanges(); expect(component.filteredEntries()).toHaveLength(0);
    expect(fixture.nativeElement.textContent).toContain('No predictors match these filters');
    component.clearFilters(); fixture.detectChanges(); (fixture.nativeElement.querySelector('.portfolio-tile__name[data-browse-id="p1"]') as HTMLAnchorElement).click();
    expect(navigate).toHaveBeenLastCalledWith(inventoryNavigation.facilityPredictorRoute('other', 'p1', 'settings'));
    fixture.destroy(); const returned = TestBed.createComponent(PredictorsInventoryComponent); returned.detectChanges();
    expect(returned.componentInstance.entries()).toHaveLength(5);
  });

  it('shows separate station rows, valid saved months and only permitted Predictor actions', () => {
    const workspace = inventoryWorkspace(5);
    workspace.predictors.update(items => items.map(item => {
      if (item.guid === 'p3') return { ...item, predictorType: 'Weather', weatherDataType: 'relativeHumidity', weatherStationId: 'KORD', weatherStationName: 'Chicago', unit: '' };
      if (item.guid === 'p4') return { ...item, predictorType: 'Math' };
      if (item.guid === 'p5') return { ...item, weatherStationId: undefined, weatherStationName: undefined };
      return item;
    }));
    workspace.predictorReadings.set([
      inventoryReading('p1', { year: 2026, month: 1 }),
      inventoryReading('p1', { guid: 'foreign', accountId: 'other', year: 2030, month: 1 }),
      inventoryReading('p2', { year: 999, month: 5 }),
      inventoryReading('p2', { guid: 'p2-later', year: 2026, month: 2 }),
      inventoryReading('p3', { year: 1000, month: 1 }),
      inventoryReading('p3', { guid: 'p3-later', year: 2026, month: 3 }),
      inventoryReading('p5', { year: 2030, month: 13 })
    ]);
    TestBed.configureTestingModule({ imports: [DataModule], providers: [InventoryHeaderActionsRegistry, provideRouter([], withHashLocation()),
      { provide: AccountWorkspaceStore, useValue: { ...workspace, facilities: signal([workspace.facility()!]), predictorData: workspace.predictorReadings, facilityAnalyses: signal([]) } },
      { provide: AccountWorkspaceService, useValue: {} },
      { provide: PredictorCommandHandler, useValue: {} },
      { provide: WorkspaceStatusService, useValue: { items: signal([]), state: workspace.statusState } },
      { provide: WorkspaceNavigationService, useValue: inventoryNavigation }
    ] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PredictorsInventoryComponent);
    fixture.detectChanges();
    fixture.componentInstance.inventory.detailControl.setValue('table');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const table = root.querySelector('.inventory-table-scroll')!;
    const print = root.querySelector('.inventory-table-print')!;
    const row = (guid: string) => table.querySelector(`th a[data-browse-id="${guid}"]`)!.closest('tr')!;
    const column = (name: string) => [...table.querySelectorAll<HTMLButtonElement>('thead button')].find(button => button.firstElementChild?.textContent === name)!;
    const order = () => [...table.querySelectorAll('tbody th a')].map(link => link.getAttribute('data-browse-id'));

    const headers = ['Predictor', 'Facility', 'Type', 'Station', 'First reading', 'Latest reading', 'Status'];
    expect([...table.querySelectorAll('thead button span:first-child')].map(heading => heading.textContent?.trim())).toEqual(headers);
    expect([...print.querySelectorAll('thead th')].map(heading => heading.textContent?.trim())).toEqual(headers);
    expect(row('p1').cells).toHaveLength(headers.length + 1);
    expect(print.querySelector<HTMLTableRowElement>('tbody tr')?.cells).toHaveLength(headers.length);
    const stationColumn = headers.indexOf('Station');
    expect(row('p1').cells[stationColumn].textContent?.trim()).toBe('');
    expect(row('p2').cells[stationColumn].textContent?.trim()).toBe('Chicago');
    expect(row('p3').cells[stationColumn].textContent?.trim()).toBe('Chicago');
    expect(row('p4').textContent).toContain('No readings');
    expect(row('p5').textContent).toContain('Dates unavailable');
    expect(row('p5').cells[stationColumn].textContent).toContain('Station required');
    const repair = row('p5').cells[stationColumn].querySelector('a')!;
    expect(repair.getAttribute('href')).toContain('#/v1/workspace/facility/facility/data/predictors/weather/predictor:p5/setup');
    repair.click();
    expect(navigate).toHaveBeenLastCalledWith(inventoryNavigation.facilityWeatherPredictorRoute('facility', 'predictor:p5'));
    const readings = row('p2').querySelector<HTMLAnchorElement>('a[aria-label*="open readings"]')!;
    expect(readings.getAttribute('href')).toContain('station:KORD/readings');
    expect([...row('p2').querySelectorAll('time')].map(time => time.dateTime)).toEqual(['0999-05', '2026-02']);

    expect(row('p1').querySelectorAll('button')).toHaveLength(2);
    expect(row('p2').querySelectorAll('button')).toHaveLength(1);
    expect(row('p4').querySelectorAll('button')).toHaveLength(0);
    const actions = fixture.debugElement.query(By.directive(InventoryActionsComponent)).injector.get(InventoryActionsComponent);
    const remove = row('p2').querySelector<HTMLButtonElement>('button[aria-label^="Delete predictor"]')!;
    expect(remove.disabled).toBe(false);
    remove.click();
    expect(actions.error()).toBe('');
    expect(actions.pending()).toMatchObject({ request: { guid: 'p2', action: 'delete' }, facilityGuid: 'facility', readingCount: 2 });
    actions.dismiss();
    fixture.componentInstance.selection.toggleSelection(); fixture.detectChanges();
    expect(row('p4').querySelector('input')?.disabled).toBe(true);
    fixture.componentInstance.selection.clearSelection(); fixture.detectChanges();

    column('First reading').click(); fixture.detectChanges();
    expect(order().slice(0, 3)).toEqual(['p2', 'p3', 'p1']);
    fixture.componentInstance.filtersForm.controls.sort.setValue('latestReading'); fixture.detectChanges();
    expect(order().slice(0, 3)).toEqual(['p3', 'p2', 'p1']);
    expect(column('Latest reading').closest('th')?.getAttribute('aria-sort')).toBe('descending');
    column('Latest reading').click(); fixture.detectChanges();
    expect(order().slice(0, 3)).toEqual(['p1', 'p2', 'p3']);
    expect(order().slice(3).sort()).toEqual(['p4', 'p5']);

    fixture.componentInstance.filtersForm.controls.search.setValue('%'); fixture.detectChanges();
    expect(order()).toEqual(['p3']);
  });
});
