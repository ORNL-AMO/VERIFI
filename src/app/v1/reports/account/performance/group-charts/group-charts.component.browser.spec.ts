import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { echarts } from '@app/v1/shared/charts/echarts';
import { PerformanceReportModule } from '../performance-report.module';
import { GroupChartsComponent } from './group-charts.component';
import { groupChartsFixture } from './group-charts.testing';

describe('Group performance charts in Chromium', () => {
  afterEach(async () => { vi.restoreAllMocks(); TestBed.resetTestingModule(); await page.viewport(1280, 720); });
  it.each(['MMBtu', 'kgal'])('renders both metrics, filters, pages and downloads with %s', async unit => {
    await page.viewport(1200, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(GroupChartsComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    const input = { ...groupChartsFixture(18), unit, fiscal: unit === 'kgal' }, before = structuredClone(input);
    const downloads: { name: string; url: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push({ name: this.download, url: this.href }); });
    fixture.componentRef.setInput('view', input); fixture.componentRef.setInput('pageSize', 7); fixture.detectChanges();
    const component = fixture.componentInstance;
    async function chart(selector: string) {
      const element = root.querySelector<HTMLElement>(selector)!; element.scrollIntoView();
      await vi.waitFor(() => {
        fixture.detectChanges(); const instance = echarts.getInstanceByDom(element);
        expect(instance?.getWidth()).toBeGreaterThan(0);
        expect((instance?.getOption() as any)?.series?.length).toBeGreaterThan(0);
      });
      return echarts.getInstanceByDom(element)!;
    }
    const waterfall = await chart('.group-waterfall');
    expect(root.querySelectorAll('figure')).toHaveLength(1); expect(root.querySelector('.group-ranked')).toBeNull();
    expect((waterfall.getOption() as any).series[0].data).toHaveLength(19);
    expect((waterfall.getOption() as any).xAxis[0].name).toContain(unit);
    await page.getByRole('button', { name: 'Ranked Group', exact: true }).click(); fixture.detectChanges();
    const ranked = await chart('.group-ranked');
    expect(waterfall.isDisposed()).toBe(true); expect(root.querySelector('.group-waterfall')).toBeNull();
    expect((ranked.getOption() as any).series[0].data).toHaveLength(7);
    await page.getByRole('button', { name: 'Next page', exact: true }).click(); fixture.detectChanges();
    await vi.waitFor(() => expect((ranked.getOption() as any).yAxis[0].data[0]).toMatch(/^8\. /));
    expect(component.pageRows()).toHaveLength(7);
    const contribution = root.querySelectorAll<HTMLButtonElement>('.metric-switch button')[1];
    contribution.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
    expect(document.activeElement).toBe(contribution); expect(component.page()).toBe(1);
    await vi.waitFor(() => expect((ranked.getOption() as any).xAxis[0].name).toBe('Contribution (pp)'));
    const total = component.steps().at(-1)!.end;
    await page.getByRole('searchbox', { name: 'Search groups' }).fill('Facility 2 ('); fixture.detectChanges();
    expect(component.filtered()).toHaveLength(1); expect(component.steps()).toHaveLength(3);
    expect(component.steps().at(-1)!.end).toBe(total);
    await page.getByRole('button', { name: 'Breakdown by Group', exact: true }).click(); fixture.detectChanges();
    const filteredWaterfall = await chart('.group-waterfall');
    expect(ranked.isDisposed()).toBe(true); expect(component.filtered()).toHaveLength(1); expect(component.metric()).toBe('contribution');
    await page.getByRole('button', { name: 'Download group waterfall as PNG', exact: true }).click();
    await page.getByRole('button', { name: 'Ranked Group', exact: true }).click(); fixture.detectChanges();
    const filteredRanked = await chart('.group-ranked');
    expect(filteredWaterfall.isDisposed()).toBe(true);
    await page.getByRole('button', { name: 'Download ranked groups as PNG', exact: true }).click();
    expect(downloads).toHaveLength(2);
    for (const download of downloads) {
      expect(download.name).toContain('2023'); expect(download.name).toContain('Contribution');
      expect(download.url).toMatch(/^data:image\/png;base64,/);
      const decoded = new Image(); decoded.src = download.url; await decoded.decode(); expect(decoded.naturalWidth).toBeGreaterThan(0);
    }
    component.clearFilters(); fixture.detectChanges();
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      for (const width of [1200, 390, 320]) {
        await page.viewport(width, 900); fixture.detectChanges();
        await vi.waitFor(() => { fixture.detectChanges(); expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1); });
      }
    }
    await page.getByRole('searchbox', { name: 'Search groups' }).fill('no match'); fixture.detectChanges();
    expect(root.querySelector('canvas')).toBeNull(); expect(filteredRanked.isDisposed()).toBe(true);
    expect(input).toEqual(before); fixture.destroy();
  });
});
