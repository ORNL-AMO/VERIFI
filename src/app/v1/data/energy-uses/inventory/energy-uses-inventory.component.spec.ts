import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { BrowseStateService } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { EnergyUsesModule } from '../energy-uses.module';
import { EnergyUsesWorkspaceService } from '../energy-uses-workspace.service';
import { EnergyUsesInventoryComponent } from './energy-uses-inventory.component';
import { buildEnergyUseGroups } from './energy-use-group.models';
import { buildEnergyUseInventory } from './energy-use-inventory.models';
import { energyUseFacility, energyUseGroup, energyUseItem, energyUseSource } from '../energy-uses.testing';

describe('energy uses inventory', () => {
  function setup() {
    const scope = signal<string | undefined>(undefined);
    const state = signal('ready');
    const entries = signal(buildEnergyUseInventory('account-a', [energyUseFacility(), energyUseFacility('facility-b')],
      Array.from({ length: 26 }, (_, index) => energyUseItem({ guid: `energy-${index}`, name: `Pump ${String(25 - index).padStart(2, '0')}`, energyUseGroupId: `group-${index}`, facilityId: index === 0 ? 'facility-b' : 'facility-a' })), [energyUseGroup()]));
    const groups = signal(buildEnergyUseGroups('account-a', [energyUseFacility(), energyUseFacility('facility-b')],
      entries().map((entry, index) => energyUseGroup({ guid: `group-${index}`, name: entry.name, facilityId: entry.facility.guid })), entries()));
    TestBed.configureTestingModule({ imports: [EnergyUsesModule], providers: [provideRouter([]),
      { provide: WorkspaceNavigationService, useValue: { inventoryFacilityGuid: scope, isSingleSiteWorkspace: () => false,
        accountPortfolioRoute: () => ['/inventory'], facilityInventoryLink: (facility: string) => ({ route: ['/inventory'], queryParams: { facility } }), changeFacilityScope: vi.fn() } }] });
    TestBed.overrideComponent(EnergyUsesInventoryComponent, { set: { providers: [{ provide: EnergyUsesWorkspaceService, useValue: {
      account: signal({ guid: 'account-a' }), entries, groups, state, loading: () => state() === 'loading', ready: () => state() === 'ready'
    } }] } });
    const fixture = TestBed.createComponent(EnergyUsesInventoryComponent); fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, scope, state, entries, groups };
  }
  it('sorts the complete scope before paging and restores per-scope filter/page/detail state', () => {
    const { fixture, component, scope } = setup();
    expect(component.inventory.visibleTiles()).toHaveLength(24);
    expect(component.inventory.visibleTiles()[0].name).toBe('Pump 00');
    component.inventory.selectPage(1); component.inventory.detailControl.setValue('summary'); fixture.detectChanges();
    expect(component.inventory.visibleTiles()).toHaveLength(2);
    scope.set('facility-a'); fixture.detectChanges();
    expect(component.entries()).toHaveLength(25); expect(component.inventory.page()).toBe(0);
    component.filtersForm.controls.search.setValue('Pump 00'); fixture.detectChanges();
    expect(component.inventory.visibleTiles().map(tile => tile.name)).toEqual(['Pump 00']);
    scope.set(undefined); fixture.detectChanges();
    expect(component.filters().search).toBe(''); expect(component.inventory.page()).toBe(1); expect(component.inventory.detail()).toBe('summary');
    scope.set('facility-a'); fixture.detectChanges(); expect(component.filters().search).toBe('Pump 00');
    fixture.destroy();
    expect(TestBed.inject(BrowseStateService).readFilters({ accountGuid: 'account-a', facilityGuid: 'facility-a', kind: 'energy-uses' })?.search).toBe('Pump 00');
  });
  it('renders loading, load errors, empty and no-match states independently', () => {
    const { fixture, component, state, entries, groups } = setup();
    state.set('loading'); fixture.detectChanges(); expect(fixture.nativeElement.textContent).toContain('Loading energy uses');
    state.set('error'); fixture.detectChanges(); expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
    state.set('ready'); component.filtersForm.controls.search.setValue('missing'); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No energy-use groups match');
    component.clearFilters(); entries.set([]); groups.set([]); fixture.detectChanges(); fixture.detectChanges(); expect(fixture.nativeElement.innerHTML).toContain('No energy-use groups');
  });
  it('sorts numeric counts and saved years across the filtered group projection', () => {
    const { fixture, component, entries, groups } = setup();
    const facilities = [energyUseFacility()];
    const savedGroups = [energyUseGroup({ guid: 'large', name: 'Large group' }),
      energyUseGroup({ guid: 'small', name: 'Small group' }), energyUseGroup({ guid: 'empty', name: 'Empty group' })];
    const linkedMeterGroup = getNewIdbUtilityMeterGroup('Energy', 'Main electricity', 'facility-a', 'account-a');
    const large = Array.from({ length: 10 }, (_, index) => energyUseItem({ guid: `large-${index}`, energyUseGroupId: 'large' }));
    const small = Array.from({ length: 2 }, (_, index) => energyUseItem({ guid: `small-${index}`, energyUseGroupId: 'small', equipmentType: 'Fan',
      utilityMeterGroupIds: [linkedMeterGroup.guid], utilityData: [energyUseSource({ energySource: 'Natural Gas',
        energyUse: [{ year: 2026, energyUse: 0, overrideEnergyUse: true, energyUseUnit: 'kWh' }] })] }));
    entries.set(buildEnergyUseInventory('account-a', facilities, [...large, ...small], savedGroups, [linkedMeterGroup]));
    groups.set(buildEnergyUseGroups('account-a', facilities, savedGroups, entries()));
    fixture.detectChanges();

    const names = () => component.tiles().map(tile => tile.name);
    component.sortColumn('items');
    expect(names()).toEqual(['Empty group', 'Small group', 'Large group']);
    expect(component.tiles().map(tile => tile.energyUseGroupSnapshot?.items.length)).toEqual([0, 2, 10]);
    component.sortColumn('items');
    expect(names()).toEqual(['Large group', 'Small group', 'Empty group']);
    component.sortColumn('year');
    expect(names()).toEqual(['Large group', 'Small group', 'Empty group']);
    component.sortColumn('year');
    expect(names()).toEqual(['Small group', 'Large group', 'Empty group']);
    expect(component.tiles()[0].energyUseGroupSnapshot).toMatchObject({
      categories: ['Fan'], sources: ['Natural Gas'], years: [2026],
      meterGroups: [{ label: 'Main electricity', route: expect.arrayContaining(['meter-grouping', linkedMeterGroup.guid]) }]
    });
    const unresolvedMeterGroup = component.tiles()[1].energyUseGroupSnapshot?.meterGroups?.[0];
    expect(unresolvedMeterGroup?.label).toBe('Meter group unavailable');
    expect(unresolvedMeterGroup?.route).toBeUndefined();

    component.filtersForm.controls.category.setValue('Fan');
    expect(names()).toEqual(['Small group']);
  });
  it('reports rejected navigation', async () => {
    const { fixture, component } = setup();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockRejectedValue(new Error('failed'));
    component.navigateRoute(['/missing']); await Promise.resolve(); await Promise.resolve(); await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('could not be opened');
  });
});
