import { FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } from '../facility-predictors.providers';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { presentFindings } from '@app/v1/status/status.catalog';
import { makeFinding } from '@app/v1/status/status.models';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { FacilityPredictorsWorkspaceService } from '../facility-predictors-workspace.service';
import { WeatherPredictorWorkbenchContextService } from './weather-predictor-workbench-context.service';
import { WeatherPredictorWorkbenchComponent } from './weather-predictor-workbench.component';

describe('WeatherPredictorWorkbenchComponent', () => {
  it('renders and routes output tabs and keeps warnings visible when facts collapse', () => {
    const events = new Subject<unknown>();
    const navigate = vi.fn();
    const factsExpanded = signal(true);
    const weatherEntity = (guid: string, name: string) => ({
      kind: 'predictor' as const, guid, name, accountGuid: 'account-a', facilityGuid: 'facility-a'
    });
    const group = signal<any>({
      routeKey: 'station:KORD',
      stationId: 'KORD',
      stationName: 'Chicago O’Hare',
      predictors: [
        { guid: 'weather-a', name: 'HDD 65', predictorType: 'Weather' },
        { guid: 'weather-b', name: 'CDD 70', predictorType: 'Weather' }
      ],
      predictorCards: [
        {
          predictor: { guid: 'weather-a', name: 'HDD 65' }, icon: 'thermometerSnowflake',
          weatherTypeLabel: 'Heating degree days', baseTemperatureLabel: '65°F heating base'
        },
        {
          predictor: { guid: 'weather-b', name: 'CDD 70' }, icon: 'thermometerSun',
          weatherTypeLabel: 'Cooling degree days', baseTemperatureLabel: '70°F cooling base'
        }
      ],
      predictorSummary: 'Heating degree days, Cooling degree days',
      readingCount: 24,
      firstReadingLabel: 'Jan 2025',
      latestReadingLabel: 'Dec 2026',
      statusTone: 'warning',
      statusLabel: 'Needs review',
      statusFindings: presentFindings([
        makeFinding('predictor.weather.warning', 'warning', 'quality', weatherEntity('weather-a', 'HDD 65')),
        makeFinding('predictor.weather.warning', 'warning', 'quality', weatherEntity('weather-b', 'CDD 70')),
        makeFinding('predictor.quality.outlier', 'warning', 'quality', weatherEntity('weather-b', 'CDD 70'), {
          count: 1, periods: ['2025-12']
        })
      ])
    });
    const qualitySnapshot = {
      data: { weatherTab: 'quality', predictorTab: '' },
      paramMap: { get: (key: string) => key === 'predictorGuid' ? 'weather-b' : null },
      firstChild: null
    };
    const routeSnapshot = {
      data: {},
      firstChild: { data: {}, firstChild: qualitySnapshot }
    };
    const context = {
      creating: signal(false), group, predictors: signal(group().predictors),
      readings: signal([]), notFound: signal(false)
    };
    TestBed.configureTestingModule({
      imports: [WeatherPredictorWorkbenchComponent],
      providers: [
        {
          provide: Router,
          useValue: {
            events,
            navigate,
            createUrlTree: vi.fn(() => ({})),
            serializeUrl: vi.fn(() => '/account/predictors')
          }
        },
        { provide: ActivatedRoute, useValue: { snapshot: routeSnapshot } },
        {
          provide: WorkspaceNavigationService,
          useValue: {
            isSingleSiteWorkspace: signal(false),
            facilityInventoryLink(facilityGuid: string, resource: string) {
              return this.isSingleSiteWorkspace() ? { route: ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', resource], queryParams: {} }
                : { route: ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', resource], queryParams: { facility: facilityGuid } };
            },
            accountDataReturnRoute: () => ['/account', 'data'],
            openFacilityInventory: (guid: string, resource: string) => TestBed.inject(Router).navigate(['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', resource], { queryParams: { facility: guid } }),
          facilityDataToolRoute: () => ['/facility', 'predictors'],
            facilityPredictorRoute: (_facility: string, predictor: string, tab: string) =>
              ['/predictors', predictor, tab],
            facilityWeatherPredictorRoute: (_facility: string, key: string, tab = 'setup') => ['/weather', key, tab],
            facilityWeatherPredictorDataRoute: (_facility: string, key: string, predictor: string, tab: string) =>
              ['/weather', key, 'outputs', predictor, tab],
            facilityWeatherPredictorQualityRoute: (_facility: string, key: string, predictor: string) =>
              ['/weather', key, 'quality', predictor]
          }
        },
        { provide: WorkspaceStatusService, useValue: { predictorFindings: vi.fn(() => []) } },
        {
          provide: WorkbenchLayoutService,
          useValue: { factsExpanded, toggleFacts: () => factsExpanded.update(expanded => !expanded) }
        },
        {
          provide: WeatherPredictorWorkbenchContextService,
          useValue: context
        },
        {
          provide: FacilityPredictorsWorkspaceService,
          useValue: {
            statusState: signal('ready'),
            account: signal({ guid: 'account-a', name: 'Account A' }),
            facility: signal({ guid: 'facility-a', name: 'Facility A' }),
            creatingWeatherGroup: signal(false),
            selectedWeatherGroup: group,
            selectedWeatherPredictors: signal(group().predictors),
            standardPredictorCards: signal([{
              predictor: { guid: 'standard-a', name: 'Production' }, icon: 'package'
            }]),
            weatherStationGroups: signal([group()]),
            weatherGroupNotFound: signal(false)
          }
        }
      ]
    });
    TestBed.overrideComponent(WeatherPredictorWorkbenchComponent, {
      set: { providers: [{ provide: WeatherPredictorWorkbenchContextService, useValue: context }] }
    });
    const fixture = TestBed.overrideComponent(WeatherPredictorWorkbenchComponent, { remove: { providers: FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } }).createComponent(WeatherPredictorWorkbenchComponent);
    fixture.detectChanges();
    const singleSite = TestBed.inject(WorkspaceNavigationService).isSingleSiteWorkspace as ReturnType<typeof signal<boolean>>;
    const portfolioCrumbs = fixture.componentInstance.breadcrumbs();
    singleSite.set(true); fixture.detectChanges();
    expect(fixture.componentInstance.breadcrumbs()).toEqual([{ label: 'Predictors', icon: 'predictor', route: ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', 'predictors'], queryParams: {} }]);
    expect(fixture.nativeElement.querySelector('app-page-identity')?.textContent).not.toContain('Account A');
    singleSite.set(false); fixture.detectChanges();
    expect(fixture.componentInstance.breadcrumbs()).toEqual(portfolioCrumbs);

    expect(fixture.componentInstance.activeTab()).toBe('quality:weather-b');
    const tabs = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.v1-data-tabs__tab')];
    expect(tabs.map(tab => [...tab.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent).join('').trim())).toEqual([
      'Setup', 'Readings', 'HDD 65 Data', 'HDD 65 Quality', 'CDD 70 Data', 'CDD 70 Quality'
    ]);
    expect(fixture.nativeElement.querySelector('.weather-workbench__sticky app-data-workbench-tabs')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-current="page"]')?.textContent).toContain('CDD 70 Quality');
    expect(fixture.nativeElement.querySelector('.weather-workbench__predictors')?.textContent).toContain('HDD 65');
    expect(fixture.nativeElement.querySelector('.weather-workbench__predictors')?.textContent).toContain('CDD 70');
    expect(fixture.nativeElement.querySelectorAll('.v1-data-workbench-actions .v1-chip')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.v1-data-workbench-actions')?.textContent).toContain('Has warnings');
    expect(fixture.nativeElement.textContent).not.toContain('output');
    expect(fixture.nativeElement.querySelector('.v1-data-workbench-status-notes')?.textContent)
      .toContain('Readings: Review weather data — 2 predictors: CDD 70, HDD 65');
    expect(fixture.nativeElement.querySelector('.v1-data-workbench-status-notes')?.textContent)
      .toContain('CDD 70 Quality: Review predictor outliers');
    expect(fixture.componentInstance.tabAttention().readings?.total).toBe(2);
    expect(fixture.componentInstance.tabAttention()['quality:weather-b']?.total).toBe(1);

    const workbench = fixture.nativeElement as HTMLElement;
    const factsToggle = workbench.querySelector<HTMLButtonElement>('[aria-controls="v1-weather-workbench-facts"]')!;
    factsToggle.click();
    fixture.detectChanges();
    expect(factsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(workbench.querySelector<HTMLElement>('#v1-weather-workbench-facts')?.hidden).toBe(true);
    const warnings = workbench.querySelector('[aria-label="Weather station checks needing review"]');
    expect(warnings?.textContent).toContain('Readings: Review weather data');
    expect(warnings?.closest('[hidden]')).toBeNull();

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.v1-data-workbench-switcher-toggle')?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.v1-data-workbench-switcher-menu')?.textContent)
      .toContain('Production');
    fixture.componentInstance.switchStandardPredictor('standard-a');
    expect(navigate).toHaveBeenLastCalledWith(['/predictors', 'standard-a', 'quality']);

    fixture.componentInstance.openTab('quality:weather-a');
    expect(navigate).toHaveBeenLastCalledWith(['/weather', 'station:KORD', 'quality', 'weather-a']);

    fixture.componentInstance.openTab('readings');
    expect(navigate).toHaveBeenLastCalledWith(['/weather', 'station:KORD', 'readings']);

    qualitySnapshot.data.weatherTab = 'readings';
    events.next(new NavigationEnd(1, '', '/weather/station%3AKORD/readings'));
    expect(fixture.componentInstance.activeTab()).toBe('readings');

    fixture.componentInstance.openTab('data:weather-b');
    expect(navigate).toHaveBeenLastCalledWith(['/weather', 'station:KORD', 'outputs', 'weather-b', 'monthly-chart']);
    qualitySnapshot.data = { weatherTab: 'data', predictorTab: 'yearly' };
    events.next(new NavigationEnd(2, '', '/weather/station%3AKORD/outputs/weather-b/yearly'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-current="page"]')?.textContent).toContain('CDD 70 Data');
    fixture.componentInstance.openTab('data:weather-a');
    expect(navigate).toHaveBeenLastCalledWith(['/weather', 'station:KORD', 'outputs', 'weather-a', 'yearly']);
  });
});
