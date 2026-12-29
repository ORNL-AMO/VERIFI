import { page, userEvent } from 'vitest/browser';
import { getInstanceByDom } from 'echarts/core';
import { FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } from '../facility-predictors.providers';
import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { SessionStorageService } from 'ngx-webstorage';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { FacilityPredictorsWorkspaceService } from '../facility-predictors-workspace.service';
import { PredictorWorkbenchComponent } from '../predictor-workbench/predictor-workbench.component';
import { PredictorWorkbenchContextService } from '../predictor-workbench/predictor-workbench-context.service';
import { PredictorWorkbenchDataComponent } from '../predictor-workbench/data/predictor-workbench-data.component';
import { WeatherPredictorWorkbenchComponent } from '../weather-predictor-workbench/weather-predictor-workbench.component';
import { WeatherPredictorWorkbenchContextService } from '../weather-predictor-workbench/weather-predictor-workbench-context.service';
import { inventoryNavigation, inventoryWorkspace } from './predictor-inventory.testing';

describe('Predictor workbench identity and sticky facts in Chromium', () => {
  it('renders both monthly predictor charts without overflowing a narrow workbench', async () => {
    await page.viewport(390, 800);
    const snapshot = visualizationSnapshot();
    const facility = snapshot.facilities[0];
    const predictor = { ...getNewIdbPredictor(snapshot.account.guid, facility.guid), name: 'Production', unit: 'tons' };
    const predictorData = [1, 2, 4].map(month => ({
      ...getNewIdbPredictorData(predictor), month, year: 2025, amount: month === 1 ? 0.000000004 : month * 100 + 0.125
    }));
    const paramMap = convertToParamMap({});
    TestBed.configureTestingModule({
      imports: [PredictorWorkbenchDataComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap, data: {} }, paramMap: of(paramMap) } },
        { provide: PredictorWorkbenchContextService, useValue: { predictor: () => predictor } },
        { provide: FacilityPredictorsWorkspaceService, useValue: { facility: () => facility } },
        { provide: AccountWorkspaceStore, useValue: { snapshot: () => ({ ...snapshot, predictors: [predictor], predictorData }) } }
      ]
    });
    const fixture = TestBed.createComponent(PredictorWorkbenchDataComponent);
    const root = document.createElement('main');
    root.className = 'v1-root';
    root.style.width = 'min(100%, 390px)';
    root.append(fixture.nativeElement);
    document.body.append(root);
    try {
      fixture.detectChanges();
      await vi.waitFor(() => {
        expect(root.querySelector('.v1-meter-results-chart__chart canvas')).not.toBeNull();
        expect(root.querySelector('.monthly-patterns-chart canvas')).not.toBeNull();
      });
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
      const accessibleData = root.querySelector('.v1-meter-results-chart__accessible-data')?.textContent;
      expect(accessibleData).toContain('Mar 2025');
      expect(accessibleData).toContain('200.125 tons');
      expect(root.querySelector('app-monthly-patterns-chart table')?.textContent).toContain('0.000000004 tons');
      const chartHost = root.querySelector<HTMLElement>('.v1-meter-results-chart__chart')!;
      const chart = getInstanceByDom(chartHost)!;
      const [x, y] = chart.convertToPixel({ seriesIndex: 0 }, [1, 200.125]) as number[];
      await userEvent.hover(chartHost.querySelector('canvas')!, { position: { x, y } });
      await vi.waitFor(() => expect(chartHost.querySelector('.v1-chart-tooltip')?.textContent).toContain('Production: 200.125 tons'));
      const bars = root.querySelector<HTMLButtonElement>('[aria-label="Show Production as bars"]')!;
      bars.focus();
      await userEvent.keyboard('{Enter}');
      fixture.detectChanges();
      expect(bars.getAttribute('aria-pressed')).toBe('true');
    } finally {
      fixture.destroy();
      root.remove();
    }
  });

  for (const weather of [false, true]) it(`keeps ${weather ? 'weather' : 'standard'} identity and tabs connected as facts collapse`, async () => {
    await page.viewport(1100, 850);
    const workspace = inventoryWorkspace();
    const context = { predictor: computed(() => workspace.predictors()[0]), card: computed(() => workspace.predictorCards()[0]),
      group: computed(() => workspace.weatherStationGroups()[0]), predictors: computed(() => workspace.weatherStationGroups()[0].predictors),
      findings: () => [], notFound: () => false, creating: () => false };
    const component = weather ? WeatherPredictorWorkbenchComponent : PredictorWorkbenchComponent;
    TestBed.configureTestingModule({ imports: [component], providers: [provideRouter([]),
      { provide: ActivatedRoute, useValue: { firstChild: { snapshot: { data: {} } }, snapshot: { data: {} } } },
      { provide: SessionStorageService, useValue: { retrieve: () => null, store: vi.fn() } },
      { provide: FacilityPredictorsWorkspaceService, useValue: { ...workspace, standardPredictorCards: computed(() => workspace.predictorCards().filter(item => item.predictor.predictorType !== 'Weather')) } },
      { provide: WorkspaceNavigationService, useValue: inventoryNavigation }] });
    if (weather) TestBed.overrideComponent(WeatherPredictorWorkbenchComponent, { set: { providers: [{ provide: WeatherPredictorWorkbenchContextService, useValue: context }] } });
    else TestBed.overrideComponent(PredictorWorkbenchComponent, { set: { providers: [{ provide: PredictorWorkbenchContextService, useValue: context }] } });
    const root = document.createElement('main'); root.className = 'v1-root'; Object.assign(root.style, { height: '420px', width: 'min(1000px,100%)', overflow: 'auto', minHeight: '0' }); document.body.append(root);
    const fixture = weather ? TestBed.overrideComponent(WeatherPredictorWorkbenchComponent, { remove: { providers: FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } }).createComponent(WeatherPredictorWorkbenchComponent) : TestBed.overrideComponent(PredictorWorkbenchComponent, { remove: { providers: FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } }).createComponent(PredictorWorkbenchComponent);
    root.append(fixture.nativeElement); fixture.detectChanges();
    expect(getComputedStyle(fixture.nativeElement).paddingLeft).toBe(`${1.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)}px`);
    expect(getComputedStyle(fixture.nativeElement).paddingRight).toBe(`${1.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)}px`);
    await page.viewport(390, 800); fixture.detectChanges();
    expect(getComputedStyle(fixture.nativeElement).paddingLeft).toBe(`${parseFloat(getComputedStyle(document.documentElement).fontSize)}px`);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    await page.viewport(1100, 850);
    const filler = document.createElement('div'); filler.style.height = '1200px'; fixture.nativeElement.append(filler);
    const facts = root.querySelector<HTMLElement>(weather ? '#v1-weather-workbench-facts' : '#v1-predictor-workbench-facts')!;
    const toggle = root.querySelector<HTMLButtonElement>('app-data-workbench-facts-toggle button')!;
    expect(facts.hidden).toBe(true); expect(root.querySelectorAll('app-page-identity nav a')).toHaveLength(2);
    expect(root.querySelector('app-data-workbench-tabs')).not.toBeNull();
    toggle.click(); fixture.detectChanges(); expect(facts.hidden).toBe(false);
    root.scrollTop = 150; await vi.waitFor(() => { fixture.detectChanges(); expect(facts.hidden).toBe(true); });
    expect(TestBed.inject(WorkbenchLayoutService).factsExpanded()).toBe(false);
    toggle.click(); fixture.detectChanges(); expect(facts.hidden).toBe(false);
    fixture.destroy(); root.remove();
  });
});
