import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { page, userEvent, cdp } from 'vitest/browser';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { HomeDashboardComponent } from '../../dashboard/dashboard.component';
import { HomeEquipmentComponent } from './equipment.component';
import { HomeWidgetAdderComponent } from '../widget-adder/widget-adder.component';
import { HomeEditor } from '../../dashboard/editing/home-editor.service';
import { setupHome, homeRecord } from '../../testing/home-testing';
import { homeDefinition, homeOwnerState } from '@domain/home/testing/home-fixtures';
import { homeEquipmentFixture } from '@domain/home/testing/home-equipment-fixtures';
import { getNewIdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import type { HomeWidget } from '@domain/home/home-dashboard';

describe('Home annual equipment and owner details in Chromium', () => {
  afterEach(async () => {vi.restoreAllMocks(); await (cdp() as any).send('Emulation.setEmulatedMedia', {media: ''}); await page.viewport(1200, 900);});
  it('preserves fiscal cohorts/provenance and complete tables without Workers or viewing writes, and prints committed configuration', async () => {
    TestBed.overrideProvider(EGridService, {useValue: {builtinEmissions: signal([])}});
    const snapshot = homeEquipmentFixture(), {store, route} = setupHome(), base = {size: 'full' as const, visibility: 'always' as const};
    const widgets: HomeWidget[] = ['summary', 'equipment-types', 'equipment-history'].map(presentation => ({...base, id: presentation, kind: 'table', settings: {view: 'equipment-summary', measure: 'energy', period: presentation === 'equipment-history' ? 'all-years' : 'latest-equipment-year', presentation: presentation as 'summary' | 'equipment-types' | 'equipment-history'}}));
    widgets.push({...base, id: 'owner', kind: 'owner-summary', settings: {scope: 'owner'}});
    const record = {...homeRecord('equipment'), definition: homeDefinition(widgets)};
    store.publish({...snapshot, energyUseEquipment: snapshot.energyUseEquipment.map(item => ({...item, name: `${item.name} with a very long equipment name for full-label access`})), homeDashboards: [record], homeOwners: [getNewIdbHomeOwner('account-a', {kind: 'account', guid: 'account-a'}, homeOwnerState(['equipment']))]});
    route.set(parseWorkspaceRoute('/v1/workspace/account/account-a/home/dashboard/equipment'));
    const workers = vi.spyOn(globalThis, 'Worker'), fixture = TestBed.createComponent(HomeDashboardComponent), root = fixture.nativeElement as HTMLElement;
    root.className = 'v1-root'; root.style.background = 'var(--v1-surface)'; root.style.color = 'var(--v1-text)'; fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    const views = fixture.debugElement.queryAll(By.directive(HomeEquipmentComponent)).map(item => item.componentInstance as HomeEquipmentComponent);
    expect(views).toHaveLength(3); expect(views.every(view => view.model().state === 'ready')).toBe(true); expect(workers).not.toHaveBeenCalled();
    expect(views[0].totals()).toHaveLength(2); expect(root.textContent).toContain('Carried forward from FY 2024'); expect(root.textContent).toContain('Invalid newer history'); expect(root.textContent).toContain('2025-07-01 / 2026-06-30'); expect(root.textContent).toContain('Unavailable group'); expect(root.querySelectorAll('app-home-owner-summary')).toHaveLength(1);
    expect(views[2].rows()).toHaveLength(15); expect(views[2].charts()).toHaveLength(2);
    for (const dark of [false, true]) {root.classList.toggle('v1-theme-dark', dark); expect(textContrast(root.querySelector('td')!, root)).toBeGreaterThanOrEqual(4.5);}
    await page.viewport(390, 850); expect(root.getBoundingClientRect().width).toBeLessThanOrEqual(390);
    const table = root.querySelector<HTMLElement>('.equipment-table')!, links = table.querySelectorAll('a'); table.focus(); await userEvent.tab(); expect(document.activeElement).toBe(links[0]);
    const editor = TestBed.inject(HomeEditor); editor.beginEdit(); fixture.detectChanges(); const adder = fixture.debugElement.query(By.directive(HomeWidgetAdderComponent)).componentInstance as HomeWidgetAdderComponent;
    adder.form.controls.kind.setValue('equipment-widget'); adder.form.controls.recipe.setValue('equipment-types'); fixture.detectChanges(); expect(adder.canAdd()).toBe(true); adder.add(); fixture.detectChanges(); expect(editor.session()?.definition.widgets).toHaveLength(5);
    await (cdp() as any).send('Emulation.setEmulatedMedia', {media: 'print'}); await vi.waitFor(() => {fixture.detectChanges(); expect(root.querySelectorAll('app-home-equipment')).toHaveLength(3); expect(root.querySelectorAll('.equipment-table tbody tr')).toHaveLength(25);});
    expect(store.homeDashboards()[0].definition).toEqual(record.definition); expect(store.savedVisualizations()).toEqual([]); expect(store.facilityAnalyses()).toEqual([]); fixture.destroy();
  });
});
