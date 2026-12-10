import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilityDetailsComponent } from './facility-details.component';
import { facilityDetailsFixture } from './facility-details.testing';
import { PerformanceRankingComponent } from '../ranking/performance-ranking.component';

describe('Facility details in Chromium', () => {
  afterEach(async () => { TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it.each(['MMBtu', 'kgal'])('shows all years and facilities with keyboard search and contained tables with %s', async unit => {
    await page.viewport(1200, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityDetailsComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    const original = facilityDetailsFixture(false, unit, 18);
    const data = { ...original, rows: original.rows.map(row => ({ ...row, name: `${row.name} — Manufacturing campus with a long facility name` })) };
    const before = structuredClone(data);
    for (const [key, value] of Object.entries({ ...data, reportYear: 2023, fiscal: unit === 'kgal' })) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    expect(root.querySelectorAll('.facility-row')).toHaveLength(54);
    expect(root.querySelectorAll('.annual-change tbody tr')).toHaveLength(18);
    const region = root.querySelector<HTMLElement>('[role=region]')!;
    expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth + 1);
    expect(root.querySelectorAll('tbody.year-group')).toHaveLength(3);
    expect(root.querySelector('select')).toBeNull();
    await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
    await page.getByRole('searchbox', { name: 'Search facilities', exact: true }).fill('Plant 02'); fixture.detectChanges();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}'); fixture.detectChanges();
    expect(root.querySelectorAll('.facility-row')).toHaveLength(3);
    expect(root.querySelectorAll('.annual-change tbody tr')).toHaveLength(1);
    await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
    await page.getByRole('button', { name: 'All facilities', exact: true }).click(); fixture.detectChanges();
    expect(root.querySelectorAll('.facility-row')).toHaveLength(54);
    expect(root.querySelector('.annual-change h4')!.textContent).toContain('2023');
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      expect(getComputedStyle(root.querySelector('td.negative')!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); fixture.detectChanges();
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        for (const scroll of root.querySelectorAll<HTMLElement>('.table-scroll')) {
          expect(scroll.scrollHeight).toBeLessThanOrEqual(scroll.clientHeight + 1);
          expect(getComputedStyle(scroll).maxHeight).toBe('none');
        }
      }
      await page.getByRole('button', { name: /^Choose facility:/ }).click(); fixture.detectChanges();
      const popup = document.querySelector<HTMLElement>('.facility-menu')!;
      await vi.waitFor(() => {
        const bounds = popup.getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0); expect(bounds.right).toBeLessThanOrEqual(390);
        expect(popup.closest('.v1-root')!.getBoundingClientRect().height).toBeCloseTo(bounds.height, 0);
      });
      expect(popup.closest('.v1-root')!.classList.contains('v1-theme-dark')).toBe(theme.includes('v1-theme-dark'));
      await userEvent.keyboard('{Escape}'); fixture.detectChanges();
      expect(document.querySelector('.facility-menu')).toBeNull();
    }
    expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
    region.scrollLeft = region.scrollWidth; expect(region.scrollLeft).toBeGreaterThan(0);
    const media = cdp() as { send(command: string, parameters: Record<string, unknown>): Promise<void> };
    try {
      await media.send('Emulation.setEmulatedMedia', { media: 'print' });
      expect(getComputedStyle(root.querySelector('.details-controls')!).display).toBe('none');
      expect(getComputedStyle(region).overflowX).toBe('visible');
    } finally { await media.send('Emulation.setEmulatedMedia', { media: '' }); }
    expect(data).toEqual(before); fixture.destroy();
  });

  it('keeps top/low ranking values readable and independently sortable at narrow widths', async () => {
    await page.viewport(390, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(PerformanceRankingComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    fixture.componentRef.setInput('label', 'Facility performance');
    fixture.componentRef.setInput('ranking', { metric: 'contribution', title: 'Contribution', rows: [
      { rank: 1, high: 'Long manufacturing campus name for the best contribution', highValue: '12 %', highNumber: 12, low: 'Low plant A', lowValue: '-10 %', lowNumber: -10 },
      { rank: 2, high: 'Another plant', highValue: '3 %', highNumber: 3, low: 'Low plant B', lowValue: '-5 %', lowNumber: -5 }
    ] }); fixture.detectChanges();
    const panels = root.querySelectorAll<HTMLElement>('.ranking-panels > section');
    expect(panels).toHaveLength(2);
    expect(panels[1].getBoundingClientRect().top).toBeGreaterThanOrEqual(panels[0].getBoundingClientRect().bottom);
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
    const button = panels[0].querySelector<HTMLButtonElement>('th:last-child button')!;
    button.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
    expect(panels[0].querySelector('tbody tr')!.textContent).toContain('Another plant');
    expect(panels[1].querySelector('tbody tr')!.textContent).toContain('Low plant A');
    expect(document.activeElement).toBe(button); fixture.destroy();
  });
});
