import { energyUseGroup, energyUseItem } from '@app/v1/data/energy-uses/energy-uses.testing';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { TestBed } from '@angular/core/testing';
import { presentFindings } from '@app/v1/status/status.catalog';
import { makeFinding } from '@app/v1/status/status.models';
import { DataNavComponent } from './data-nav.component';
import { setupSectionNavTest, activeLinks, meterChildLinks, groupChildLinks, predictorChildLinks, meterNav } from '../section-nav-test.helpers';

describe('DataNavComponent', () => {
  it('stops sidebar links at groups even with 100 groups and 1,000 items', () => {
    state.contextMode.set('facility'); state.selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    state.activeSection.set('data'); state.activeDetail.set('energy-uses');
    state.activeEnergyUseGroupGuid.set('group-0'); state.activeEnergyUseGuid.set('energy-999');
    state.energyUseGroups.set(Array.from({ length: 100 }, (_, index) => energyUseGroup({ guid: `group-${index}`, name: `Group ${index}` })));
    state.energyUses.set(Array.from({ length: 1000 }, (_, index) => energyUseItem({ guid: `energy-${index}`, energyUseGroupId: 'group-0' })));
    const fixture = TestBed.createComponent(DataNavComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.v1-nav__nested-items a')).toHaveLength(0);
    expect(root.querySelector('[aria-current="page"]')?.textContent).toContain('Group 0');
    expect(root.querySelectorAll('#v1-energy-use-nav-items-facility-a a')).toHaveLength(100);
    expect(root.querySelector('[aria-label="Show items in Group 0"]')).toBeNull();
  });

  let state: ReturnType<typeof setupSectionNavTest>;
  beforeEach(() => { state = setupSectionNavTest(); });

  it('lists scoped energy uses with canonical destinations and active item highlighting', () => {
    state.contextMode.set('facility'); state.selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    state.activeSection.set('data'); state.activeDetail.set('energy-uses'); state.activeEnergyUseGuid.set('energy-a'); state.activeEnergyUseGroupGuid.set('group-a');
    state.energyUseGroups.set([energyUseGroup()]);
    state.energyUses.set([energyUseItem(), energyUseItem({ guid: 'energy-b', name: 'Boiler B' })]);
    const fixture = TestBed.createComponent(DataNavComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a')];
    expect(links.filter(link => link.textContent?.trim() === 'Energy Uses')).toHaveLength(1);
    expect(links.find(link => link.textContent?.trim() === 'Energy Uses')?.getAttribute('href')).toContain('/data/portfolio/energy-uses?facility=facility-a');
    const item = links.find(link => link.textContent?.trim() === 'Production')!;
    expect(item.getAttribute('href')).toContain('/facility/facility-a/data/energy-uses/groups/group-a');
    expect(item.getAttribute('aria-current')).toBe('page');
    expect(links.filter(link => link.classList.contains('v1-nav__child')).map(link => link.textContent?.trim())).toEqual(['Production']);
  });

  it('omits Facilities in facility context while preserving its scoped resource links', () => {
    state.activeSection.set('data'); state.activeDetail.set('meter-grouping');
    state.contextMode.set('facility'); state.selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    const fixture = TestBed.createComponent(DataNavComponent); fixture.detectChanges();
    const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a')];
    expect(links.some(link => link.textContent?.trim() === 'Facilities')).toBe(false);
    expect(links.find(link => link.textContent?.trim() === 'Meters')?.getAttribute('href')).toContain('facility=facility-a');
  });

  it('clears facility scope on the Facilities link while retaining it for resource inventories', () => {
    const navigation = TestBed.inject(WorkspaceNavigationService);
    vi.spyOn(navigation, 'inventoryScopeQuery').mockReturnValue({ facility: 'facility-b' });
    state.activeSection.set('data'); state.activeDetail.set('portfolio');
    const fixture = TestBed.createComponent(DataNavComponent); fixture.detectChanges();
    const links = [...fixture.nativeElement.querySelectorAll('.v1-nav__link')] as HTMLAnchorElement[];
    const facilities = links.find(link => link.textContent?.trim() === 'Facilities')!;
    expect(facilities.getAttribute('href')).not.toContain('facility=');
    expect(links.find(link => link.textContent?.trim() === 'Meters')!.getAttribute('href')).toContain('facility=facility-b');
  });

  it('shows account portfolio and fuels custom data navigation when the Data rail section is active', () => {
    const { activeSection, account, activeDetail } = state;
    activeSection.set('data');
    activeDetail.set('portfolio');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Account Data');
    expect(fixture.nativeElement.textContent).toContain('Facilities');
    expect(fixture.nativeElement.textContent).toContain('Custom Database Items');
    expect(fixture.nativeElement.textContent).toContain('Fuels');
    expect(fixture.nativeElement.textContent).not.toContain('Grid Factors');
    expect(fixture.nativeElement.textContent).not.toContain('Global Warming Potentials');
    expect(fixture.nativeElement.textContent).not.toContain('Account Settings');
  });

  it('links every portfolio destination in the sidebar and highlights its existing URL', () => {
    state.activeSection.set('data');
    state.activeDetail.set('portfolio');
    state.activePortfolioTab.set('meters');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const links = Array.from<HTMLAnchorElement>(fixture.nativeElement.querySelectorAll('.v1-nav__link'));
    expect(links.slice(0, 4).map(link => link.textContent?.trim())).toEqual(['Facilities', 'Meters', 'Predictors', 'Energy Uses']);
    expect(activeLinks(fixture.nativeElement).map(link => link.textContent?.trim())).toEqual(['Meters']);
    expect(links[1].getAttribute('href')).toContain('/account/account-a/data/portfolio/meters');
    expect(links.some(link => /Analyses|Reports/.test(link.textContent ?? ''))).toBe(false);
    state.activePortfolioTab.set('predictors');
    fixture.detectChanges();
    expect(activeLinks(fixture.nativeElement).map(link => link.textContent?.trim())).toEqual(['Predictors']);
  });

  it('shows emissions custom data navigation only when emissions display is enabled', () => {
    const { activeSection, account, activeDetail } = state;
    account.set({ guid: 'account-a', name: 'Account A', displayEmissions: true });
    activeSection.set('data');
    activeDetail.set('custom-grid-factors');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Grid Factors');
    expect(fixture.nativeElement.textContent).toContain('Fuels');
    expect(fixture.nativeElement.textContent).toContain('Global Warming Potentials');
    expect(activeLinks(fixture.nativeElement).map(link => link.textContent?.trim())).toEqual(['Grid Factors']);
  });

  it('shows facility data navigation in facility context', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('predictors');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Facility Data');
    expect(fixture.nativeElement.textContent).toContain('Meters');
    expect(fixture.nativeElement.textContent).toContain('Meter Grouping');
    expect(fixture.nativeElement.textContent).toContain('Predictors');
    expect(fixture.nativeElement.textContent).toContain('Energy Uses');
    expect(fixture.nativeElement.textContent).not.toContain('Custom Database Items');
    expect(activeLinks(fixture.nativeElement).map(link => link.textContent?.trim())).toEqual(['Predictors']);
  });

  it('marks Meter Grouping active as its own facility data item', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meter-grouping');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(activeLinks(element).map(link => link.textContent?.trim())).toEqual(['Meter Grouping']);
    expect(activeLinks(element)[0].getAttribute('href')).toContain('/v1/workspace/facility/facility-a/data/meter-grouping');
  });

  it('shows sorted meter group links under Meter Grouping on group routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, facilityMeterGroups } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meter-grouping');
    facilityMeterGroups.set([
      { guid: 'group-water', name: 'Water Group' },
      { guid: 'group-electric', name: 'Electric Group' }
    ]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    const toggle = element.querySelector<HTMLButtonElement>('.v1-nav__child-toggle');
    const childLinks = groupChildLinks(element);

    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(childLinks.map(link => link.querySelector('span')?.textContent?.trim())).toEqual(['Electric Group', 'Water Group']);
    expect(fixture.componentInstance.groups()[1].children.map(group => group.icon)).toEqual(['meterGroupItem', 'meterGroupItem']);
    expect(childLinks[0].getAttribute('href')).toContain('/v1/workspace/facility/facility-a/data/meter-grouping/group-electric/monthly-table');
    expect(activeLinks(element).map(link => link.textContent?.trim())).toEqual(['Meter Grouping']);
  });

  it('marks an individual meter group link active on group workbench routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, activeMeterGroupGuid, facilityMeterGroups } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meter-grouping');
    activeMeterGroupGuid.set('group-water');
    facilityMeterGroups.set([
      { guid: 'group-electric', name: 'Electric Group' },
      { guid: 'group-water', name: 'Water Group' }
    ]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    const currentLinks = Array.from<HTMLAnchorElement>(element.querySelectorAll('[aria-current="page"]'));

    expect(currentLinks).toHaveLength(1);
    expect(currentLinks[0].textContent).toContain('Water Group');
    expect(currentLinks[0].classList.contains('v1-nav__child')).toBe(true);
  });

  it('shows sorted meter links under an expanded meters parent on meter routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, facilityMeters } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    facilityMeters.set([
      meterNav('meter-gas', 'Gas Backup', 'Natural Gas'),
      meterNav('meter-electric', 'Electric Main', 'Electricity')
    ]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    const toggle = element.querySelector<HTMLButtonElement>('.v1-nav__child-toggle');
    const childLinks = meterChildLinks(element);

    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(childLinks.map(link => link.querySelector('span')?.textContent?.trim())).toEqual(['Electric Main', 'Gas Backup']);
    expect(fixture.componentInstance.groups()[0].children.map(meter => meter.icon)).toEqual(['electricity', 'naturalGas']);
    expect(childLinks[0].getAttribute('href')).toContain('/v1/workspace/facility/facility-a/data/meters/meter-electric/settings');
    expect(activeLinks(element).map(link => link.textContent?.trim())).toEqual(['Meters']);
  });

  it('collapses and re-expands meter links on meter routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, facilityMeters } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    facilityMeters.set([meterNav('meter-electric', 'Electric Main')]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    const toggle = element.querySelector<HTMLButtonElement>('.v1-nav__child-toggle');
    expect(meterChildLinks(element)).toHaveLength(1);

    toggle?.click();
    fixture.detectChanges();

    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(meterChildLinks(element)).toHaveLength(0);

    toggle?.click();
    fixture.detectChanges();

    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(meterChildLinks(element)).toHaveLength(1);
  });

  it('keeps meter child links collapsed outside Meters routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, facilityMeters } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meter-grouping');
    facilityMeters.set([meterNav('meter-electric', 'Electric Main')]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector<HTMLButtonElement>('.v1-nav__child-toggle')).toBeNull();
    expect(meterChildLinks(element)).toHaveLength(0);
    expect(activeLinks(element).map(link => link.textContent?.trim())).toEqual(['Meter Grouping']);

    selectedFacility.set({ guid: 'facility-b', name: 'Facility B' });
    fixture.detectChanges();

    expect(meterChildLinks(element)).toHaveLength(0);
  });

  it('marks an individual meter link active on meter workbench routes', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, activeMeterGuid, facilityMeters } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    activeMeterGuid.set('meter-gas');
    facilityMeters.set([
      meterNav('meter-electric', 'Electric Main'),
      meterNav('meter-gas', 'Gas Backup', 'Natural Gas')
    ]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    const currentLinks = Array.from<HTMLAnchorElement>(element.querySelectorAll('[aria-current="page"]'));

    expect(currentLinks).toHaveLength(1);
    expect(currentLinks[0].textContent).toContain('Gas Backup');
    expect(currentLinks[0].classList.contains('v1-nav__child')).toBe(true);
  });

  it.each(['meter', 'predictor'] as const)('leaves %s sidebar links free of validation counts', kind => {
    const { activeSection, contextMode, selectedFacility, activeDetail, facilityMeters, facilityPredictors, statusState, statusItems } = state;
    const resource = kind === 'meter' ? 'Meters' : 'Predictors';
    const name = kind === 'meter' ? 'Electric Main' : 'Production';
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set(resource.toLowerCase());
    if (kind === 'meter') facilityMeters.set([meterNav('item-a', name)]);
    else facilityPredictors.set([{ guid: 'item-a', name }]);
    const entity = { kind, guid: 'item-a', name, accountGuid: 'account-a', facilityGuid: 'facility-a' };
    statusItems.set(presentFindings([
      kind === 'meter'
        ? makeFinding('meter.configuration.invalid', 'error', 'configuration', entity, { fields: ['name'] })
        : makeFinding('predictor.data.duplicate-month', 'error', 'quality', entity, { count: 1 }),
      makeFinding(`${kind}.currency.stale`, 'warning', 'currency', entity, { latestPeriod: '2026-01', thresholdMonths: 3 })
    ]));

    const fixture = TestBed.createComponent(DataNavComponent);
    const root: HTMLElement = fixture.nativeElement;
    for (const status of ['ready', 'evaluating', 'error'] as const) {
      statusState.set(status);
      fixture.detectChanges();
      const child = root.querySelector<HTMLAnchorElement>('.v1-nav__child');
      const parent = child?.closest('app-resource-nav-group')?.querySelector('a');
      expect(parent?.textContent?.trim()).toBe(resource);
      expect(child?.textContent?.trim()).toBe(name);
      expect(child?.getAttribute('href')).toContain(`/data/${resource.toLowerCase()}/item-a/settings`);
      expect(root.querySelector('app-status-evaluation-message, .compact-status, .v1-alert')).toBeNull();
    }
  });

  it('does not show a meter child toggle when there are no meters', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.v1-nav__child-toggle')).toBeNull();
    expect(meterChildLinks(element)).toHaveLength(0);
  });

  it('shows sorted, collapsible predictor links and marks the selected predictor active', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, activePredictorGuid, facilityPredictors } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('predictors');
    activePredictorGuid.set('predictor-z');
    facilityPredictors.set([
      { guid: 'predictor-z', name: 'Zulu Output' },
      { guid: 'predictor-a', name: 'Alpha Output' }
    ]);
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const toggle = element.querySelector<HTMLButtonElement>('[aria-label="Hide predictor links"]');

    expect(predictorChildLinks(element).map(link => link.textContent?.trim())).toEqual(['Alpha Output', 'Zulu Output']);
    expect(predictorChildLinks(element)[0].getAttribute('href')).toContain('/data/predictors/predictor-a/settings');
    expect(element.querySelector('[aria-current="page"]')?.textContent).toContain('Zulu Output');

    toggle?.click();
    fixture.detectChanges();
    expect(predictorChildLinks(element)).toHaveLength(0);
  });

  it('groups weather predictors by station and lists the station outputs', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail, activeWeatherPredictorGroupKey, facilityPredictors, statusItems } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('predictors');
    activeWeatherPredictorGroupKey.set('station:KORD');
    const weatherPredictors = [
      { guid: 'cdd', name: 'CDD 65', predictorType: 'Weather', weatherStationId: 'KORD', weatherStationName: 'Chicago O’Hare', weatherDataType: 'CDD' },
      { guid: 'hdd', name: 'HDD 60', predictorType: 'Weather', weatherStationId: 'KORD', weatherStationName: 'Chicago O’Hare', weatherDataType: 'HDD' },
      { guid: 'humidity', name: 'Relative Humidity', predictorType: 'Weather', weatherStationId: 'KORD', weatherStationName: 'Chicago O’Hare', weatherDataType: 'relativeHumidity' }
    ];
    facilityPredictors.set([
      ...weatherPredictors,
      { guid: 'production', name: 'Production', predictorType: 'Standard' }
    ]);
    statusItems.set(presentFindings([makeFinding('predictor.weather.warning', 'warning', 'quality', {
      kind: 'predictor', guid: 'cdd', name: 'CDD 65', accountGuid: 'account-a', facilityGuid: 'facility-a'
    })]));

    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const links = predictorChildLinks(fixture.nativeElement);

    expect(links).toHaveLength(2);
    expect(links[0].textContent?.trim()).toBe('Chicago O’Hare');
    expect(links[0].getAttribute('href')).toContain('/predictors/weather/station:KORD/setup');
    expect(links[0].getAttribute('aria-current')).toBe('page');
    expect(links[1].textContent).toContain('Production');
    const outputs = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.v1-nav__weather-output'));
    expect(outputs.map(output => output.textContent?.trim())).toEqual(['CDD 65', 'HDD 60', 'Relative Humidity']);
    expect(outputs).toHaveLength(3);
    expect(fixture.nativeElement.querySelectorAll('.v1-nav__weather-outputs a')).toHaveLength(0);
    expect(outputs.every(output => output.querySelector('app-ui-icon'))).toBe(true);
    expect(links[0].getAttribute('title')).toBe('Chicago O’Hare');
  });

  it('does not show a predictor child toggle when there are no predictors', () => {
    const { activeSection, contextMode, selectedFacility, activeDetail } = state;
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('predictors');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[aria-label$="predictor links"]')).toBeNull();
  });

  it('links account custom data from the single-facility Data sidebar', () => {
    const { activeSection, contextMode, selectedFacility, account, isSingleSiteWorkspace, activeDetail } = state;
    isSingleSiteWorkspace.set(true);
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.textContent).toContain('Data');
    expect(element.textContent).toContain('Custom Database Items');
    expect(element.textContent).toContain('Fuels');
    expect(element.textContent).not.toContain('Grid Factors');
    expect(element.textContent).not.toContain('Global Warming Potentials');
    const fuelLink = element.querySelector<HTMLAnchorElement>('a[href$="/data/custom-fuels"]');
    expect(fuelLink?.getAttribute('href')).toBe('/v1/workspace/facility/facility-a/data/custom-fuels');
    expect(fuelLink?.classList.contains('active')).toBe(false);
    expect(fuelLink?.hasAttribute('aria-current')).toBe(false);

    activeDetail.set('custom-fuels');
    fixture.detectChanges();

    expect(fuelLink?.classList.contains('active')).toBe(true);
    expect(fuelLink?.getAttribute('aria-current')).toBe('page');
  });

  it('includes emissions custom data in the single-facility sidebar when emissions display is enabled', () => {
    const { activeSection, contextMode, selectedFacility, account, isSingleSiteWorkspace, activeDetail } = state;
    account.set({
      guid: 'account-a',
      name: 'Account A',
      isSingleFacilityCompany: true,
      displayEmissions: true
    });
    isSingleSiteWorkspace.set(true);
    contextMode.set('facility');
    selectedFacility.set({ guid: 'facility-a', name: 'Facility A' });
    activeSection.set('data');
    activeDetail.set('meters');
    const fixture = TestBed.createComponent(DataNavComponent);
    fixture.detectChanges();
    const links = Array.from<HTMLAnchorElement>(
      fixture.nativeElement.querySelectorAll('.v1-nav__subgroup a')
    );

    expect(links.map(link => link.textContent?.trim())).toEqual([
      'Grid Factors',
      'Fuels',
      'Global Warming Potentials'
    ]);
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/v1/workspace/facility/facility-a/data/custom-grid-factors',
      '/v1/workspace/facility/facility-a/data/custom-fuels',
      '/v1/workspace/facility/facility-a/data/custom-gwps'
    ]);
  });

});
