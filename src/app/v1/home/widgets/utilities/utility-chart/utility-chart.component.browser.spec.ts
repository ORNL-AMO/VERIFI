import { getNewAccountEmissionsItem } from '@data/models/idbModels/customEmissions';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { page, userEvent, cdp } from 'vitest/browser';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { HomeDashboardComponent } from '../../../dashboard/dashboard.component';
import { HomeUtilitiesComponent } from '../utilities.component';
import { HomeUtilityChartComponent } from './utility-chart.component';
import { HomeWidgetAdderComponent } from '../../widget-adder/widget-adder.component';
import { HomeEditor } from '../../../dashboard/editing/home-editor.service';
import { setupHome, homeRecord } from '../../../testing/home-testing';
import { homeDefinition, homeOwnerState } from '@domain/home/testing/home-fixtures';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';
import { getNewIdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import type { HomeWidget } from '@domain/home/home-dashboard';

describe('Home dimensions in native Chromium', () => {
  afterEach(async () => {vi.restoreAllMocks(); await (cdp() as any).send('Emulation.setEmulatedMedia', {media: ''}); await page.viewport(1200, 900);});
  it('shares real canonical work across U/Y adapters, keeps complete accessible values, and protects editing and print', async () => {
    TestBed.overrideProvider(EGridService, {useValue: {builtinEmissions: signal([])}});
    const {snapshot: initial, range} = homeUtilityFixture(); const water = homeUtilityFixture('water').snapshot;
    const snapshot = {...initial, account: {...initial.account, displayEmissions: true, assessmentReportVersion: 'AR5' as const, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true},
      facilities: [{...initial.facilities[0], eGridSubregion: 'custom', fiscalYear: 'calendarYear' as const}, {...initial.facilities[0], guid: 'empty', name: 'A very long facility label with no saved meters for accessible table coverage'}],
      customEmissions: [{...getNewAccountEmissionsItem('account-a'), subregion: 'custom', directEmissionsRate: true, locationEmissionRates: [{year: 2024, CO2: 0, CH4: 0, N2O: 0, co2Emissions: 2}], residualEmissionRates: [{year: 2024, CO2: 0, CH4: 0, N2O: 0, co2Emissions: 1}]}],
      meters: [...initial.meters, ...water.meters.map(m => ({...m, guid: `water-${m.guid}`}))], meterData: [...initial.meterData, ...water.meterData.map(r => ({...r, guid: `water-${r.guid}`, meterId: `water-${r.meterId}`}))]};
    const NativeWorker = globalThis.Worker, workers = vi.spyOn(globalThis, 'Worker').mockImplementation(function(url, options) {const original = new URL(url, location.href), filename = original.pathname.split('/').at(-1)!; return new NativeWorker(/^worker-[\w-]+\.js$/.test(filename) ? new URL(`/${filename}`, original) : original, options);});
    const base = {size: 'full' as const, visibility: 'always' as const};
    const widgets: HomeWidget[] = [
      {...base, id: 'facility', kind: 'utility-chart', settings: {view: 'facility-source', measure: 'energy', period: 'utility-window'}},
      {...base, id: 'water', kind: 'utility-chart', settings: {view: 'facility-subtype', measure: 'water', period: 'utility-window'}},
      {...base, id: 'monthly', kind: 'utility-chart', settings: {view: 'emissions-monthly', measure: 'emissions', period: 'utility-window'}},
      {...base, id: 'annual', kind: 'utility-chart', settings: {view: 'emissions-annual', measure: 'emissions', period: 'all-years'}},
      {...base, id: 'categories', kind: 'table', settings: {view: 'utility-summary', measure: 'emissions', period: 'utility-window'}}];
    const record = {...homeRecord('board'), definition: {...homeDefinition(widgets), defaults: {period: {kind: 'fixed' as const, ...range, basis: 'calendar' as const}}}};
    const {store, route} = setupHome(); store.publish({...snapshot, savedVisualizations: [], homeDashboards: [record], homeOwners: [getNewIdbHomeOwner('account-a', {kind: 'account', guid: 'account-a'}, homeOwnerState(['board']))]}); route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/dashboard/board'));
    const fixture = TestBed.createComponent(HomeDashboardComponent), root = fixture.nativeElement as HTMLElement; root.className = 'v1-root'; root.style.background = 'var(--v1-surface)'; root.style.color = 'var(--v1-text)'; fixture.detectChanges();
    const views = () => fixture.debugElement.queryAll(By.directive(HomeUtilitiesComponent)).map(item => item.componentInstance as HomeUtilitiesComponent);
    await vi.waitFor(() => {fixture.detectChanges(); expect(views()).toHaveLength(5); expect(views().every(view => view.visibleState().state === 'ready'), JSON.stringify(views().map(v => v.visibleState()))).toBe(true);}, {timeout: 15000});
    expect(workers).toHaveBeenCalledTimes(1); expect(root.querySelectorAll('app-home-utility-chart')).toHaveLength(4);
    expect(root.textContent).toContain('Municipal (Potable)'); expect(root.textContent).toContain('Municipal Sewer'); expect(root.textContent).toContain('A very long facility label'); expect(root.textContent).toContain('never add their columns');
    const annual = views()[3].panels()[0]; expect(annual.rows[0]).toMatchObject({start: '2023-07-01', end: '2024-06-30'});
    const electricity = views()[4].categoryRows()[5]; expect(electricity.market.total.state).toBe('observed'); expect(electricity.location.total.value).toBeCloseTo(electricity.market.total.value! * 2);
    const chart = fixture.debugElement.query(By.directive(HomeUtilityChartComponent)).componentInstance as HomeUtilityChartComponent;
    expect(chart.views()[0].rows).toHaveLength(2); expect(chart.views()[0].rows[1].values[0].value).toContain('Unavailable');
    for (const dark of [false, true]) {root.classList.toggle('v1-theme-dark', dark); expect(textContrast(root.querySelector('td')!, root)).toBeGreaterThanOrEqual(4.5);}
    await page.viewport(390, 850); expect(root.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    const table = root.querySelector<HTMLElement>('.dimension-table')!;
    table.focus();
    await userEvent.tab();
    const recoveryLink = document.activeElement;
    expect(recoveryLink?.textContent).toContain('Review owner utility data');
    // Enter with the keyboard before checking the keyboard-only focus indicator.
    await userEvent.tab({shift: true});
    expect(document.activeElement).toBe(table);
    expect(table.matches(':focus-visible')).toBe(true);
    expect(getComputedStyle(table).outlineStyle).toBe('solid');
    expect(getComputedStyle(table).outlineWidth).toBe('2px');
    await userEvent.tab();
    expect(document.activeElement).toBe(recoveryLink);
    expect(Array.from(root.querySelectorAll('app-home-widget-card')).map(card => card.getAttribute('data-widget-id'))).toEqual(widgets.map(widget => widget.id));
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); fixture.detectChanges(); const adder = fixture.debugElement.query(By.directive(HomeWidgetAdderComponent)).componentInstance as HomeWidgetAdderComponent;
    adder.form.controls.kind.setValue('utility-chart'); adder.form.controls.recipe.setValue('emissions-categories:emissions'); fixture.detectChanges(); expect(adder.canAdd()).toBe(true); adder.add(); fixture.detectChanges(); expect(editor.session()?.definition.widgets).toHaveLength(6);
    await (cdp() as any).send('Emulation.setEmulatedMedia', {media: 'print'}); await vi.waitFor(() => {fixture.detectChanges(); expect(root.querySelectorAll('app-home-utility-chart')).toHaveLength(4);});
    expect(store.homeDashboards()[0].definition).toEqual(record.definition); expect(store.savedVisualizations()).toEqual([]); expect(store.accountAnalyses()).toEqual([]); fixture.destroy();
  });
});
