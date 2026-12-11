import { TestBed } from '@angular/core/testing';
import { cdp, page, userEvent } from 'vitest/browser';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceColumns, PerformanceTableRow } from '../performance-report.view';
import { UtilityHistoryComponent } from './utility-history.component';

function emulateMedia(media: '' | 'print'): Promise<void> {
  const session = cdp() as { send(method: 'Emulation.setEmulatedMedia', params: { media: string }): Promise<void> };
  return session.send('Emulation.setEmulatedMedia', { media });
}

describe('Utility metric tables in Chromium', () => {
  afterEach(async () => { await emulateMedia(''); TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it.each([{ groupByYear: false, fiscal: false, unit: 'MMBtu' }, { groupByYear: true, fiscal: true, unit: 'kgal' }])(
    'stacks four $unit tables with all years, independent sorting and preserved corporate totals', async ({ groupByYear, fiscal, unit }) => {
      await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
      const fixture = TestBed.createComponent(UtilityHistoryComponent), root = fixture.nativeElement as HTMLElement;
      root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%' });
      const setup = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
        includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true, groupPerformanceByYear: groupByYear };
      const years = Array.from({ length: 20 }, (_, index) => 2004 + index);
      const columns = performanceColumns(years, setup, unit, fiscal);
      const rows: PerformanceTableRow[] = ['Electricity', 'Natural Gas'].map(name => ({ id: name, name,
        cells: columns.map(column => ({ label: name + ':' + column.year + ':' + column.metric,
          ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 35 } : { tone: 'positive' as const, strength: .7 }) })) }));
      const totals = columns.map(column => 'total:' + column.year + ':' + column.metric);
      fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', rows);
      fixture.componentRef.setInput('totals', totals); fixture.detectChanges();
      const tables = [...root.querySelectorAll<HTMLElement>('app-performance-table')];
      const regions = tables.map(table => table.querySelector<HTMLElement>('[role=region]')!);
      const toggle = root.querySelector<HTMLButtonElement>('.performance-usage-toggle')!;
      const usage = root.querySelector<HTMLElement>('.performance-usage-tables')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(usage.hidden).toBe(true); expect(getComputedStyle(usage).display).toBe('none');
      expect(tables[2].getBoundingClientRect().height).toBeGreaterThan(0);
      expect(tables[3].getBoundingClientRect().height).toBeGreaterThan(0);
      toggle.focus(); await userEvent.keyboard('{Tab}');
      expect(document.activeElement).toBe(regions[2]);
      toggle.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
      expect(toggle.getAttribute('aria-expanded')).toBe('true'); expect(usage.hidden).toBe(false);
      expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Utility Performance Details']);
      expect(regions.map(region => region.getAttribute('aria-label'))).toEqual(['Actual', 'Adjusted', 'Savings', 'Contribution']);
      expect(tables.map(table => table.querySelectorAll('tbody tr').length)).toEqual([2, 2, 2, 2]);
      expect(tables.map(table => table.querySelectorAll('tfoot td').length)).toEqual([20, 20, 21, 21]);
      for (const [index, metric] of ['actual', 'adjusted', 'savings', 'contribution'].entries()) {
        expect(tables[index].querySelector('tfoot')!.textContent).toContain('total:2023:' + metric);
        expect(tables[index].querySelector('thead')!.textContent).toContain(fiscal ? 'FY 2004' : '2004');
      }
      expect(tables[2].querySelector('tfoot td:last-child')!.textContent).toBe('total:2023:changeInSavings');
      expect(tables[3].querySelector('tfoot td:last-child')!.textContent).toBe('total:2023:changeInContribution');

      for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
        root.className = ['v1-root', ...theme].join(' ');
        for (const width of [1200, 390]) {
          await page.viewport(width, 900); fixture.detectChanges();
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
          expect(toggle.getBoundingClientRect().width).toBeGreaterThan(root.clientWidth * .9);
          for (const [index, region] of regions.entries()) {
            expect(region.scrollHeight).toBeLessThanOrEqual(region.clientHeight + 1);
            expect(getComputedStyle(region).maxHeight).toBe('none');
            region.focus(); expect(document.activeElement).toBe(region);
            expect(region.getAttribute('aria-label')).toBeTruthy();
            expect(getComputedStyle(region.querySelector('thead th')!).position).toBe('static');
            if (index > 0) expect(tables[index].getBoundingClientRect().top - tables[index - 1].getBoundingClientRect().bottom).toBeGreaterThanOrEqual(24);
          }
          expect(getComputedStyle(tables[0].querySelector('td.usage')!).backgroundImage).not.toBe('none');
          expect(getComputedStyle(tables[2].querySelector('td.positive')!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
        }
      }
      regions[0].focus(); await userEvent.keyboard('{ArrowRight}');
      await vi.waitFor(() => expect(regions[0].scrollLeft).toBeGreaterThan(0));
      tables[2].querySelector<HTMLButtonElement>('th button')!.focus(); await userEvent.keyboard(' '); fixture.detectChanges();
      expect([...tables[2].querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Natural Gas', 'Electricity']);
      expect(tables[0].querySelector('tbody th')!.textContent).toBe('Electricity');
      toggle.focus(); await userEvent.keyboard('{Enter}'); fixture.detectChanges();
      expect(getComputedStyle(usage).display).toBe('none');
      expect(tables[2].getBoundingClientRect().height).toBeGreaterThan(0);
      await emulateMedia('print');
      expect(root.querySelectorAll('table')).toHaveLength(4);
      expect(getComputedStyle(toggle).display).toBe('none');
      expect(getComputedStyle(usage).display).toBe('grid');
      for (const table of tables) expect(getComputedStyle(table).display).not.toBe('none');
      fixture.destroy();
    });
});
