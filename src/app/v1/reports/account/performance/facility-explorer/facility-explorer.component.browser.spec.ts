import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import { echarts } from '@app/v1/shared/charts/echarts';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilityExplorerComponent } from './facility-explorer.component';
import { facilityExplorerFixture } from './facility-explorer.testing';

describe('Facility performance explorer in Chromium', () => {
  afterEach(async () => { vi.restoreAllMocks(); TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it('fits six years and the annual-change column inside a padded report frame and keeps color-scale hover purely informational', async () => {
    await page.viewport(1200, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityExplorerComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, {
      display: 'block', width: '624px', maxWidth: '100%', height: 'auto', overflow: 'visible', padding: '16px', border: '1px solid transparent'
    });
    const original = facilityExplorerFixture(3), years = [2018, 2019, 2020, 2021, 2022, 2023];
    const view = { ...original, annualTotals: years.map(year => ({ year, savings: 3 })), rows: original.rows.map((row, index) => ({ ...row,
      annualData: years.map(year => ({ ...row.annualData[0], year, savings: index === 1 ? -14.4 : 34.05,
        contribution: index === 1 ? -.12 : .12 })) })) };
    fixture.componentRef.setInput('view', view); fixture.detectChanges();
    const host = root.querySelector<HTMLElement>('.explorer-heatmap-chart')!, region = root.querySelector<HTMLElement>('.explorer-scroll')!;
    host.scrollIntoView();
    await vi.waitFor(() => { fixture.detectChanges(); expect(host.querySelector('canvas')).not.toBeNull(); });
    const chart = echarts.getInstanceByDom(host)!, highlight = vi.fn(); chart.on('highlight', highlight);
    for (const metric of ['Savings', 'Contribution']) {
      await page.getByRole('button', { name: metric, exact: true }).click(); fixture.detectChanges();
      await vi.waitFor(() => expect(Math.abs(chart.getWidth() - region.clientWidth)).toBeLessThanOrEqual(1));
      expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth + 1);
      expect(region.offsetHeight - region.clientHeight).toBeLessThanOrEqual(1);
      expect(getComputedStyle(region).overflowX).toBe('hidden');
      expect(getComputedStyle(region, '::-webkit-scrollbar').display).toBe('none');
      const legend = root.querySelector<HTMLElement>('.explorer-legend')!;
      expect(region.contains(legend)).toBe(false);
      expect(getComputedStyle(legend.querySelector('.explorer-legend-gradient')!).backgroundImage).toContain('linear-gradient');
      expect(legend.getBoundingClientRect().top).toBeGreaterThanOrEqual(region.getBoundingClientRect().bottom);
      const selected = fixture.componentInstance.selected()!.id;
      highlight.mockClear();
      await userEvent.hover(legend); fixture.detectChanges();
      expect(highlight).not.toHaveBeenCalled(); expect(fixture.componentInstance.selected()!.id).toBe(selected);
      expect((chart.getOption() as any).visualMap[0].hoverLink).toBe(false);
    }
    fixture.destroy(); expect(chart.isDisposed()).toBe(true);
  });

  it.each([false, true])('pins facility names and annual change while long year ranges scroll (fiscal: %s)', async fiscal => {
    await page.viewport(390, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityExplorerComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    const original = facilityExplorerFixture(3, fiscal), years = Array.from({ length: 24 }, (_, index) => 2000 + index);
    const view = { ...original, annualTotals: years.map(year => ({ year, savings: 3 })), rows: original.rows.map((row, index) => ({ ...row,
      name: `A very long facility name that must wrap and remain identifiable in the accessible values ${index}`,
      annualData: index === 1 ? [] : years.map(year => ({ ...row.annualData[0], year })) })) };
    fixture.componentRef.setInput('view', view); fixture.detectChanges();
    const host = root.querySelector<HTMLElement>('.explorer-heatmap-chart')!; host.scrollIntoView();
    await vi.waitFor(() => { fixture.detectChanges(); expect(host.querySelector('canvas')).not.toBeNull(); });
    const chart = echarts.getInstanceByDom(host)!;
    expect((chart.getOption() as any).xAxis[0].data).toHaveLength(25);
    expect((chart.getOption() as any).xAxis[0].data.slice(0, 2)).toEqual(fiscal ? ['FY 2023', 'FY 2022'] : ['2023', '2022']);
    expect((chart.getOption() as any).xAxis[0].data.at(-2)).toBe(`${fiscal ? 'FY ' : ''}2000`);
    expect((chart.getOption() as any).xAxis[0].data.at(-1)).toBe(`${fiscal ? 'FY ' : ''}2023 annual change (pp)`);
    expect((chart.getOption() as any).series[1].data).toHaveLength(24);
    const scroll = root.querySelector<HTMLElement>('.explorer-scroll')!;
    await vi.waitFor(() => expect(getComputedStyle(scroll).overflowX).toBe('auto'));
    expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
    expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    expect(root.querySelector('.explorer-heatmap tbody th')!.textContent).toBe(view.rows[0].name);
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      for (const width of [390, 900]) {
        await page.viewport(width, 900); fixture.detectChanges();
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(root.querySelector('.explorer-pinned-names')).not.toBeNull();
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        });
        const names = root.querySelector<HTMLElement>('.explorer-pinned-names')!;
        const changes = root.querySelector<HTMLElement>('.explorer-pinned-change')!;
        scroll.scrollLeft = 0;
        const initialChartLeft = host.getBoundingClientRect().left;
        const legend = root.querySelector<HTMLElement>('.explorer-legend')!, legendLeft = legend.getBoundingClientRect().left;
        for (const amount of [.5, 1]) {
          scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) * amount;
          await vi.waitFor(() => {
            expect(names.getBoundingClientRect().left).toBeCloseTo(scroll.getBoundingClientRect().left, 0);
            expect(changes.getBoundingClientRect().right).toBeCloseTo(scroll.getBoundingClientRect().right, 0);
          });
          expect(host.getBoundingClientRect().left).toBeLessThan(initialChartLeft);
          expect(legend.getBoundingClientRect().left).toBeCloseTo(legendLeft, 0);
          expect(legend.getBoundingClientRect().width).toBeLessThanOrEqual(scroll.clientWidth);
          expect(changes.getBoundingClientRect().left - names.getBoundingClientRect().right).toBeGreaterThan(40);
          const nameCell = names.querySelector<HTMLElement>('.explorer-pinned-name')!;
          const valueCell = changes.querySelector<HTMLElement>('.explorer-pinned-value')!;
          expect(nameCell.getBoundingClientRect().height).toBe(48);
          expect(nameCell.getBoundingClientRect().top).toBeCloseTo(valueCell.getBoundingClientRect().top, 0);
          const [, center] = chart.convertToPixel({ seriesIndex: 0 }, [0, 0]) as number[];
          expect(nameCell.getBoundingClientRect().top + 24).toBeCloseTo(host.getBoundingClientRect().top + center, 0);
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        }
      }
    }
    const pinnedButtons = root.querySelectorAll<HTMLButtonElement>('button.explorer-pinned-value');
    pinnedButtons[2].focus();
    await userEvent.keyboard('{Enter}'); fixture.detectChanges();
    expect(fixture.componentInstance.selected()!.id).toBe('facility-2');
    await page.getByRole('button', { name: 'Contribution', exact: true }).click(); fixture.detectChanges();
    expect(pinnedButtons[2].textContent).toBe(fixture.componentInstance.accessibleRows()[2].annualChange);
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.href); });
    root.querySelector<HTMLButtonElement>('.explorer-heatmap .v1-icon-btn')!.click();
    const image = new Image(); image.src = downloads[0]; await image.decode();
    expect(image.naturalWidth).toBeGreaterThanOrEqual(fixture.componentInstance.heatmapWidth());
    expect((chart.getOption() as any).yAxis[0].data.at(-1)).toBe('Totals');
    scroll.scrollLeft = 0; scroll.focus();
    await userEvent.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(scroll.scrollLeft).toBeGreaterThan(0));
    const media = cdp() as { send(command: string, parameters: Record<string, unknown>): Promise<void> };
    try {
      await media.send('Emulation.setEmulatedMedia', { media: 'print' });
      expect(getComputedStyle(root.querySelector('.explorer-pinned')!).display).toBe('none');
    } finally { await media.send('Emulation.setEmulatedMedia', { media: '', features: [] }); }
    fixture.componentRef.setInput('view', original); fixture.detectChanges();
    await page.viewport(900, 900); fixture.detectChanges();
    await vi.waitFor(() => expect(getComputedStyle(scroll).overflowX).toBe('hidden'));
    expect(root.querySelector('.explorer-pinned')).toBeNull();
    expect(getComputedStyle(scroll, '::-webkit-scrollbar').display).toBe('none');
    fixture.destroy(); expect(chart.isDisposed()).toBe(true);
  });

  it.each([false, true])('shows all facilities, focuses real heatmap cells, switches metrics and downloads with fiscal=%s', async fiscal => {
    await page.viewport(1200, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityExplorerComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    const original = facilityExplorerFixture(18, fiscal);
    const view = { ...original, rows: original.rows.map((row, index) => ({ ...row,
      annualData: row.annualData.filter(annual => index !== 17 || annual.year === 2023).map(annual => ({ ...annual,
        changeInSavings: 2.29, changeInContribution: -.5 })) })) };
    const before = structuredClone(view), downloads: { name: string; url: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ name: this.download, url: this.href });
    });
    fixture.componentRef.setInput('view', view); fixture.detectChanges();
    const component = fixture.componentInstance;
    async function rendered(selector: string) {
      const element = root.querySelector<HTMLElement>(selector)!; element.scrollIntoView();
      await vi.waitFor(() => { fixture.detectChanges(); expect(echarts.getInstanceByDom(element)?.getWidth()).toBeGreaterThan(0); expect(element.querySelector('canvas')).not.toBeNull(); });
      return echarts.getInstanceByDom(element)!;
    }
    const heatmap = await rendered('.explorer-heatmap-chart'), trend = await rendered('.explorer-trend-chart');
    await vi.waitFor(() => expectZeroAxis(trend));
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(18);
    expect(root.querySelector('app-pagination')).toBeNull();
    expect((heatmap.getOption() as any).yAxis[0].data).toHaveLength(19);
    expect((heatmap.getOption() as any).yAxis[0].data.at(-1)).toBe('Totals');
    expect((heatmap.getOption() as any).series[3].data).toHaveLength(3);
    const savingsTotals = root.querySelector('.explorer-heatmap tfoot')!.textContent;
    expect(savingsTotals).toContain('Totals');
    expect((heatmap.getOption() as any).series[3].data[0].value).toEqual([0, 18, view.annualTotals[1].savings]);
    expect(heatmap.getHeight()).toBeGreaterThan(window.innerHeight);
    const labels = heatmap.getZr().storage.getDisplayList().filter(element => element.type === 'tspan'
      && /^Plant \d+$/.test((element as unknown as { style: { text: string } }).style.text));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      const bounds = label.getBoundingRect(), [left] = label.transformCoordToGlobal(bounds.x, bounds.y);
      expect(left).toBeGreaterThanOrEqual(0); expect(left).toBeLessThanOrEqual(6);
    }
    expect((heatmap.getOption() as any).series[1].data).toHaveLength(1);
    expect((heatmap.getOption() as any).series[2].data).toHaveLength(18);
    expect(root.querySelector('.explorer-heatmap tbody tr td:last-child')!.textContent).toBe('+2.29 pp');
    expect((heatmap.getOption() as any).xAxis[0].data.at(-1)).toBe(`${fiscal ? 'FY ' : ''}2023 annual change (pp)`);
    expect(root.querySelector('.explorer-heatmap tbody tr:last-child')!.textContent).toContain('—');
    const [x, y] = heatmap.convertToPixel({ seriesIndex: 0 }, [1, 11]) as number[];
    await page.elementLocator(heatmap.getDom()).click({ position: { x, y } }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-11');
    await vi.waitFor(() => expect((trend.getOption() as any).series[0].id).toBe('facility-11'));
    const [totalX, totalY] = heatmap.convertToPixel({ seriesIndex: 3 }, [1, 18]) as number[];
    await page.elementLocator(heatmap.getDom()).click({ position: { x: totalX, y: totalY } }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-11');
    const outline = heatmap.getZr().storage.getDisplayList().find(element => element.type === 'polygon'
      && (element as unknown as { style: { lineWidth: number; fill: string } }).style.lineWidth === 1
      && (element as unknown as { style: { fill: string } }).style.fill === 'transparent');
    expect(outline).toBeDefined();
    const outlineBounds = outline!.getBoundingRect();
    const firstCenter = heatmap.convertToPixel({ seriesIndex: 0 }, [0, 0]) as number[];
    const secondCenter = heatmap.convertToPixel({ seriesIndex: 0 }, [0, 1]) as number[];
    expect(outlineBounds.height).toBeCloseTo(Math.abs(secondCenter[1] - firstCenter[1]) + 1, 0);
    expect((trend.getOption() as any).series[1].lineStyle.type).toBe('dashed');
    root.querySelector<HTMLButtonElement>('.explorer-heatmap .v1-icon-btn')!.click();
    expect(downloads[0].name).toContain('18-facilities'); expect(downloads[0].name).toContain('2023');

    const contribution = page.getByRole('button', { name: 'Contribution', exact: true });
    await contribution.click(); fixture.detectChanges();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(18);
    expect(component.selected()!.id).toBe('facility-11');
    await vi.waitFor(() => expect((trend.getOption() as any).series).toHaveLength(1));
    expect((trend.getOption() as any).xAxis[0].axisLine).toMatchObject({ show: true, onZero: true, lineStyle: { width: 2, type: 'solid' } });
    expect(root.querySelector('.explorer-focus tbody')!.textContent).toContain('pp');
    expect(root.querySelector('.explorer-heatmap tbody tr td:last-child')!.textContent).toBe('-0.5 pp');
    const contributionTotals = root.querySelector('.explorer-heatmap tfoot')!.textContent;
    expect(contributionTotals).toContain('pp');
    await vi.waitFor(() => expect((heatmap.getOption() as any).series[2].data[0].value).toEqual([2, 0, -.5]));
    await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
    await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('Plant 02'); fixture.detectChanges();
    await page.getByRole('button', { name: 'Plant 02', exact: true }).click(); fixture.detectChanges();
    expect(root.querySelector('.explorer-controls select')).toBeNull();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(1);
    expect(root.querySelector('.explorer-heatmap tfoot')!.textContent).toBe(contributionTotals);
    await vi.waitFor(() => expect((heatmap.getOption() as any).series[3].data[0].value).toEqual([0, 1, view.annualTotals[1].contribution]));
    expect(component.selected()!.id).toBe('facility-11');
    root.querySelector<HTMLButtonElement>('.explorer-heatmap .v1-icon-btn')!.click();
    root.querySelector<HTMLButtonElement>('.explorer-focus .v1-icon-btn')!.click();
    expect(downloads[1].name).toContain('Search-Plant-02');
    expect(downloads[2].name).toContain('Plant-12'); expect(downloads[2].name).toContain('Contribution');
    for (const download of downloads) {
      expect(download.url).toMatch(/^data:image\/png;base64,/);
      const image = new Image(); image.src = download.url; await image.decode(); expect(image.naturalWidth).toBeGreaterThan(0);
      if (download === downloads[0]) expect(image.naturalHeight).toBeGreaterThanOrEqual(998);
    }
    const select = root.querySelector<HTMLSelectElement>('.explorer-focus select')!;
    select.focus(); expect(document.activeElement).toBe(select);
    await page.getByRole('combobox', { name: 'Focused facility', exact: true }).selectOptions([...select.options].find(option => option.textContent === 'Plant 18')!.value);
    fixture.detectChanges(); expect(component.selected()!.id).toBe('facility-17');
    await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
    await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('no such plant'); fixture.detectChanges();
    expect(document.querySelector('.facility-options [role=status]')!.textContent).toContain('No matching facilities');
    expect(echarts.getInstanceByDom(root.querySelector<HTMLElement>('.explorer-heatmap-chart')!)).toBe(heatmap);
    await userEvent.keyboard('{Escape}'); fixture.detectChanges();
    await page.getByRole('button', { name: 'Reset facility filters', exact: true }).click(); fixture.detectChanges();
    const restored = await rendered('.explorer-heatmap-chart');
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); fixture.detectChanges();
        await vi.waitFor(() => expect(Math.abs(trend.getWidth() - trend.getDom().clientWidth)).toBeLessThanOrEqual(1));
        await vi.waitFor(() => expectZeroAxis(trend));
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        const region = root.querySelector<HTMLElement>('.explorer-scroll')!;
        await vi.waitFor(() => expect(Math.abs(restored.getWidth() - region.clientWidth)).toBeLessThanOrEqual(1));
        expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth + 1);
        expect(region.scrollHeight).toBeLessThanOrEqual(region.clientHeight + 1);
        region.focus(); expect(document.activeElement).toBe(region);
        expect(Number(getComputedStyle(root.querySelector('.explorer-heading h4')!).fontWeight)).toBeGreaterThanOrEqual(700);
      }
    }
    await userEvent.keyboard('{ArrowRight}');
    expect(root.querySelector('.explorer-scroll')!.scrollLeft).toBe(0);
    const media = cdp() as { send(command: string, parameters: Record<string, unknown>): Promise<void> };
    try {
      await media.send('Emulation.setEmulatedMedia', { media: 'print' }); fixture.detectChanges();
      expect(getComputedStyle(root.querySelector('.explorer-controls')!).display).toBe('none');
      expect(getComputedStyle(root.querySelector('.focused-facility-control')!).display).toBe('none');
      expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(18);
    } finally { await media.send('Emulation.setEmulatedMedia', { media: '', features: [] }); }
    expect(view).toEqual(before); fixture.destroy(); expect(restored.isDisposed()).toBe(true); expect(trend.isDisposed()).toBe(true);
  });
});

function expectZeroAxis(chart: ReturnType<typeof echarts.init>): void {
  const zero = chart.convertToPixel({ yAxisIndex: 0 }, 0) as number;
  expect(chart.getZr().storage.getDisplayList().some(element => {
    if (element.type !== 'line') return false;
    const line = element as unknown as { shape: { x1: number; y1: number; x2: number; y2: number }; style: { lineWidth: number } };
    const first = element.transformCoordToGlobal(line.shape.x1, line.shape.y1);
    const last = element.transformCoordToGlobal(line.shape.x2, line.shape.y2);
    return line.style.lineWidth >= 2 && Math.abs(first[1] - zero) <= 1 && Math.abs(last[1] - zero) <= 1
      && Math.abs(last[0] - first[0]) > chart.getWidth() / 2;
  })).toBe(true);
}
