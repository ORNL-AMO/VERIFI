import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import * as echarts from 'echarts/core';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceSummaryResult, SUMMARY_CONTEXT } from '../testing/performance-summary-fixture';
import { PerformanceOverviewComponent } from './performance-overview.component';

function emulateMedia(media: '' | 'print'): Promise<void> {
  const session = cdp() as { send(method: 'Emulation.setEmulatedMedia', params: { media: string }): Promise<void> };
  return session.send('Emulation.setEmulatedMedia', { media });
}

describe('Performance summary charts in Chromium', () => {
  afterEach(async () => {
    await emulateMedia('');
    vi.restoreAllMocks(); TestBed.resetTestingModule(); await page.viewport(1280, 720);
  });

  it.each([{ water: false, fiscal: false, unit: 'MMBtu' }, { water: true, fiscal: true, unit: 'kgal' }])(
    'switches one graph, previews years, filters, resizes and downloads $unit results', async context => {
      await page.viewport(1200, 900);
      const result = performanceSummaryResult(Array.from({ length: 18 }, (_, index) => index % 3 === 0 ? -.1 : .2));
      const before = structuredClone(result), downloads: { name: string; url: string }[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push({ name: this.download, url: this.href });
      });
      await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
      const fixture = TestBed.createComponent(PerformanceOverviewComponent), root = fixture.nativeElement as HTMLElement;
      root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%' });
      fixture.componentRef.setInput('result', result);
      fixture.componentRef.setInput('rankedPageSize', 7);
      fixture.componentRef.setInput('context', { ...SUMMARY_CONTEXT, ...context }); fixture.detectChanges();
      async function rendered(selector: string) {
        const host = root.querySelector<HTMLElement>(selector)!; host.scrollIntoView();
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(echarts.getInstanceByDom(host)?.getWidth()).toBeGreaterThan(0);
          expect(host.querySelector('canvas')).not.toBeNull();
        });
        expect(root.querySelectorAll('.overview-chart, .ranked-chart')).toHaveLength(1);
        return echarts.getInstanceByDom(host)!;
      }
      const waterfall = await rendered('.overview-chart');
      expect((waterfall.getOption() as any).yAxis[0].data).toHaveLength(19);
      expect(root.querySelector('app-ranked-contribution-chart')).toBeNull();
      const rankedButton = root.querySelector<HTMLButtonElement>('.overview-graph-switch button:last-child')!;
      rankedButton.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
      expect(rankedButton.getAttribute('aria-pressed')).toBe('true');
      expect(waterfall.isDisposed()).toBe(true);
      const ranked = await rendered('.ranked-chart');
      expect((ranked.getOption() as any).yAxis[0].data).toHaveLength(7);
      await page.getByRole('button', { name: 'Next page', exact: true }).click(); fixture.detectChanges();
      await vi.waitFor(() => expect((ranked.getOption() as any).yAxis[0].data).toHaveLength(7));
      expect(root.querySelector('.ranked-range')!.textContent).toContain('8–14 of 18');
      root.querySelector<HTMLButtonElement>('app-ranked-contribution-chart figcaption button')!.click();
      expect(downloads[0].name).toContain('2023'); expect(downloads[0].name).toContain('page-2');

      await page.getByRole('combobox', { name: 'Contribution', exact: true }).selectOptions('negative'); fixture.detectChanges();
      expect(root.querySelector('.ranked-range')!.textContent).toContain('1–6 of 6');
      await page.getByRole('combobox', { name: 'Sort by', exact: true }).selectOptions('offsets'); fixture.detectChanges();
      await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
      await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('Plant 1'); fixture.detectChanges();
      await page.getByRole('button', { name: 'Plant 1', exact: true }).click(); fixture.detectChanges();
      expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
      expect(root.querySelector('.overview-metric__value')!.textContent).toBe('1.8');
      const year = root.querySelector<HTMLSelectElement>('.overview-preview-controls select')!;
      await page.getByRole('combobox', { name: 'Preview Year', exact: true })
        .selectOptions([...year.options].find(option => option.textContent?.includes('2022'))!.value);
      fixture.detectChanges();
      expect(root.querySelector('.overview-empty')!.textContent).toContain('No facilities match');
      expect(ranked.isDisposed()).toBe(true);
      expect([...root.querySelectorAll('.overview-metric__value')].map(cell => cell.textContent)).toEqual(['15', '15', '—']);
      expect(root.querySelector('#performance-preview-note')!.textContent).toContain('2023');
      await page.getByRole('combobox', { name: 'Contribution', exact: true }).selectOptions('all'); fixture.detectChanges();
      await page.getByRole('button', { name: 'Savings Breakdown by Facility', exact: true }).click(); fixture.detectChanges();
      const filtered = await rendered('.overview-chart');
      expect((filtered.getOption() as any).yAxis[0].data).toHaveLength(3);
      expect(root.querySelector('tbody')!.textContent).toContain('Other facilities (17)');
      expect(root.querySelector('tbody tr:last-child')!.textContent).toContain('15%');
      root.querySelector<HTMLButtonElement>('.overview-chart-heading button')!.click();
      expect(downloads[1].name).toContain('2022'); expect(downloads[1].name).toContain('Search-Plant-1');
      expect(JSON.stringify(filtered.getOption())).toContain('2022');
      expect(JSON.stringify(filtered.getOption())).toContain('Largest offsets');
      await page.getByRole('button', { name: 'Clear filters', exact: true }).click(); fixture.detectChanges();
      expect(fixture.componentInstance.selectedYear()).toBe(2022);
      expect(root.querySelectorAll('tbody tr')).toHaveLength(19);
      for (const download of downloads) {
        expect(download.url).toMatch(/^data:image\/png;base64,/);
        const image = new Image(); image.src = download.url; await image.decode();
        expect(image.naturalWidth).toBeGreaterThan(0); expect(image.naturalHeight).toBeGreaterThan(0);
      }
      const charts: echarts.ECharts[] = [waterfall, ranked, filtered];
      for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
        root.className = ['v1-root', ...theme].join(' ');
        for (const width of [1200, 390]) {
          await page.viewport(width, 900);
          for (const graph of ['Savings Breakdown by Facility', 'Ranked Facility Contributions']) {
            await page.getByRole('button', { name: graph, exact: true }).click(); fixture.detectChanges();
            const chart = await rendered(graph.startsWith('Savings') ? '.overview-chart' : '.ranked-chart');
            charts.push(chart);
            await vi.waitFor(() => expect(Math.abs(chart.getWidth() - chart.getDom().clientWidth)).toBeLessThanOrEqual(1));
            expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
            const filters = root.querySelector('.overview-filters')!;
            const facility = filters.querySelector<HTMLButtonElement>('.facility-trigger')!;
            const facilityLabel = filters.querySelector<HTMLElement>('.facility-label')!;
            const appearance = (element: Element, properties: readonly string[]) => {
              const style = getComputedStyle(element);
              return properties.map(property => style.getPropertyValue(property));
            };
            const typography = ['font-family', 'font-size', 'font-weight', 'line-height', 'color'];
            const controlStyle = [...typography, 'padding', 'border', 'border-radius', 'background-color',
              'background-image', 'background-position', 'background-size', 'box-shadow', 'min-height'];
            for (const select of filters.querySelectorAll<HTMLSelectElement>('select')) {
              expect(appearance(facility, controlStyle)).toEqual(appearance(select, controlStyle));
              expect(appearance(facilityLabel, typography)).toEqual(appearance(select.parentElement!, typography));
              expect(Math.abs(facility.getBoundingClientRect().width - select.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
              expect(Math.abs(facility.getBoundingClientRect().height - select.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
            }
            const preview = root.querySelector<HTMLElement>('.overview-preview-controls')!.getBoundingClientRect();
            const dropdown = year.getBoundingClientRect();
            const note = root.querySelector<HTMLElement>('#performance-preview-note')!.getBoundingClientRect();
            expect(Math.abs((dropdown.left + dropdown.right - preview.left - preview.right) / 2)).toBeLessThanOrEqual(1);
            expect(note.top).toBeGreaterThan(dropdown.bottom);
            expect(note.left).toBeGreaterThanOrEqual(preview.left);
            expect(note.right).toBeLessThanOrEqual(preview.right);
            expect(Number(getComputedStyle(root.querySelector('figure h4')!).fontWeight)).toBeGreaterThanOrEqual(700);
            const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
            expect(parseFloat(getComputedStyle(year).fontSize)).toBeGreaterThanOrEqual(rootFontSize);
            expect(parseFloat(getComputedStyle(rankedButton).fontSize)).toBeGreaterThanOrEqual(rootFontSize);
            const metrics = root.querySelector('.overview-metrics')!.getBoundingClientRect();
            const switchBounds = root.querySelector('.overview-graph-switch')!.getBoundingClientRect();
            expect(switchBounds.top - metrics.bottom).toBeGreaterThanOrEqual(rootFontSize);
          }
        }
      }
      await emulateMedia('print');
      expect(getComputedStyle(year).display).toBe('none');
      expect(getComputedStyle(root.querySelector('#performance-preview-note')!).display).not.toBe('none');
      expect(result).toEqual(before);
      fixture.destroy(); expect(charts.every(chart => chart.isDisposed())).toBe(true);
    }, 30_000);
});
