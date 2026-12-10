import { Component, ViewEncapsulation, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, RouterOutlet, provideRouter } from '@angular/router';
import { cdp, page, userEvent } from 'vitest/browser';
import { LocalStorageService } from 'ngx-webstorage';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { makeFinding, StatusEvaluationState } from '@app/v1/status/status.models';
import { presentFindings } from '@app/v1/status/status.catalog';

import { BrowseStateService } from '@app/v1/shared/navigation/browse-state/browse-state.service';
import { account, facility, group, meter, reading } from '@app/v1/data/meters/facility-meters.testing';
import { inventoryPredictor, inventoryReading, inventoryNavigation } from '@app/v1/data/predictors/inventory/predictor-inventory.testing';
import { DataModule } from '@app/v1/data/data.module';
import { DataInventoryComponent } from '../data-inventory.component';
import { FacilitiesInventoryComponent } from '@app/v1/data/facilities/inventory/facilities-inventory.component';
import { MetersInventoryComponent } from '@app/v1/data/meters/inventory/meters-inventory.component';
import { PredictorsInventoryComponent } from '@app/v1/data/predictors/inventory/predictors-inventory.component';
import { PORTFOLIO_PALETTES, textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';

type InventoryTestResource = 'facilities' | 'meters' | 'predictors';

@Component({ standalone: true, imports: [RouterOutlet], template: '<main class="v1-root" style="height:600px;min-height:0;overflow:auto;width:100%"><div><router-outlet/></div></main>' })
class InventoryBrowserHost { }
@Component({
  standalone: true,
  imports: [RouterOutlet],
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['../../../shell/shell.component.css', '../../../shell/workspace-shell/workspace-shell.component.css'],
  template: `<main class="v1-root">
    <div class="v1-route-stage">
      <div class="v1-workspace v1-workspace--panel-closed" style="--v1-rail-width: 0px; --v1-section-nav-width: 0px">
        <section class="v1-workspace__main"><router-outlet/></section>
      </div>
    </div>
  </main>`
})
class InventoryPrintHost { }
@Component({ standalone: true, template: '<h1>Resource settings</h1>' })
class ResourceDestination { }

function setup(count = 260, host = InventoryBrowserHost) {
  const facilities = signal(Array.from({ length: count > 24 ? 64 : 3 }, (_, index) => facility({ guid: `f${index}`, name: `Plant ${String(index).padStart(2,'0')}`, city: 'Oak Ridge', state: 'TN' })));
  const owner = (index: number) => facilities()[index < 40 ? 0 : index * 7 % facilities().length].guid;
  const meters = signal(Array.from({ length: count }, (_, index) => meter({ guid: `m${index}`, facilityId: owner(index), name: `Meter ${String(index).padStart(3,'0')}${index===0?' — A long manufacturing process and packaging line name':''}`, source: index % 2 ? 'Natural Gas' : 'Electricity', groupId: 'g' })));
  const predictors = signal(Array.from({ length: count }, (_, index) => inventoryPredictor(`p${index}`, { accountId: account().guid, facilityId: owner(index), name: `Predictor ${String(index).padStart(3,'0')}`, ...(index % 3 ? {} : { predictorType: 'Weather', weatherStationId: 'KORD', weatherStationName: 'Chicago', weatherDataType: 'HDD', heatingBaseTemperature: 65, unit: 'HDD' }) })));
  const findings = presentFindings(meters().slice(0,3).map((item,index) => makeFinding('meter.configuration.invalid', index===0?'error':'warning', 'configuration', { kind: 'meter', guid: item.guid, name: item.name, accountGuid: account().guid, facilityGuid: item.facilityId })));
  const workspace = { account: signal(account()), facilities, meters, meterData: signal(meters().map(item => reading({ meterId: item.guid, facilityId: item.facilityId }))),
    meterGroups: signal(facilities().map(item => group({ guid:'g', facilityId:item.guid }))), predictors, predictorData: signal(predictors().map(item => inventoryReading(item.guid, { accountId: account().guid, facilityId: item.facilityId }))),
    facilityAnalyses: signal([]), accountAnalyses: signal([]), facilityReports: signal([]), energyUseGroups: signal([]), energyUseEquipment: signal([]), canWrite: signal(true), hasPending: signal(false) };
  const scope = signal<string | undefined>(undefined);
  const active = signal<InventoryTestResource>('meters'); const stored = new Map<string,unknown>();
  const statusState = signal<StatusEvaluationState>('ready');
  const statusItems = signal(findings);
  const routes = [{ path: 'portfolio', component: DataInventoryComponent, children: [
    { path:'facilities', component:FacilitiesInventoryComponent }, { path:'meters', component:MetersInventoryComponent }, { path:'predictors', component:PredictorsInventoryComponent }
  ] }, { path:'reports/dashboard', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/meters/:meter/:tab', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/meter-grouping/:group/:tab', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/predictors/weather/:key/quality/:guid', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/predictors/weather/:key/:tab', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/predictors/:guid/:tab', component:ResourceDestination },
    { path:'v1/workspace/facility/:facility/data/:resource', component:ResourceDestination }];
  TestBed.configureTestingModule({ imports:[DataModule, host], providers:[provideRouter(routes),
    { provide:AccountWorkspaceStore, useValue:workspace }, { provide:WorkspaceStatusService, useValue:{ state:statusState, items:statusItems } },
    { provide:WorkspaceNavigationService, useValue:{ ...inventoryNavigation, inventoryFacilityGuid: scope, activePortfolioTab:active,
      changeFacilityScope: async (selected: { kind: 'facility'; facilityGuid: string }, resource: 'meters' | 'predictors') => {
        const opened = await TestBed.inject(Router).navigate(['/portfolio', resource], { queryParams: { facility: selected.facilityGuid } });
        if (opened) { scope.set(selected.facilityGuid); active.set(resource); }
        return opened;
      }, openFacilityInventory: async (facilityGuid: string, resource: 'analysis' | 'reports') => {
        const opened = await TestBed.inject(Router).navigate(['/', resource, 'dashboard'], { queryParams: { facility: facilityGuid } });
        if (opened) scope.set(facilityGuid);
        return opened;
      }, facilityMeterRoute:(facility:string,guid:string,tab:string)=>['/v1','workspace','facility',facility,'data','meters',guid,tab] } },
    { provide:LocalStorageService, useValue:{ retrieve:(key:string)=>stored.get(key), store:(key:string,value:unknown)=>stored.set(key,value) } }
  ] });
  const fixture = TestBed.createComponent(host); fixture.detectChanges();
  const router = TestBed.inject(Router), root = fixture.nativeElement.querySelector('main') as HTMLElement;
  const open = async(resource:InventoryTestResource) => {
    if (resource === 'facilities') scope.set(undefined);
    active.set(resource); await router.navigateByUrl(`/portfolio/${resource}`); fixture.detectChanges(); await fixture.whenStable(); await settled(root);
    const type = resource === 'facilities' ? FacilitiesInventoryComponent : resource === 'meters' ? MetersInventoryComponent : PredictorsInventoryComponent;
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.debugElement.query(By.directive(type)).componentInstance.browseReady()).toBe(true); });
    await fixture.whenStable();
  };
  return { fixture, root, router, open, workspace, statusState, statusItems, scope };
}
async function settled(root: HTMLElement) {
  await vi.waitFor(() => {
    const items = root.querySelectorAll<HTMLElement>('.portfolio-inventory > li');
    expect(items.length).toBeGreaterThan(0);
    const articles = [...root.querySelectorAll<HTMLElement>('.portfolio-inventory .portfolio-tile')];
    for (const item of items) expect(item.getBoundingClientRect().height).toBeGreaterThan(0);
    for(let index=1;index<articles.length;index++) {
      const prev=articles[index-1].getBoundingClientRect(), next=articles[index].getBoundingClientRect();
      expect(next.top>prev.top-.5 || (Math.abs(next.top-prev.top)<.5 && next.left>prev.left)).toBe(true);
      if (Math.abs(next.top-prev.top)<.5) expect(next.height).toBeCloseTo(prev.height, 0);
    }
  });
}

function expectResourceRows(tile: HTMLElement) {
  for (const resource of tile.querySelectorAll<HTMLElement>('.facility-snapshot__resource')) {
    const parts = ['app-ui-icon','strong','.facility-snapshot__resource-label'].map(selector => resource.querySelector<HTMLElement>(selector)!);
    const rectangles = parts.map(part => part.getBoundingClientRect());
    const centers = rectangles.map(rect => (rect.top + rect.bottom) / 2);
    const diagnostics = JSON.stringify({ resource: getComputedStyle(resource).display, heading: getComputedStyle(resource.querySelector('.facility-snapshot__resource-heading')!).display,
      rectangles: rectangles.map(rect => ({left:rect.left,top:rect.top,width:rect.width,height:rect.height})) });
    expect(Math.max(...centers) - Math.min(...centers),diagnostics).toBeLessThan(2);
    expect(rectangles[0].right).toBeLessThanOrEqual(rectangles[1].left);
    expect(rectangles[1].right).toBeLessThanOrEqual(rectangles[2].left);
    const note=resource.querySelector<HTMLElement>('.facility-snapshot__resource-note');
    if(note) expect(note.getBoundingClientRect().top).toBeGreaterThanOrEqual(Math.max(...rectangles.map(rect=>rect.bottom)));
  }
}

describe('uniform account inventories in Chromium', () => {
  it('keeps the Predictors title and scope readable when the header actions wrap', async () => {
    await page.viewport(1300, 850);
    const { fixture, root, open, scope, workspace } = setup(3);
    try {
      workspace.account.update(current => ({ ...current, name: 'Example Foods' }));
      workspace.facilities.update(current => current.map(site => site.guid === 'f0' ? { ...site, name: 'North Plant' } : site));
      scope.set('f0');
      await open('predictors');
      const header = root.querySelector<HTMLElement>('.v1-account-portfolio__header')!;
      const identity = header.querySelector<HTMLElement>('app-page-identity')!;
      const title = identity.querySelector<HTMLHeadingElement>('h1')!;
      const actions = header.querySelector<HTMLElement>('.v1-account-portfolio__header-actions')!;
      const buttons = [...actions.querySelectorAll<HTMLElement>('.v1-btn')];
      const titleText = document.createRange();
      titleText.selectNodeContents(title.querySelector('span')!);
      expect(buttons).toHaveLength(5);
      expect(actions.getBoundingClientRect().top).toBeLessThan(title.getBoundingClientRect().bottom);

      async function expectReadableHeader(): Promise<void> {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const actionBounds = actions.getBoundingClientRect();
        expect(titleText.getClientRects()).toHaveLength(1);
        expect(actionBounds.top).toBeGreaterThan(identity.getBoundingClientRect().bottom);
        for (const label of identity.querySelectorAll<HTMLElement>('.page-identity__crumb span[title]')) {
          expect(label.clientWidth).toBeGreaterThan(0);
          expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
        }
        for (const button of buttons) {
          const bounds = button.getBoundingClientRect();
          expect(bounds.left).toBeGreaterThanOrEqual(actionBounds.left - 1);
          expect(bounds.right).toBeLessThanOrEqual(actionBounds.right + 1);
        }
        expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
      }

      root.style.width = '750px';
      await expectReadableHeader();
      root.style.width = '100%';
      for (const width of [800, 320]) {
        await page.viewport(width, 850);
        await expectReadableHeader();
      }
    } finally {
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('sorts and prints the Facilities table and restores its page and resource link', async () => {
    await page.viewport(720, 800);
    const { fixture, root, open, router, workspace, scope } = setup(64, InventoryPrintHost);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    const rows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    const names = () => rows().map(row => row.querySelector('th')?.textContent?.trim());
    const reportLink = () => rows()[0].querySelector<HTMLAnchorElement>('a[data-browse-control="reports"]')!;
    try {
      workspace.account.update(value => ({ ...value, portfolioFacilityOrder: ['f4', 'f2', 'f0'] }));
      await open('facilities');
      await page.getByRole('combobox', { name: 'Detail level', exact: true }).selectOptions('table');
      fixture.detectChanges();
      expect(names().slice(0, 3)).toEqual(['Plant 04', 'Plant 02', 'Plant 00']);
      const table = page.getByRole('region', { name: 'Facilities table', exact: true });
      const sort = table.getByRole('button', { name: 'Meters', exact: true }).element() as HTMLButtonElement;
      sort.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
      expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
      expect(rows()[0].cells[2].textContent?.trim()).toBe('0');
      await userEvent.keyboard(' '); fixture.detectChanges();
      expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('descending');
      expect(names()[0]).toBe('Plant 00');
      expect(rows()[0].cells[2].textContent?.trim()).toBe('40');

      const pageSize = page.getByRole('combobox', { name: 'Items per page', exact: true });
      await pageSize.selectOptions(pageSize.getByRole('option', { name: '12', exact: true }));
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      fixture.detectChanges();
      expect(rows()).toHaveLength(12);
      const secondPage = names();

      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      const print = root.querySelector<HTMLElement>('.inventory-table-print')!;
      expect(getComputedStyle(print).display).toBe('block');
      expect(print.querySelectorAll('tbody tr')).toHaveLength(64);
      expect(print.querySelector('tbody th')?.textContent?.trim()).toBe('Plant 00');
      expect([...print.querySelectorAll('thead th')].map(cell => cell.textContent?.trim())).toContain('Reports');
      expect(print.querySelector('a, button, input')).toBeNull();
      expect(print.scrollWidth).toBeLessThanOrEqual(print.clientWidth + 1);
      await client.send('Emulation.setEmulatedMedia', { media: '' });

      await page.viewport(390, 800);
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
      const guid = reportLink().dataset['browseId'];
      reportLink().focus(); await userEvent.keyboard('{Enter}');
      await fixture.whenStable(); fixture.detectChanges();
      expect(router.url).toBe(`/reports/dashboard?facility=${guid}`);
      scope.set(undefined);
      await router.navigateByUrl('/portfolio/facilities');
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(names()).toEqual(secondPage);
        expect(document.activeElement).toBe(reportLink());
      });
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('fits the meter table at medium widths and shares pagination with the card views', async () => {
    await page.viewport(720, 800);
    const { fixture, root, open } = setup(26);
    const detail = page.getByRole('combobox', { name: 'Detail level', exact: true });
    const pageSize = page.getByRole('combobox', { name: 'Items per page', exact: true });
    const rows = () => root.querySelectorAll('.inventory-table-scroll tbody tr');
    const cards = () => root.querySelectorAll('.portfolio-inventory > li');
    const pager = () => root.querySelector('.portfolio-pagination');
    try {
      await open('meters');
      await expect.element(pageSize).toBeVisible();
      await detail.selectOptions('table'); fixture.detectChanges();
      const scroller = root.querySelector<HTMLElement>('.inventory-table-scroll')!;
      expect(scroller.scrollWidth).toBe(scroller.clientWidth);
      expect(rows()[rows().length - 1].getBoundingClientRect().bottom).toBeLessThanOrEqual(scroller.getBoundingClientRect().bottom);

      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();
      expect(rows()).toHaveLength(2);
      await pageSize.selectOptions(pageSize.getByRole('option', { name: '12', exact: true })); fixture.detectChanges();
      expect(rows()).toHaveLength(12);
      expect(pager()?.textContent).toContain('Items 1–12 of 26');
      expect(pager()?.textContent).toContain('Page 1 of 3');
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();
      expect(pager()?.textContent).toContain('Items 13–24 of 26');

      await detail.selectOptions('summary'); fixture.detectChanges();
      expect(cards()).toHaveLength(12);
      expect(pager()?.textContent).toContain('Items 13–24 of 26');
      await pageSize.selectOptions(pageSize.getByRole('option', { name: '48', exact: true })); fixture.detectChanges();
      expect(cards()).toHaveLength(26);
      expect(pager()).toBeNull();
      await detail.selectOptions('detailed'); fixture.detectChanges();
      expect(cards()).toHaveLength(26);
      await detail.selectOptions('table'); fixture.detectChanges();
      expect(rows()).toHaveLength(26);
      expect(pager()).toBeNull();
      await expect.element(pageSize).toBeVisible();
    } finally {
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('keeps meter table paging, selection, return focus and print usable at narrow widths', async () => {
    await page.viewport(390, 800);
    const { fixture, root, open, router } = setup(26);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    const detail = page.getByRole('combobox', { name: 'Detail level', exact: true });
    const rows = () => [...root.querySelectorAll<HTMLTableRowElement>('.inventory-table-scroll tbody tr')];
    try {
      await open('meters');
      await detail.selectOptions('table'); fixture.detectChanges();
      expect(rows()).toHaveLength(24);
      const scroller = root.querySelector<HTMLElement>('.inventory-table-scroll')!;
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);

      await page.getByRole('button', { name: 'Select meters', exact: true }).click(); fixture.detectChanges();
      const first = rows()[0].querySelector<HTMLInputElement>('input')!;
      first.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
      expect(first.checked).toBe(true);
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();
      expect(rows()).toHaveLength(2);
      expect(root.querySelector('.portfolio-pagination')?.textContent).toContain('Page 2 of 2');

      await detail.selectOptions('summary'); fixture.detectChanges();
      expect(root.querySelectorAll('.portfolio-inventory > li')).toHaveLength(2);
      await detail.selectOptions('table'); fixture.detectChanges();
      expect(rows()).toHaveLength(2);
      await page.getByRole('button', { name: 'Previous', exact: true }).click(); fixture.detectChanges();
      expect(rows()[0].querySelector<HTMLInputElement>('input')?.checked).toBe(true);
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();

      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      expect(getComputedStyle(root.querySelector('.inventory-table-scroll')!).display).toBe('none');
      const print = root.querySelector<HTMLElement>('.inventory-table-print')!;
      expect(getComputedStyle(print).display).toBe('block');
      expect(print.querySelectorAll('tbody tr')).toHaveLength(26);
      expect(print.querySelector('button, input, a')).toBeNull();
      await client.send('Emulation.setEmulatedMedia', { media: '' });

      const meterLink = rows()[0].querySelector<HTMLAnchorElement>('th a')!;
      meterLink.focus(); await userEvent.keyboard('{Enter}'); await fixture.whenStable(); fixture.detectChanges();
      expect(router.url).toBe('/v1/workspace/facility/f0/data/meters/m24/settings');
      await router.navigateByUrl('/portfolio/meters'); fixture.detectChanges(); await fixture.whenStable();
      expect(rows()).toHaveLength(2);
      await vi.waitFor(() => expect(document.activeElement).toBe(rows()[0].querySelector('th a')));
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('expands the workspace to fit every matching row when printing the meter table', async () => {
    await page.viewport(720, 800);
    const { fixture, root, open, workspace } = setup(64, InventoryPrintHost);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    try {
      workspace.facilities.update(facilities => facilities.map((facility, index) => index === 0
        ? { ...facility, name: 'MainManufacturingProcessPlantNorthCampus' } : facility));
      workspace.meterGroups.update(groups => groups.map((group, index) => index === 0
        ? { ...group, name: 'CombinedElectricityAndProcessWaterMeters' } : group));
      await open('meters');
      await page.getByRole('combobox', { name: 'Detail level', exact: true }).selectOptions('table');
      fixture.detectChanges();
      const content = root.querySelector<HTMLElement>('.v1-workspace__main')!;
      const print = root.querySelector<HTMLElement>('.inventory-table-print')!;
      expect(getComputedStyle(content).overflowY).toBe('auto');
      expect(getComputedStyle(print).display).toBe('none');

      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      const rows = print.querySelectorAll('tbody tr');
      expect(rows).toHaveLength(64);
      expect(getComputedStyle(content).overflowY).toBe('visible');
      expect(getComputedStyle(root).overflowY).toBe('visible');
      expect(content.clientHeight).toBeGreaterThan(window.innerHeight);
      expect(rows[63].getBoundingClientRect().bottom).toBeLessThanOrEqual(content.getBoundingClientRect().bottom);
      expect(print.scrollWidth).toBeLessThanOrEqual(print.clientWidth + 1);
      expect(getComputedStyle(root.querySelector('.v1-account-portfolio__header-actions')!).display).toBe('none');
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('sorts all matching meters from the keyboard before paging and restores the sort', async () => {
    const { fixture, root, open, router } = setup(26);
    const detail = page.getByRole('combobox', { name: 'Detail level', exact: true });
    const sort = page.getByRole('combobox', { name: 'Sort', exact: true });
    const table = () => root.querySelector('.inventory-table-scroll')!;
    const firstId = () => table().querySelector('tbody th a')?.getAttribute('data-browse-id');
    try {
      await open('meters');
      await detail.selectOptions('table'); fixture.detectChanges();
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();
      expect(firstId()).toBe('m24');

      const name = page.getByRole('button', { name: 'Meter', exact: true }).element() as HTMLButtonElement;
      name.focus();
      await userEvent.keyboard('{Enter}'); fixture.detectChanges();
      expect(firstId()).toBe('m0');
      await userEvent.keyboard(' '); fixture.detectChanges();
      expect(firstId()).toBe('m25');
      expect(name.closest('th')?.getAttribute('aria-sort')).toBe('descending');
      expect(root.querySelector('.inventory-table-print tbody th')?.textContent?.trim()).toBe('Meter 025');
      await expect.element(sort).toHaveValue('name:descending');

      await router.navigateByUrl('/v1/workspace/facility/f0/data/meters/m25/settings');
      await router.navigateByUrl('/portfolio/meters'); fixture.detectChanges(); await fixture.whenStable();
      expect(firstId()).toBe('m25');
      await sort.selectOptions('attention'); fixture.detectChanges();
      expect(firstId()).toBe('m0');
      expect(table().querySelector('[aria-sort]')).toBeNull();
    } finally {
      fixture.destroy();
    }
  });

  it('sorts, pages, restores and prints filtered Predictor table rows with long station names', async () => {
    await page.viewport(720, 800);
    const { fixture, root, open, router, workspace } = setup(64, InventoryPrintHost);
    const client = cdp() as { send(command: string, parameters: unknown): Promise<void> };
    const detail = page.getByRole('combobox', { name: 'Detail level', exact: true });
    const pageSize = page.getByRole('combobox', { name: 'Items per page', exact: true });
    const rows = () => [...root.querySelectorAll<HTMLElement>('.inventory-table-scroll tbody tr')];
    const links = () => rows().map(row => row.querySelector<HTMLAnchorElement>('th a')!);
    const ids = () => links().map(link => link.dataset['browseId']);
    try {
      const station = 'NorthCampusIndustrialWeatherObservationStation';
      workspace.predictors.update(items => items.map(item => item.predictorType === 'Weather' ? { ...item, weatherStationName: station } : item));
      const matching = workspace.predictors().filter(item => item.predictorType === 'Weather').reverse();
      await open('predictors');
      await detail.selectOptions('table'); fixture.detectChanges();
      await page.getByRole('combobox', { name: 'Type', exact: true }).selectOptions('weather'); fixture.detectChanges();
      await pageSize.selectOptions(pageSize.getByRole('option', { name: '12', exact: true })); fixture.detectChanges();

      const sort = page.getByRole('button', { name: 'Predictor', exact: true }).element() as HTMLButtonElement;
      sort.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
      await userEvent.keyboard(' '); fixture.detectChanges();
      expect(sort.closest('th')?.getAttribute('aria-sort')).toBe('descending');
      expect(ids()).toEqual(matching.slice(0, 12).map(item => item.guid));

      await page.getByRole('button', { name: 'Select predictors', exact: true }).click(); fixture.detectChanges();
      rows()[0].querySelector('input')!.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();
      const secondPage = matching.slice(12).map(item => item.guid);
      expect(ids()).toEqual(secondPage);
      await detail.selectOptions('summary'); fixture.detectChanges();
      expect(root.querySelectorAll('.portfolio-inventory > li')).toHaveLength(secondPage.length);
      await detail.selectOptions('table'); fixture.detectChanges();
      expect(ids()).toEqual(secondPage);
      await page.getByRole('button', { name: 'Previous', exact: true }).click(); fixture.detectChanges();
      expect(rows()[0].querySelector('input')?.checked).toBe(true);
      await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges();

      await client.send('Emulation.setEmulatedMedia', { media: 'print' });
      const print = root.querySelector<HTMLElement>('.inventory-table-print')!;
      const printedNames = [...print.querySelectorAll('tbody th')].map(cell => cell.textContent?.trim());
      expect(printedNames).toEqual(matching.map(item => item.name));
      expect(print.textContent).toContain(station);
      expect(print.querySelector('a, button, input')).toBeNull();
      expect(print.scrollWidth).toBeLessThanOrEqual(print.clientWidth + 1);
      expect(getComputedStyle(root.querySelector('.v1-workspace__main')!).overflowY).toBe('visible');
      await client.send('Emulation.setEmulatedMedia', { media: '' });

      await page.getByRole('button', { name: 'Select predictors', exact: true }).click(); fixture.detectChanges();
      await page.viewport(390, 800);
      const scroller = () => root.querySelector<HTMLElement>('.inventory-table-scroll')!;
      const readingsLink = () => rows()[0].querySelector<HTMLAnchorElement>('a[data-browse-control="readings"]')!;
      const destination = readingsLink();
      destination.scrollIntoView({ block: 'nearest', inline: 'center' });
      destination.focus({ preventScroll: true });
      const scrollLeft = scroller().scrollLeft;
      expect(scrollLeft).toBeGreaterThan(0);
      await userEvent.keyboard('{Enter}'); await fixture.whenStable(); fixture.detectChanges();
      expect(router.url).toBe(destination.getAttribute('href'));
      await router.navigateByUrl('/portfolio/predictors'); fixture.detectChanges(); await fixture.whenStable();
      expect(ids()).toEqual(secondPage);
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(readingsLink());
        expect(scroller().scrollLeft).toBe(scrollLeft);
      });
    } finally {
      await client.send('Emulation.setEmulatedMedia', { media: '' });
      fixture.destroy();
      await page.viewport(1500, 1000);
    }
  });

  it('uses the native Defined order sort, follows Portfolio saves, and remembers the chosen sort on return visits', async () => {
    const { fixture, root, open, workspace } = setup(3);
    workspace.account.update(value => ({ ...value, portfolioFacilityOrder: ['f2', 'f0', 'f1'] }));
    await open('facilities');
    const names = () => [...root.querySelectorAll('.portfolio-inventory .portfolio-tile__name')].map(item => item.textContent?.trim());
    const sort = () => root.querySelector<HTMLSelectElement>('select[formControlName="sort"]')!;
    expect(sort().value).toBe('defined');
    expect(names()).toEqual(['Plant 02', 'Plant 00', 'Plant 01']);
    await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOptions('facilityName'); fixture.detectChanges();
    expect(names()).toEqual(['Plant 00', 'Plant 01', 'Plant 02']);
    await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOptions('defined'); fixture.detectChanges();
    workspace.account.update(value => ({ ...value, portfolioFacilityOrder: ['f1', 'f2', 'f0'] })); fixture.detectChanges();
    expect(names()).toEqual(['Plant 01', 'Plant 02', 'Plant 00']);
    await page.getByRole('searchbox', { name: 'Find facility, location, or type' }).fill('Plant'); fixture.detectChanges();
    expect(names()).toEqual(['Plant 01', 'Plant 02', 'Plant 00']);
    await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOptions('facilityName'); fixture.detectChanges();
    await open('meters'); await open('facilities');
    expect(sort().value).toBe('facilityName');
    expect(root.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('Plant');
    expect(names()).toEqual(['Plant 00', 'Plant 01', 'Plant 02']);
    await page.getByRole('combobox', { name: 'Sort', exact: true }).selectOptions('defined'); fixture.detectChanges();
    await open('meters'); await open('facilities');
    expect(sort().value).toBe('defined');
    expect(names()).toEqual(['Plant 01', 'Plant 02', 'Plant 00']);
    expect(workspace.facilities().map(item => item.guid)).toEqual(['f0', 'f1', 'f2']);
  });
  for (const resource of ['meters', 'predictors'] as const) {
    it(`toggles ${resource} selection from the quiet header before Upload and keeps centered actions usable across pages and narrow themes`, async () => {
      await page.viewport(1300, 950);
      const { fixture, root, open, workspace, scope } = setup(35);
      try {
        await open(resource);
        const toggle = [...root.querySelectorAll<HTMLButtonElement>('header button')].find(button => button.textContent.trim() === `Select ${resource}`)!;
        const upload = [...root.querySelectorAll<HTMLAnchorElement>('header a')].find(link => link.textContent.trim() === 'Upload data')!;
        const tabType = resource === 'meters' ? MetersInventoryComponent : PredictorsInventoryComponent;
        const tab = fixture.debugElement.query(By.directive(tabType)).componentInstance as MetersInventoryComponent | PredictorsInventoryComponent;
        const tools = tab.selection;
        expect(toggle.disabled).toBe(false);
        expect(toggle.classList.contains('v1-btn--quiet')).toBe(true);
        expect(toggle.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const heights = [...root.querySelectorAll<HTMLElement>('.v1-account-portfolio__header-actions .v1-btn')].map(button => button.getBoundingClientRect().height);
        expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
        expect(toggle.getAttribute('aria-pressed')).toBe('false');
        expect(root.querySelector(`#${resource}-selection-actions`)).toBeNull();
        toggle.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges(); await fixture.whenStable();
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        expect(fixture.debugElement.query(By.css('header button[aria-pressed] app-ui-icon')).componentInstance.name).toBe('check');
        const actions = root.querySelector<HTMLElement>(`#${resource}-selection-actions`)!;
        expect(getComputedStyle(actions).justifyContent).toBe('center');
        expect(getComputedStyle(actions).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
        await page.getByRole('button', { name: 'Select all', exact: true }).click(); fixture.detectChanges();
        expect(tools.selected()).toHaveLength(35);
        await page.getByRole('button', { name: 'Next', exact: true }).click(); fixture.detectChanges(); await settled(root);
        const boxes = [...root.querySelectorAll<HTMLInputElement>('.portfolio-inventory .portfolio-tile__selection')];
        expect(boxes.length).toBeGreaterThan(0); expect(boxes.every(box => box.checked)).toBe(true);
        for (const palette of PORTFOLIO_PALETTES) for (const dark of [false, true]) for (const contrast of [false, true]) {
          root.className = `v1-root v1-palette-${palette}${dark ? ' v1-theme-dark' : ''}${contrast ? ' v1-contrast-strong' : ''}`;
          expect(textContrast(toggle)).toBeGreaterThanOrEqual(4.5);
        }
        root.className = 'v1-root';
        toggle.focus({ preventScroll: true });
        await page.viewport(390, 800); fixture.detectChanges(); await fixture.whenStable(); await settled(root);
        root.scrollTop = 0;
        await vi.waitFor(() => expect(root.scrollTop).toBe(0));
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        for (const button of actions.querySelectorAll('button')) {
          expect(button.getBoundingClientRect().left).toBeGreaterThanOrEqual(actions.getBoundingClientRect().left);
          expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(actions.getBoundingClientRect().right);
        }
        await page.getByRole('button', { name: 'Cancel selection', exact: true }).click(); fixture.detectChanges();
        expect(toggle.getAttribute('aria-pressed')).toBe('false'); expect(tools.selected()).toEqual([]);
        expect(root.querySelector('.portfolio-tile__selection')).toBeNull();
        await page.getByRole('button', { name: `Select ${resource}`, exact: true }).click(); fixture.detectChanges();
        await page.getByRole('button', { name: 'Select all', exact: true }).click(); fixture.detectChanges();
        toggle.click(); fixture.detectChanges();
        expect(tools.selecting()).toBe(false); expect(tools.selected()).toEqual([]);
        workspace.hasPending.set(true); fixture.detectChanges(); expect(toggle.disabled).toBe(true);
        workspace.hasPending.set(false); fixture.detectChanges(); expect(toggle.disabled).toBe(false);
        await open(resource === 'meters' ? 'predictors' : 'meters'); expect(root.querySelector('header')?.textContent).not.toContain(`Select ${resource}`);
        await open(resource);
        const returned = [...root.querySelectorAll<HTMLButtonElement>('header button')].find(button => button.textContent.trim() === `Select ${resource}`)!;
        expect(returned.disabled).toBe(false); expect(returned.getAttribute('aria-pressed')).toBe('false');
        scope.set('f1'); fixture.detectChanges(); expect(returned.disabled).toBe(true);
      } finally { fixture.destroy(); }
    });
  }
  for (const resource of ['facilities', 'meters', 'predictors'] as const) {
    it(`restores ${resource} with no matching items to the heading and a valid scroll position`, async () => {
      const { fixture, root, open, router } = setup(3);
      await open(resource);
      const search = root.querySelector<HTMLInputElement>('input[type="search"]')!;
      await userEvent.fill(search, 'No matching saved resource'); fixture.detectChanges();
      expect(root.querySelector('app-inventory-grid')).toBeNull();
      await router.navigateByUrl('/v1/workspace/facility/f0/data/meters'); fixture.detectChanges();
      TestBed.inject(BrowseStateService).savePosition({ accountGuid: account().guid, kind: resource }, { scrollTop: 9999, focusId: 'deleted-resource' });
      await router.navigateByUrl(`/portfolio/${resource}`); fixture.detectChanges(); await fixture.whenStable();
      expect(root.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('No matching saved resource');
      expect(root.querySelector('app-inventory-grid')).toBeNull();
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(root.querySelector('h1'));
        expect(root.scrollTop).toBe(0);
      });
      fixture.destroy();
    });
  }
  it('aligns standard and weather predictor snapshots with meter cards and keeps their workflows, themes and responsive layout usable', async()=>{
    await page.viewport(1300,1000);
    const {fixture,root,router,open,workspace,statusItems,statusState}=setup(25);
    workspace.predictors.update(items=>items.map(item=>item.guid==='p0'?{...item,name:'Heating degree days — Long manufacturing campus name',unit:'days'}:item));
    workspace.predictorData.update(items=>[...items.filter(item=>item.predictorId!=='p0'),
      ...[1,3,6,6].map((month,index)=>inventoryReading('p0',{guid:`recent-${index}`,accountId:account().guid,facilityId:'f0',year:2026,month,amount:index===1?-2:index===2?0:10}))]);
    const entity={kind:'predictor' as const,guid:'p0',name:'Heating degree days',accountGuid:account().guid,facilityGuid:'f0'};
    statusItems.set(presentFindings([makeFinding('predictor.data.negative','error','quality',entity,{count:1}),
      makeFinding('predictor.data.duplicate-month','error','quality',entity,{count:1}),makeFinding('predictor.weather.warning','warning','quality',entity)]));
    await open('predictors');
    let tile=root.querySelector<HTMLElement>('.portfolio-tile__name[data-browse-id="p0"]')!.closest('article')!;
    expect(tile.querySelector('.portfolio-tile__station')).toBeNull();expect(tile.textContent).not.toContain('65°F');
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('summary');fixture.detectChanges();await settled(root);
    tile=root.querySelector<HTMLElement>('.portfolio-tile__name[data-browse-id="p0"]')!.closest('article')!;
    expect(tile.querySelector('.reading-snapshot__reading-heading')?.textContent).toContain('4');
    expect(tile.querySelector('.reading-snapshot__range')?.textContent).toBe('Jan 2026 – Jun 2026');
    expect(tile.querySelector('.reading-snapshot__history')).toBeNull();expect(tile.textContent).toContain('65°F');
    expect(tile.querySelector('.portfolio-tile__station-link')?.getAttribute('href')).toContain('station:KORD/setup');
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('detailed');fixture.detectChanges();await settled(root);
    const recent=()=>[...tile.querySelectorAll<HTMLElement>('.reading-snapshot__recent-reading')];
    expect(recent()).toHaveLength(3);expect(recent().map(row=>row.querySelector('time')?.textContent)).toEqual(['Jun 2026','Jun 2026','Mar 2026']);
    expect(recent()[0].textContent).toContain('0 days');expect(recent()[2].textContent).toContain('-2 days');
    expect(tile.textContent).not.toContain('Units');expect(tile.textContent).not.toContain('Station ID');expect(tile.textContent).not.toContain('KORD');
    expect(tile.querySelector('.reading-snapshot__attention a')?.getAttribute('href')).toContain('station:KORD/readings');
    for(const palette of PORTFOLIO_PALETTES) for(const dark of [false,true]) for(const contrast of [false,true]) {
      root.className=`v1-root v1-palette-${palette}${dark?' v1-theme-dark':''}${contrast?' v1-contrast-strong':''}`;
      for(const selector of ['.reading-snapshot__range','.reading-snapshot__recent-reading time','.reading-snapshot__reading-value[data-tone="danger"]','.portfolio-tile__station-link']) {
        const element=tile.querySelector<HTMLElement>(selector)!;element.style.backgroundColor=getComputedStyle(tile).backgroundColor;
        expect(textContrast(element),`${palette},dark=${dark},contrast=${contrast}:${selector}`).toBeGreaterThanOrEqual(4.5);element.style.backgroundColor='';
      }
    }
    root.className='v1-root';root.style.height='1100px';await page.viewport(1300,1200);
    const standard=root.querySelector<HTMLElement>('.portfolio-tile__name[data-browse-id="p1"]')!.closest('article')!;
    expect(standard.querySelector('.reading-snapshot__recent-reading')?.textContent).toContain('12 tons');
    await page.viewport(390,1000);fixture.detectChanges();await settled(root);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth);
    expect([...tile.querySelectorAll<HTMLElement>('.reading-snapshot__recent-list li')].every(item=>getComputedStyle(item).borderTopWidth==='0px')).toBe(true);
    for(const state of ['evaluating','error','ready'] as const) {
      statusState.set(state);fixture.detectChanges();await settled(root);
      expect(tile.querySelector('.reading-snapshot__attention')!==null).toBe(state==='ready');
    }
    recent()[0].focus();await userEvent.keyboard('{Enter}');await fixture.whenStable();fixture.detectChanges();
    expect(router.url).toBe('/v1/workspace/facility/f0/data/predictors/weather/station:KORD/readings');
    await open('predictors');
    const station=root.querySelector<HTMLAnchorElement>('.portfolio-tile__name[data-browse-id="p0"]')!.closest('article')!.querySelector<HTMLAnchorElement>('.portfolio-tile__station-link')!;
    station.click();await fixture.whenStable();expect(router.url).toBe('/v1/workspace/facility/f0/data/predictors/weather/station:KORD/setup');
    await open('predictors');const client=cdp() as {send(command:string,parameters:unknown):Promise<void>};await client.send('Emulation.setEmulatedMedia',{media:'print'});
    try { expect(root.querySelectorAll('.portfolio-inventory-print app-reading-snapshot')).toHaveLength(25); }
    finally { await client.send('Emulation.setEmulatedMedia',{media:''}); }
  });
  it('shows recent reading values with exact-record severity, visible tinted-card dividers and a keyboard/narrow/print layout', async () => {
    await page.viewport(1300,1000);
    const {fixture,root,router,open,workspace,statusState,statusItems}=setup(25);
    workspace.meters.update(items=>items.map((item,index)=>index===0?{...item,meterReadingDataApplication:'fullMonth',startingUnit:'kWh'}:item));
    const saved=[1,3,4,5,6,6,6].map((month,index)=>reading({guid:`sample-${index}`,meterId:'m0',facilityId:'f0',year:2026,month,day:index===6?15:1,totalEnergyUse:index===6?100:month===5?-40:10,totalCost:0}));
    workspace.meterData.update(items=>[...items.filter(item=>item.meterId!=='m0'),...saved]);
    const entity={kind:'meter' as const,guid:'m0',name:'Electricity',accountGuid:account().guid,facilityGuid:'f0'};
    statusItems.set(presentFindings([
      makeFinding('meter.data.negative','error','quality',entity,{count:1}),
      makeFinding('meter.quality.consumption-outlier','warning','quality',entity,{count:2}),
      makeFinding('meter.data.gap','error','completeness',entity,{periods:['2026-02'],periodType:'month',count:1}),
      makeFinding('meter.data.duplicate-date','error','quality',entity,{dates:['2026-06-01']}),
      makeFinding('meter.configuration.invalid','warning','configuration',{...entity,guid:'m1',name:'Warning meter'})
    ]));
    await open('meters');
    expect(root.querySelector('app-reading-snapshot')).toBeNull();
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('summary');fixture.detectChanges();await settled(root);
    let tile=root.querySelector<HTMLElement>('.portfolio-inventory .portfolio-tile')!;
    expect(tile.querySelector('.reading-snapshot__reading-heading')?.textContent).toContain('7');
    expect(tile.querySelector('.reading-snapshot__range')?.textContent).toBe('Jan 2026 – Jun 2026');
    expect(tile.querySelector('.reading-snapshot__reading-heading')!.getBoundingClientRect().top).toBeCloseTo(tile.querySelector('.reading-snapshot__range')!.getBoundingClientRect().top,0);
    expect(tile.querySelector('.reading-snapshot__history')).toBeNull();
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('detailed');fixture.detectChanges();await settled(root);
    tile=root.querySelector<HTMLElement>('.portfolio-inventory .portfolio-tile')!;
    const rows=()=>[...tile.querySelectorAll<HTMLElement>('.reading-snapshot__recent-reading')];
    expect(rows()).toHaveLength(3);
    expect(rows().map(row=>row.querySelector('time')?.textContent)).toEqual(['Jun 15, 2026','Jun 1, 2026','Jun 1, 2026']);
    expect(rows().map(row=>row.querySelector<HTMLElement>('.reading-snapshot__reading-value')?.dataset['tone'])).toEqual(['warning','danger','danger']);
    expect(rows()[0].textContent).toContain('100 kWh');expect(rows()[1].textContent).toContain('10 kWh');
    expect(rows()[0].getAttribute('aria-label')).toContain('Review consumption outliers');
    expect(tile.querySelector('.reading-snapshot__attention')?.textContent).toContain('Fill missing meter data');
    for(const palette of PORTFOLIO_PALETTES) for(const dark of [false,true]) for(const contrast of [false,true]) {
      root.className=`v1-root v1-palette-${palette}${dark?' v1-theme-dark':''}${contrast?' v1-contrast-strong':''}`;
      for(const selector of ['.reading-snapshot__range','.portfolio-tile__group a','.reading-snapshot__attention a','.reading-snapshot__recent-reading time','.reading-snapshot__reading-value[data-tone="danger"]','.reading-snapshot__reading-value[data-tone="warning"]']) {
        const element=tile.querySelector<HTMLElement>(selector)!;
        element.style.backgroundColor=getComputedStyle(tile).backgroundColor;
        expect(textContrast(element),`${palette}, dark=${dark}, contrast=${contrast}: ${selector}`).toBeGreaterThanOrEqual(4.5);
        element.style.backgroundColor='';
      }
      const warning=root.querySelector<HTMLElement>('.portfolio-inventory .portfolio-tile[data-tone="warning"]')!;
      const divider=warning.querySelector<HTMLElement>('.reading-snapshot__readings')!;
      divider.style.color=getComputedStyle(divider).borderTopColor;divider.style.backgroundColor=getComputedStyle(warning).backgroundColor;
      expect(textContrast(divider),`${palette}, dark=${dark}, contrast=${contrast}: divider`).toBeGreaterThanOrEqual(2);
      divider.style.color='';divider.style.backgroundColor='';
    }
    root.className='v1-root';
    root.style.height='1000px';root.scrollTop=0;await page.viewport(1300,1200);
    for(const state of ['evaluating','error','ready'] as const) {
      statusState.set(state);fixture.detectChanges();await settled(root);
      expect(rows().some(row=>row.querySelector<HTMLElement>('.reading-snapshot__reading-value')?.dataset['tone']==='danger')).toBe(state==='ready');
      expect(tile.querySelector('.reading-snapshot__attention')!==null).toBe(state==='ready');
    }
    await page.viewport(390,750);fixture.detectChanges();await settled(root);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth);
    const heading=tile.querySelector<HTMLElement>('.reading-snapshot__reading-heading')!;
    const range=tile.querySelector<HTMLElement>('.reading-snapshot__range')!;
    expect(getComputedStyle(heading.querySelector('strong')!).fontSize).toBe(getComputedStyle(range).fontSize);
    const groupLink=tile.querySelector<HTMLAnchorElement>('.portfolio-tile__group a')!;
    expect(groupLink.getAttribute('href')).toBe('/v1/workspace/facility/f0/data/meter-grouping/g/monthly-table');
    root.scrollTop=0;await page.viewport(390,1200);
    root.style.height='600px';await page.viewport(390,750);
    const readingsLink=tile.querySelector<HTMLAnchorElement>('.reading-snapshot__recent-reading')!;
    readingsLink.focus();await userEvent.keyboard('{Enter}');await fixture.whenStable();fixture.detectChanges();
    expect(router.url).toBe('/v1/workspace/facility/f0/data/meters/m0/readings');
    await open('meters');await vi.waitFor(()=>expect((document.activeElement as HTMLElement).dataset['browseId']).toBe('m0'));
    root.querySelector<HTMLAnchorElement>('.portfolio-inventory .portfolio-tile__group a')!.click();await fixture.whenStable();fixture.detectChanges();
    expect(router.url).toBe('/v1/workspace/facility/f0/data/meter-grouping/g/monthly-table');
    await open('meters');await vi.waitFor(()=>expect((document.activeElement as HTMLElement).dataset['browseId']).toBe('m0'));
    const client=cdp() as {send(command:string,parameters:unknown):Promise<void>};
    await client.send('Emulation.setEmulatedMedia',{media:'print'});fixture.detectChanges();
    expect(getComputedStyle(root.querySelector('.portfolio-inventory-print')!).display).toBe('grid');
    expect(root.querySelectorAll('.portfolio-inventory-print app-reading-snapshot')).toHaveLength(25);
    await client.send('Emulation.setEmulatedMedia',{media:''});
    fixture.destroy();await page.viewport(1500,1000);
  });
  it('keeps facility resource snapshots compact, accessible and navigable across detail levels, themes and narrow layouts', async () => {
    await page.viewport(1300,1000);
    const {fixture,root,router,open,workspace,statusState}=setup(25);
    workspace.facilities.update(items=>items.map((item,index)=>({...item,address:'100 Industrial Drive',zip:'00501',name:`Plant ${String(index).padStart(2,'0')}${index===0?' — Reedsburg Greenway Manufacturing and Distribution Center':''}`})));
    await open('facilities');
    expect(root.querySelector('app-facility-snapshot')).toBeNull();
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('summary');fixture.detectChanges();await settled(root);
    const first=root.querySelector<HTMLElement>('.portfolio-inventory .portfolio-tile')!;
    expect(first.querySelectorAll('.facility-snapshot__resource')).toHaveLength(2);
    expectResourceRows(first);
    expect(first.querySelector('.portfolio-tile__location')?.textContent).toBe('Oak Ridge, TN');
    expect(parseFloat(getComputedStyle(first.querySelector('.portfolio-tile__name')!).fontSize)).toBeGreaterThanOrEqual(20);
    const resource=first.querySelector<HTMLAnchorElement>('.facility-snapshot__resource')!;
    expect(resource.getAttribute('aria-label')).toContain('25 meters');
    resource.focus();resource.click();await fixture.whenStable();fixture.detectChanges();
    expect(router.url).toBe('/portfolio/meters?facility=f0');
    await open('facilities');
    await vi.waitFor(()=>expect((document.activeElement as HTMLElement).dataset['browseId']).toBe('f0'));
    await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('detailed');fixture.detectChanges();await settled(root);
    const tile=root.querySelector<HTMLElement>('.portfolio-inventory .portfolio-tile')!;
    expect(tile.querySelectorAll('.facility-snapshot__attention li')).toHaveLength(2);
    expect(tile.querySelector('.portfolio-tile__location')?.textContent).toContain('100 Industrial Drive, Oak Ridge, TN, 00501');
    expect(tile.textContent).not.toContain('Classification'); expect(tile.textContent).not.toContain('Latest activity');
    expect(tile.querySelector('.facility-snapshot__resource-note')?.textContent).toContain('3 need attention');
    expectResourceRows(tile);
    for(const palette of PORTFOLIO_PALETTES) for(const dark of [false,true]) for(const contrast of [false,true]) {
      root.className=`v1-root v1-palette-${palette}${dark?' v1-theme-dark':''}${contrast?' v1-contrast-strong':''}`;
      for(const selector of ['.facility-snapshot__resource-label','.facility-snapshot__resource-note','.facility-snapshot__attention a','.portfolio-tile__location']) {
        const element=tile.querySelector<HTMLElement>(selector)!;
        element.style.backgroundColor=getComputedStyle(tile).backgroundColor;
        expect(textContrast(element),`${palette}, dark=${dark}, contrast=${contrast}: ${selector}`).toBeGreaterThanOrEqual(4.5);
        element.style.backgroundColor='';
      }
    }
    root.className='v1-root';
    for(const state of ['evaluating','error','ready'] as const) {
      statusState.set(state);fixture.detectChanges();await settled(root);
      expect(tile.querySelector('.facility-snapshot__strip')!==null).toBe(state==='ready');
    }
    await page.viewport(390,750);fixture.detectChanges();await settled(root);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    expect(tile.scrollWidth).toBeLessThanOrEqual(tile.clientWidth);
    expectResourceRows(tile);
    const action=tile.querySelector<HTMLAnchorElement>('.facility-snapshot__attention a')!;
    action.focus();await userEvent.keyboard('{Enter}');await fixture.whenStable();fixture.detectChanges();
    expect(router.url).toBe('/v1/workspace/facility/f0/data/meters/m0/settings');
    fixture.destroy();await page.viewport(1500,1000);
  });
  it('aligns rows around wrapped facility names and gives pagination an opaque themed surface', async () => {
    await page.viewport(850,1000);
    const {fixture,root,open,workspace}=setup();
    workspace.facilities.update(items=>items.map((item,index)=>({ ...item, name:`Plant ${String(index).padStart(2,'0')}${index===4?' — Reedsburg Greenway Manufacturing and Distribution Center with a long facility name':''}` })));
    await open('facilities');
    await vi.waitFor(()=>{
      const grid=root.querySelector<HTMLElement>('.portfolio-inventory')!;
      const columns=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      expect(columns).toBe(3);
      const tiles=[...grid.querySelectorAll<HTMLElement>('.portfolio-tile')];
      expect(tiles[4].querySelector('.portfolio-tile__name')!.getBoundingClientRect().height).toBeGreaterThan(tiles[3].querySelector('.portfolio-tile__name')!.getBoundingClientRect().height);
      for(let row=0;row<3;row++) {
        const first=tiles[row*columns].getBoundingClientRect();
        for(const tile of tiles.slice(row*columns,row*columns+columns)) {
          const rect=tile.getBoundingClientRect();
          expect(rect.top).toBeCloseTo(first.top,0);
          expect(rect.bottom).toBeCloseTo(first.bottom,0);
        }
        if(row>0) expect(first.top-tiles[(row-1)*columns].getBoundingClientRect().bottom).toBeCloseTo(12,0);
      }
    });
    const pager=root.querySelector<HTMLElement>('.portfolio-pagination')!;
    const background=getComputedStyle(pager).backgroundColor;
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    expect(background).not.toBe('transparent');
    expect(parseFloat(getComputedStyle(pager).paddingLeft)).toBeGreaterThan(0);
    fixture.destroy();
  });
  it('lays out expanded tiles in sorted rows, centers Simple identity, and supports themed keyboard/right-click menus without navigating', async () => {
    await page.viewport(1500,1000); const {fixture,root,open,router}=setup(); await open('meters');
    const articles=()=>[...root.querySelectorAll<HTMLElement>('.portfolio-inventory .portfolio-tile')];
    expect(articles()).toHaveLength(24); expect(root.textContent).toContain('Showing 260 of 260 meters');
    const toolbar=root.querySelector<HTMLElement>('.portfolio-inventory-toolbar')!;
    const search=toolbar.querySelector<HTMLElement>('.v1-portfolio-browse-search')!;
    for(const field of toolbar.querySelectorAll<HTMLElement>(':scope > label')) expect(field.getBoundingClientRect().bottom).toBeCloseTo(search.getBoundingClientRect().bottom,0);
    const title=articles()[0].querySelector<HTMLElement>('.portfolio-tile__name')!, icon=articles()[0].querySelector<HTMLElement>('.portfolio-tile__heading app-ui-icon')!;
    const center=articles()[0].getBoundingClientRect();
    expect(Math.abs((title.getBoundingClientRect().left+title.getBoundingClientRect().right)/2-(center.left+center.right)/2)).toBeLessThan(4);
    expect(icon.querySelector('svg')!.getAttribute('width')).toBe('32'); expect(articles()[0].querySelector('app-inventory-card-header app-ui-icon')).not.toBeNull();
    const before=root.querySelectorAll('.portfolio-inventory .portfolio-tile__name').length;
    const menuButton=articles()[0].querySelector<HTMLButtonElement>('button')!; menuButton.click(); fixture.detectChanges();
    await page.getByRole('menuitemcheckbox',{name:'Show details',exact:true}).click(); fixture.detectChanges(); await settled(root);
    expect(router.url).toBe('/portfolio/meters'); expect(articles()[0].dataset['detail']).toBe('detailed');
    expect(articles()[0].getBoundingClientRect().width).toBeGreaterThan(articles()[1].getBoundingClientRect().width*1.7);
    expect(root.querySelectorAll('.portfolio-inventory .portfolio-tile__name')).toHaveLength(before); expect(document.activeElement).toBe(menuButton);
    const context=new MouseEvent('contextmenu',{bubbles:true,cancelable:true}); articles()[1].dispatchEvent(context); fixture.detectChanges(); expect(context.defaultPrevented).toBe(true);
    await vi.waitFor(()=>expect(document.querySelector('[role="menu"]')).not.toBeNull()); await userEvent.keyboard('{Escape}'); fixture.detectChanges();
    expect(document.activeElement).toBe(articles()[1].querySelector('button'));
    const link=articles()[1].querySelector('a')!; const native=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});link.dispatchEvent(native);expect(native.defaultPrevented).toBe(false);
    link.focus(); await userEvent.keyboard('{Shift>}{F10}{/Shift}'); fixture.detectChanges();
    await vi.waitFor(()=>expect(document.querySelector('[role="menu"]')).not.toBeNull()); await userEvent.keyboard('{Escape}'); fixture.detectChanges();
    for(const palette of PORTFOLIO_PALETTES) for(const dark of [false,true]) for(const contrast of [false,true]) {
      root.className=`v1-root v1-palette-${palette}${dark?' v1-theme-dark':''}${contrast?' v1-contrast-strong':''}`;
      for(const article of articles().slice(0,4)) {
        expect(textContrast(article)).toBeGreaterThanOrEqual(4.5);
        const status=article.querySelector<HTMLElement>('.portfolio-tile__status')!;
        status.style.backgroundColor=getComputedStyle(article).backgroundColor;
        expect(textContrast(status), `${palette}, dark=${dark}, contrast=${contrast}, ${status.textContent}`).toBeGreaterThanOrEqual(4.5);status.style.backgroundColor='';
      }
    }
    root.className='v1-root v1-theme-dark v1-contrast-strong'; menuButton.click(); fixture.detectChanges();
    await vi.waitFor(()=>expect(document.querySelector('.portfolio-tile-menu.v1-theme-dark.v1-contrast-strong')).not.toBeNull());
    const menu=document.querySelector<HTMLElement>('.portfolio-tile-menu')!; expect(textContrast(menu)).toBeGreaterThanOrEqual(4.5);
    const rect=menu.getBoundingClientRect(); expect(rect.bottom).toBeLessThanOrEqual(1000); expect(rect.left).toBeGreaterThanOrEqual(0);
    await userEvent.keyboard('{Escape}'); fixture.detectChanges(); root.className='v1-root';
    fixture.destroy();
  });
  it('restores the page, individual expansion, scroll and originating focus after drill-in and cancelled navigation', async () => {
    await page.viewport(1400,1000); const {fixture,root,open,router}=setup();await open('meters');
    await page.getByRole('button',{name:'Next',exact:true}).click();fixture.detectChanges();await settled(root);
    const button=root.querySelector<HTMLButtonElement>('.portfolio-inventory > li:nth-child(4) button')!;button.click();fixture.detectChanges();
    await page.getByRole('menuitemcheckbox',{name:'Show details',exact:true}).click();fixture.detectChanges();await settled(root);
    const target=root.querySelector<HTMLAnchorElement>('.portfolio-inventory > li:nth-child(4) .portfolio-tile__name')!;
    const id=target.dataset['browseId'];target.focus();root.scrollTop=400;
    await vi.waitFor(()=>{fixture.detectChanges();expect(getComputedStyle(root.querySelector('.v1-account-portfolio__sticky')!).paddingBottom).toBe('0px');});
    const position=root.scrollTop;expect(position).toBeGreaterThan(0);
    target.click();await fixture.whenStable();fixture.detectChanges();expect(router.url).toContain('/settings');
    await router.navigateByUrl('/portfolio/meters');fixture.detectChanges();await fixture.whenStable();await settled(root);
    await vi.waitFor(()=>{expect(root.textContent).toContain('Page 2 of 11');expect((document.activeElement as HTMLElement).dataset['browseId']).toBe(id);expect(root.scrollTop).toBeCloseTo(position,0);});
    expect(root.querySelector(`[data-browse-id="${id}"]`)?.closest('article')?.getAttribute('data-detail')).toBe('detailed');
    const browse=TestBed.inject(BrowseStateService);expect(browse.readInventoryView({accountGuid:account().guid,kind:'meters'})?.page).toBe(1);
    const navigate=vi.spyOn(router,'navigate').mockResolvedValueOnce(false);(root.querySelector('.portfolio-inventory .portfolio-tile__name') as HTMLAnchorElement).click();await fixture.whenStable();
    expect(router.url).toBe('/portfolio/meters');expect(root.textContent).toContain('Page 2 of 11');navigate.mockRestore();
    fixture.destroy();
  });
  it('handles small/boundary inventories, each resource, detail changes, narrow layouts, sticky gaps, and all-result printing', async () => {
    await page.viewport(1500,1000);const {fixture,root,open,workspace}=setup(25);await open('facilities');
    expect(root.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(24);
    expect(root.querySelector('.portfolio-tile__location')?.textContent).toContain('Oak Ridge');
    workspace.facilities.update(items=>items.slice(0,24));fixture.detectChanges();await settled(root);expect(root.querySelector('.portfolio-pagination')).toBeNull();
    workspace.facilities.update(items=>items.slice(0,3));fixture.detectChanges();await settled(root);expect(root.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(3);
    for(const resource of ['meters','predictors'] as const) {
      await open(resource);expect(root.querySelectorAll('.portfolio-inventory .portfolio-tile')).toHaveLength(24);
      await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('summary');fixture.detectChanges();await settled(root);
      expect(root.querySelector('.portfolio-inventory .reading-snapshot__readings')).not.toBeNull();
      await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('detailed');fixture.detectChanges();await settled(root);
      expect(root.querySelector('.portfolio-inventory .portfolio-tile')?.getAttribute('data-detail')).toBe('detailed');
      await page.getByRole('combobox',{name:'Detail level',exact:true}).selectOptions('simple');fixture.detectChanges();await settled(root);
    }
    root.scrollTop=350;
    await vi.waitFor(()=>{fixture.detectChanges();expect(root.querySelector('header')!.getBoundingClientRect().bottom).toBeCloseTo(root.querySelector('.portfolio-inventory-toolbar')!.getBoundingClientRect().top,0);});
    root.scrollTop=0;await page.viewport(390,650);fixture.detectChanges();await settled(root);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);expect(root.querySelector('.portfolio-inventory')!.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    expect(getComputedStyle(root.querySelector('.portfolio-inventory')!).gridTemplateColumns.split(' ')).toHaveLength(1);
    const client=cdp() as {send(command:string,parameters:unknown):Promise<void>};await client.send('Emulation.setEmulatedMedia',{media:'print'});
    expect(getComputedStyle(root.querySelector('.portfolio-inventory')!).display).toBe('none');
    const printed=root.querySelector<HTMLElement>('.portfolio-inventory-print')!;expect(getComputedStyle(printed).display).toBe('grid');
    expect(printed.querySelectorAll('app-inventory-tile')).toHaveLength(25);expect(printed.querySelector('button')).toBeNull();
    await client.send('Emulation.setEmulatedMedia',{media:''});fixture.destroy();await page.viewport(1500,1000);
  });
});
