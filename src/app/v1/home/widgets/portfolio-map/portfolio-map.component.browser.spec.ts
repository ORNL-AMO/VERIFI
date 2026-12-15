import { Component, signal } from '@angular/core';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { echarts } from '@app/v1/shared/charts/echarts';
import { HOME_LAND_MAP } from '../../display/home-map-assets.service';
import land from '../../../../../assets/maps/home-land.json';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { page, userEvent, cdp } from 'vitest/browser';
import { HomeDashboardComponent } from '../../dashboard/dashboard.component';
import { HomePortfolioMapComponent, homePortfolioMapOption } from './portfolio-map.component';
import { HomeWidgetAdderComponent } from '../widget-adder/widget-adder.component';
import { HomeEditor } from '../../dashboard/editing/home-editor.service';
import { setupHome, homeRecord } from '../../testing/home-testing';
import { homeDefinition, homeOwnerState } from '@domain/home/testing/home-fixtures';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';
import { getNewIdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import type { HomeWidget } from '@domain/home/home-dashboard';

describe('Home optional portfolio maps in native Chromium', () => {
  afterEach(async () => {vi.restoreAllMocks(); await (cdp() as any).send('Emulation.setEmulatedMedia', {media: ''}); await page.viewport(1200, 900);});
  it('replaces varied scales with hidden inactive scales for constant, zero and unavailable data through the shared chart host', async () => {
    echarts.registerMap(HOME_LAND_MAP, land as unknown as Parameters<typeof echarts.registerMap>[1]);
    TestBed.configureTestingModule({imports: [MapScaleHost]});
    const fixture = TestBed.createComponent(MapScaleHost), root = fixture.nativeElement as HTMLElement; root.className = 'v1-root'; fixture.detectChanges();
    const host = root.querySelector<HTMLElement>('[data-map-scale]')!;
    const chart = () => echarts.getInstanceByDom(host)!;
    const varying = [{name: 'A', value: [-84, 36, 1]}, {name: 'B', value: [-74, 40, 100]}];
    for (const value of [50, 0, undefined]) {
      fixture.componentInstance.option.set(homePortfolioMapOption('Energy', 'kWh', varying, [])); fixture.detectChanges();
      await vi.waitFor(() => expect((chart()?.getOption()['visualMap'] as any[])?.[0]).toMatchObject({min: 1, max: 100, show: true}));
      fixture.componentInstance.option.set(homePortfolioMapOption('Energy', 'kWh', value === undefined ? [] : [{name: 'A', value: [-84, 36, value]}], [])); fixture.detectChanges();
      await vi.waitFor(() => expect((chart().getOption()['visualMap'] as any[])[0]).toMatchObject({min: value ?? 0, max: value ?? 0, show: false, seriesIndex: []}));
    }
    fixture.destroy();
  });
  it('uses bundled ZIP coordinates and real canonical work, retains every table row, and protects drafts/committed print', async () => {
    const {snapshot: initial, range} = homeUtilityFixture(), water = homeUtilityFixture('water').snapshot;
    const snapshot = {...initial, facilities: [{...initial.facilities[0], country: 'US', zip: '37830'}, {...initial.facilities[0], guid: 'empty', country: 'US', zip: '00000', name: 'Long facility name without a coordinate or saved utility values'}, {...initial.facilities[0], guid: 'no-value', country: 'US', zip: '10001', name: 'Located but no value'}, {...initial.facilities[0], guid: 'canada', country: 'CA', zip: '37830', name: 'Foreign-country ZIP not mapped'}],
      meters: [...initial.meters, ...water.meters.map(m => ({...m, guid: `water-${m.guid}`}))], meterData: [...initial.meterData, ...water.meterData.map(r => ({...r, guid: `water-${r.guid}`, meterId: `water-${r.meterId}`}))]};
    const {store, route} = setupHome(), base = {size: 'full' as const, visibility: 'always' as const};
    const widgets: HomeWidget[] = (['energy', 'water', 'cost'] as const).map(measure => ({...base, id: measure, kind: 'map', settings: {measure}}));
    const record = {...homeRecord('map'), definition: {...homeDefinition(widgets), defaults: {period: {kind: 'fixed' as const, ...range, basis: 'calendar' as const}}}};
    store.publish({...snapshot, savedVisualizations: [], homeDashboards: [record], homeOwners: [getNewIdbHomeOwner('account-a', {kind: 'account', guid: 'account-a'}, homeOwnerState(['map']))]}); route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/dashboard/map'));
    const NativeWorker = globalThis.Worker, workers = vi.spyOn(globalThis, 'Worker').mockImplementation(function(url, options) {const original = new URL(url, location.href), filename = original.pathname.split('/').at(-1)!; return new NativeWorker(/^worker-[\w-]+\.js$/.test(filename) ? new URL(`/${filename}`, original) : original, options);});
    const fetches = vi.spyOn(globalThis, 'fetch');
    const fixture = TestBed.createComponent(HomeDashboardComponent), root = fixture.nativeElement as HTMLElement; root.className = 'v1-root'; root.style.background = 'var(--v1-surface)'; root.style.color = 'var(--v1-text)'; fixture.detectChanges();
    const views = () => fixture.debugElement.queryAll(By.directive(HomePortfolioMapComponent)).map(item => item.componentInstance as HomePortfolioMapComponent);
    await vi.waitFor(() => {fixture.detectChanges(); expect(views()).toHaveLength(3); expect(views().every(v => v.current().state === 'ready' && v.assetState() === 'ready'), JSON.stringify(views().map(v => [v.current(), v.assetError()]))).toBe(true);}, {timeout: 15000});
    expect(workers).toHaveBeenCalledTimes(1); expect(fetches.mock.calls.filter(call => String(call[0]).includes('zip-long-lat.xlsx'))).toHaveLength(1);
    expect(views()[0].panels()[0]).toMatchObject({mapped: 2, observed: 1}); expect(views()[0].panels()[0].rows).toHaveLength(4); expect(views()[0].panels()[0].rows[0].metric?.total.value).toBeCloseTo(15);
    expect(views()[1].panels().map(p => p.direction)).toEqual(['Water Intake', 'Water Discharge']); expect(views()[1].panels()[1].rows[0].metric?.total.value).toBeCloseTo(-5);
    const pdf = await (cdp() as any).send('Page.printToPDF', {printBackground: true}); expect(pdf.data.length).toBeGreaterThan(1000);
    await vi.waitFor(() => {fixture.detectChanges(); expect(views().every(view => view.current().state === 'ready')).toBe(true);});
    expect(root.querySelectorAll('.map-table tbody tr')).toHaveLength(16); expect(root.textContent).toContain('Foreign-country ZIP not mapped');
    for (const dark of [false, true]) {root.classList.toggle('v1-theme-dark', dark); expect(textContrast(root.querySelector('td')!, root)).toBeGreaterThanOrEqual(4.5);}
    await page.viewport(390, 850); expect(root.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    const table = root.querySelector<HTMLElement>('.map-table')!;
    // Enter with the keyboard: programmatic focus alone inherits the browser's prior pointer/keyboard modality.
    table.focus(); await userEvent.tab({shift: true}); await userEvent.tab();
    expect(document.activeElement).toBe(table); expect(getComputedStyle(table).outlineStyle).toBe('solid');
    await userEvent.tab(); expect(document.activeElement?.textContent).toBe(initial.facilities[0].name);
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); fixture.detectChanges(); const adder = fixture.debugElement.query(By.directive(HomeWidgetAdderComponent)).componentInstance as HomeWidgetAdderComponent;
    adder.form.controls.kind.setValue('map'); adder.form.controls.recipe.setValue('water'); fixture.detectChanges(); expect(adder.canAdd()).toBe(true); adder.add(); fixture.detectChanges(); expect(editor.session()?.definition.widgets).toHaveLength(4);
    await (cdp() as any).send('Emulation.setEmulatedMedia', {media: 'print'}); await vi.waitFor(() => {fixture.detectChanges(); expect(root.querySelectorAll('app-home-portfolio-map')).toHaveLength(3); expect(root.querySelectorAll('.map-table tbody tr')).toHaveLength(16);});
    expect(store.homeDashboards()[0].definition).toEqual(record.definition); expect(store.homeOwners()).toHaveLength(1); expect(store.savedVisualizations()).toEqual([]); expect(store.accountAnalyses()).toEqual([]); fixture.destroy();
  });
});

@Component({standalone: true, imports: [EChartsChartDirective], template: '<div data-map-scale style="width: 600px; height: 400px" [appV1ECharts]="option()"></div>'})
class MapScaleHost {readonly option = signal(homePortfolioMapOption('Energy', 'kWh', [], []));}
