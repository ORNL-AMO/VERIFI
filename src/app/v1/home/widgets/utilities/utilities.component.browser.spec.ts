import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { page, cdp } from 'vitest/browser';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { HomeDashboardComponent } from '../../dashboard/dashboard.component';
import { HomeUtilitiesComponent } from './utilities.component';
import { HomeEditor } from '../../dashboard/editing/home-editor.service';
import { setupHome, homeRecord } from '../../testing/home-testing';
import { homeDefinition, homeOwnerState } from '@domain/home/testing/home-fixtures';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';
import { getNewIdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';

describe('Home utility tables in Chromium', () => {
  afterEach(async () => { vi.restoreAllMocks(); await (cdp() as any).send('Emulation.setEmulatedMedia', {media: ''}); await page.viewport(1200, 900); });
  it('shares canonical Worker work, preserves partial recorded costs, and prints committed values while editing', async () => {
    TestBed.overrideProvider(EGridService, {useValue: {builtinEmissions: signal([])}});
    const {snapshot, range} = homeUtilityFixture();
    const {store, route} = setupHome();
    const NativeWorker = globalThis.Worker;
    const workers = vi.spyOn(globalThis, 'Worker').mockImplementation(function(url, options) {
      const original = new URL(url, location.href), filename = original.pathname.split('/').at(-1)!;
      return new NativeWorker(/^worker-[\w-]+\.js$/.test(filename) ? new URL(`/${filename}`, original) : original, options);
    });
    const widget = {id: 'utilities', kind: 'table' as const, title: 'Recorded utility comparison', size: 'full' as const, visibility: 'always' as const,
      settings: {view: 'utility-summary' as const, measure: 'energy' as const, period: 'utility-window' as const}, inherit: [],
      overrides: {period: {kind: 'fixed' as const, ...range, basis: 'calendar' as const}}};
    const record = {...homeRecord('board'), definition: homeDefinition([widget])};
    store.publish({...snapshot, savedVisualizations: [], homeDashboards: [record], homeOwners: [getNewIdbHomeOwner('account-a', {kind: 'account', guid: 'account-a'}, homeOwnerState(['board']))]});
    route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/dashboard/board'));
    const fixture = TestBed.createComponent(HomeDashboardComponent), root = fixture.nativeElement as HTMLElement;
    root.className = 'v1-root'; root.style.background = 'var(--v1-surface)'; root.style.color = 'var(--v1-text)'; fixture.detectChanges();
    const view = () => fixture.debugElement.query(By.directive(HomeUtilitiesComponent)).componentInstance as HomeUtilitiesComponent;
    await vi.waitFor(() => { fixture.detectChanges(); expect(view().state().state, JSON.stringify(view().state())).toBe('ready'); });
    const energy = view().rows().find(row => row.metricLabel === 'Measured energy')!;
    expect(energy.metric.total).toMatchObject({state: 'observed', value: expect.closeTo(15), partial: true});
    expect(view().rows().find(row => row.metricLabel === 'Recorded cost')!.metric.total).toMatchObject({value: 8, partial: true});
    expect(root.textContent).toContain('comparison minus latest'); expect(root.textContent).toContain('Feb 2024');
    expect(workers).toHaveBeenCalledTimes(1);
    for (const dark of [false, true]) { root.classList.toggle('v1-theme-dark', dark); expect(textContrast(root.querySelector('td')!, root)).toBeGreaterThanOrEqual(4.5); }
    await page.viewport(390, 850); expect(root.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    expect(root.querySelector('.utility-table')!.scrollWidth).toBeGreaterThan(0);
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); fixture.detectChanges();
    editor.updateWidget({...widget, title: 'Unsaved utility title'}); fixture.detectChanges();
    await (cdp() as any).send('Emulation.setEmulatedMedia', {media: 'print'});
    await vi.waitFor(() => { fixture.detectChanges(); expect(root.textContent).toContain('Recorded utility comparison'); expect(root.querySelectorAll('.utility-table tbody tr')).toHaveLength(2); });
    expect(root.textContent).not.toContain('Unsaved utility title'); expect(editor.session()?.definition?.widgets[0].title).toBe('Unsaved utility title');
    expect(store.savedVisualizations()).toEqual([]); expect(store.facilityAnalyses()).toEqual([]); expect(store.homeDashboards()).toHaveLength(1);
    fixture.destroy();
  });
});
