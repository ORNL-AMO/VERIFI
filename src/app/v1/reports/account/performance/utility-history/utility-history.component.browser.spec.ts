import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceColumns, PerformanceTableRow } from '../performance-report.view';
import { UtilityHistoryComponent } from './utility-history.component';

describe('Utility history layout in Chromium', () => {
  afterEach(async () => { TestBed.resetTestingModule(); await page.viewport(1280, 720); });

  it.each([{ groupByYear: false, fiscal: false, unit: 'MMBtu' }, { groupByYear: true, fiscal: true, unit: 'kgal' }])(
    'shows the full $unit history and separate report-year changes with all utility totals', async ({ groupByYear, fiscal, unit }) => {
      await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
      const fixture = TestBed.createComponent(UtilityHistoryComponent), root = fixture.nativeElement as HTMLElement;
      root.classList.add('v1-root'); Object.assign(root.style, { display: 'block', width: '100%' });
      const setup = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
        includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true, groupPerformanceByYear: groupByYear };
      const years = Array.from({ length: 20 }, (_, index) => 2004 + index);
      const columns = performanceColumns(years, setup, unit, fiscal);
      const rows: PerformanceTableRow[] = ['Electricity', 'Natural Gas'].map(name => ({ id: name, name,
        cells: columns.map(column => ({ label: `${name}:${column.year}:${column.metric}`,
          ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 35 } : { tone: 'positive' as const, strength: .7 }) })) }));
      const totals = columns.map(column => `total:${column.year}:${column.metric}`);
      fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', rows);
      fixture.componentRef.setInput('totals', totals); fixture.componentRef.setInput('groupByYear', groupByYear); fixture.detectChanges();
      const history = root.querySelector<HTMLElement>('.utility-history-scroll')!;
      const annual = root.querySelector<HTMLElement>('.annual-change-section')!;
      expect(root.querySelector('select')).toBeNull();
      expect(history.querySelectorAll('tbody.year-group')).toHaveLength(20);
      expect(history.querySelectorAll('tbody tr')).toHaveLength(60);
      expect(history.querySelectorAll('.totals-row')).toHaveLength(20);
      expect([...history.querySelectorAll('thead th')].map(cell => cell.textContent?.trim()))
        .toEqual(['Year', 'Utility', `Actual (${unit})`, `Adjusted (${unit})`, 'Savings', 'Contribution']);
      expect(history.querySelector('tbody:last-of-type .totals-row')!.textContent).toContain('total:2023:actual');
      expect(annual.querySelector('h4')!.textContent).toContain(`${fiscal ? 'FY ' : ''}2023`);
      expect(annual.querySelectorAll('tbody tr')).toHaveLength(2);
      expect([...annual.querySelectorAll('tfoot td')].map(cell => cell.textContent))
        .toEqual(['total:2023:changeInSavings', 'total:2023:changeInContribution']);
      expect(history.compareDocumentPosition(annual) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      for (const theme of [[], ['v1-theme-dark'], ['v1-theme-dark', 'v1-contrast-strong']]) {
        root.className = ['v1-root', ...theme].join(' ');
        for (const width of [1200, 390]) {
          await page.viewport(width, 900); fixture.detectChanges();
          expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
          // Every year is exposed in the page, with only horizontal overflow contained locally.
          expect(history.scrollHeight).toBeLessThanOrEqual(history.clientHeight + 1);
          expect(history.clientHeight).toBeGreaterThan(window.innerHeight);
          expect(getComputedStyle(history).maxHeight).toBe('none');
          for (const region of root.querySelectorAll<HTMLElement>('[role=region]')) {
            region.focus(); expect(document.activeElement).toBe(region);
            expect(region.getAttribute('aria-label')).toBeTruthy();
          }
          expect(getComputedStyle(history.querySelector('td.positive')!).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
        }
      }
      history.focus(); await userEvent.keyboard('{ArrowRight}');
      await vi.waitFor(() => expect(history.scrollLeft).toBeGreaterThan(0));
      fixture.destroy();
    });
});
