import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import { PerformanceReportModule } from '../performance-report.module';
import { PerformanceTableComponent } from './performance-table.component';

describe('Performance table fixed first column in Chromium', () => {
  afterEach(async () => { TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it.each([false, true])('keeps headers, row names and Totals visible while data scrolls (utility column: %s)', async showUtility => {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(PerformanceTableComponent), root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%' });
    const columns = Array.from({ length: 20 }, (_, index) => ({ id: String(2024 - index), year: 2024 - index,
      metric: 'savings' as const, group: 'Savings', label: String(2024 - index) }));
    const rows = ['A very long manufacturing facility name with multiple production operations', 'Plant B'].map((name, index) => ({
      id: String(index), name, utility: 'Electricity', cells: columns.map(column => ({ value: column.year + index,
        label: `${column.year + index} %`, tone: 'positive' as const, strength: .5 })) }));
    fixture.componentRef.setInput('label', 'Performance details'); fixture.componentRef.setInput('columns', columns);
    fixture.componentRef.setInput('rows', rows); fixture.componentRef.setInput('totals', columns.map(column => `${column.year} %`));
    fixture.componentRef.setInput('showUtility', showUtility); fixture.detectChanges();
    const region = root.querySelector<HTMLElement>('.table-scroll')!;
    for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
      root.className = ['v1-root', ...theme].join(' ');
      for (const width of [1200, 390]) {
        await page.viewport(width, 900); fixture.detectChanges(); region.scrollLeft = 0;
        const frozen = [...root.querySelectorAll<HTMLElement>('thead tr > th:first-child, tbody tr > th:first-child, tfoot tr > th:first-child')];
        const positions = frozen.map(cell => cell.getBoundingClientRect().left);
        const moving = root.querySelector<HTMLElement>('tbody td:last-child')!, originalLeft = moving.getBoundingClientRect().left;
        const overflows = region.scrollWidth > region.clientWidth;
        if (width === 390) expect(overflows).toBe(true);
        expect(frozen[2].getBoundingClientRect().width).toBeLessThan(region.clientWidth * .7);
        for (const amount of overflows ? [.5, 1] : [0]) {
          region.scrollLeft = (region.scrollWidth - region.clientWidth) * amount;
          frozen.forEach((cell, index) => {
            // Collapsed table borders can shift by half a pixel when the cell sticks.
            expect(Math.abs(cell.getBoundingClientRect().left - positions[index])).toBeLessThanOrEqual(1);
            expect(getComputedStyle(cell).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
          });
          if (overflows) expect(moving.getBoundingClientRect().left).toBeLessThan(originalLeft);
        }
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
      }
    }
    region.scrollLeft = 0; region.focus(); await userEvent.keyboard('{ArrowRight}');
    await vi.waitFor(() => expect(region.scrollLeft).toBeGreaterThan(0));
    root.querySelector<HTMLButtonElement>('thead tr:last-child th:first-child button')!.click(); fixture.detectChanges();
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant B');
    expect(root.querySelector('tfoot th')!.textContent).toBe('Totals');
    if (showUtility) expect((root.querySelector('tfoot th') as HTMLTableCellElement).colSpan).toBe(1);
    const media = cdp() as { send(command: string, parameters: Record<string, unknown>): Promise<void> };
    try {
      await media.send('Emulation.setEmulatedMedia', { media: 'print' });
      expect(getComputedStyle(root.querySelector('tbody th')!).position).toBe('static');
    } finally { await media.send('Emulation.setEmulatedMedia', { media: '', features: [] }); }
    fixture.destroy();
  });
});
