import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import * as echarts from 'echarts/core';
import { PerformanceReportModule } from '../performance-report.module';
import { PerformanceOverviewComponent } from './performance-overview.component';
import { PerformanceContributionStep, PerformanceOverviewView } from './performance-overview.view';

describe('Performance summary charts in Chromium', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    await page.viewport(1280, 720);
  });

  it('renders every waterfall facility, pages the ranked canvas, resizes and exports the displayed data', async () => {
    await page.viewport(1200, 900);
    let running = 0;
    const steps: PerformanceContributionStep[] = Array.from({ length: 18 }, (_, index) => {
      const value = index % 3 === 0 ? -.1 : .2, start = running;
      running += value;
      return { id: `plant-${index}`, label: `Plant ${index + 1}`, members: [`Plant ${index + 1}`], value, start, end: running, total: false };
    });
    steps.push({ id: 'total', label: 'Corporate total', members: [], value: running, start: 0, end: running, total: true });
    const view: PerformanceOverviewView = { period: '2024 · Source energy performance', takeaway: 'Actual usage was below the adjusted baseline.',
      metrics: [{ id: 'savings', label: 'Corporate savings', value: '1.8', unit: '%', detail: '', tone: 'positive' }], steps };
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(PerformanceOverviewComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root');
    Object.assign(root.style, { display: 'block', width: '100%' });
    fixture.componentRef.setInput('view', view); fixture.detectChanges();
    const waterfall = root.querySelector<HTMLElement>('.overview-chart')!;
    const ranked = root.querySelector<HTMLElement>('.ranked-chart')!;
    async function rendered(host: HTMLElement) {
      host.scrollIntoView();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(echarts.getInstanceByDom(host)?.getWidth()).toBeGreaterThan(0);
        expect(host.querySelector('canvas')).not.toBeNull();
      });
      return echarts.getInstanceByDom(host)!;
    }
    const waterfallChart = await rendered(waterfall);
    expect((waterfallChart.getOption() as any).yAxis[0].data).toHaveLength(19);
    const rankedChart = await rendered(ranked);
    expect((rankedChart.getOption() as any).yAxis[0].data).toHaveLength(10);
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    await vi.waitFor(() => expect((rankedChart.getOption() as any).yAxis[0].data).toHaveLength(8));
    expect(root.querySelector('.ranked-range')!.textContent).toContain('11–18 of 18');

    const downloads: { name: string; url: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ name: this.download, url: this.href });
    });
    root.querySelector<HTMLButtonElement>('app-ranked-contribution-chart figcaption button')!.click();
    root.querySelector<HTMLButtonElement>('.overview-chart-heading button')!.click();
    expect(downloads).toHaveLength(2);
    expect(downloads[0].name).toMatch(/^Ranked-Facility-Contributions-+page-2\.png$/);
    expect(downloads[1].name).toBe('Savings-Breakdown-by-Facility.png');
    for (const download of downloads) {
      expect(download.url).toMatch(/^data:image\/png;base64,/);
      const image = new Image(); image.src = download.url; await image.decode();
      expect(image.naturalWidth).toBeGreaterThan(0); expect(image.naturalHeight).toBeGreaterThan(0);
    }
    for (const width of [1200, 390]) {
      await page.viewport(width, 900);
      for (const host of [waterfall, ranked]) {
        const chart = await rendered(host);
        await vi.waitFor(() => expect(Math.abs(chart.getWidth() - host.clientWidth)).toBeLessThanOrEqual(1));
      }
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    }
    fixture.destroy();
    expect(waterfallChart.isDisposed()).toBe(true); expect(rankedChart.isDisposed()).toBe(true);
  });
});
