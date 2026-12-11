import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilityDetailsComponent } from './facility-details.component';
import { facilityDetailsFixture } from './facility-details.testing';
import { PerformanceRankingComponent } from '../ranking/performance-ranking.component';

describe('Facility details in Chromium', () => {
  afterEach(async () => { TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it.each(['MMBtu', 'kgal'])('shows all facilities in four sortable metric tables without filters with %s', async unit => {
    await page.viewport(1200, 900);
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityDetailsComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%', height: 'auto', overflow: 'visible' });
    const original = facilityDetailsFixture(unit === 'kgal', unit, 18);
    const data = { ...original, rows: original.rows.map(row => ({ ...row, name: row.name + ' — Manufacturing campus with a long facility name' })) };
    const before = structuredClone(data);
    for (const [key, value] of Object.entries(data)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    const tables = [...root.querySelectorAll<HTMLElement>('app-performance-table')];
    const toggle = root.querySelector<HTMLButtonElement>('.performance-usage-toggle')!;
    const usage = root.querySelector<HTMLElement>('.performance-usage-tables')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false'); expect(getComputedStyle(usage).display).toBe('none');
    expect(tables[2].getBoundingClientRect().height).toBeGreaterThan(0);
    expect(tables[3].getBoundingClientRect().height).toBeGreaterThan(0);
    toggle.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Facility Performance Details']);
    expect(tables).toHaveLength(4);
    expect(root.querySelector('select, input, app-performance-facility-select')).toBeNull();
    expect(tables.map(table => table.querySelectorAll('tbody tr').length)).toEqual([18, 18, 18, 18]);
    expect(tables.map(table => table.querySelectorAll('thead tr:last-child th').length)).toEqual([4, 4, 5, 5]);
    expect([...root.querySelectorAll('thead th')].map(cell => cell.textContent?.trim())).not.toContain('State');
    expect(tables[0].querySelector('thead')!.textContent).toContain('Actual (' + unit + ')');
    expect(tables[3].querySelector('thead')!.textContent).toContain('Contribution (pp)');
    expect(tables[3].querySelector('tbody')!.textContent).toContain('pp');
    const totals = tables.map(table => table.querySelector('tfoot')!.textContent);
    const nameSort = tables[2].querySelector<HTMLButtonElement>('thead tr:last-child th:first-child button')!;
    nameSort.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
    expect(tables[2].querySelector('tbody th')!.textContent).toContain('Plant 18');
    expect(tables[0].querySelector('tbody th')!.textContent).toContain('Plant 01');
    expect(tables.map(table => table.querySelector('tfoot')!.textContent)).toEqual(totals);
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      expect(getComputedStyle(root.querySelector('td.negative')!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); fixture.detectChanges();
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        for (const [index, table] of tables.entries()) {
          const region = table.querySelector<HTMLElement>('[role=region]')!;
          expect(region.scrollHeight).toBeLessThanOrEqual(region.clientHeight + 1);
          expect(getComputedStyle(region).maxHeight).toBe('none');
          region.focus(); expect(document.activeElement).toBe(region);
          expect(region.getAttribute('aria-label')).toBeTruthy();
          if (index > 0) expect(table.getBoundingClientRect().top - tables[index - 1].getBoundingClientRect().bottom).toBeGreaterThanOrEqual(24);
        }
      }
    }
    const region = tables[0].querySelector<HTMLElement>('[role=region]')!;
    expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
    region.scrollLeft = region.scrollWidth; expect(region.scrollLeft).toBeGreaterThan(0);
    const media = cdp() as { send(command: string, parameters: Record<string, unknown>): Promise<void> };
    toggle.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
    expect(getComputedStyle(usage).display).toBe('none');
    try {
      await media.send('Emulation.setEmulatedMedia', { media: 'print' });
      expect(root.querySelectorAll('table')).toHaveLength(4);
      expect(root.querySelectorAll('tbody tr')).toHaveLength(72);
      expect(getComputedStyle(usage).display).toBe('grid');
      expect(getComputedStyle(toggle).display).toBe('none');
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
