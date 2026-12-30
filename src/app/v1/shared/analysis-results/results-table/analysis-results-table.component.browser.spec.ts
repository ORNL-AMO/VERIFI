import { TestBed } from '@angular/core/testing';
import { page, server, userEvent } from 'vitest/browser';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import { AnalysisResultsTableComponent } from './analysis-results-table.component';
import { AnalysisResultsTableModule } from './analysis-results-table.module';

describe('Shared Analysis table styles in Chromium', () => {
  it('activates a metric header from the keyboard and announces the active sort', async () => {
    TestBed.configureTestingModule({ imports: [AnalysisResultsTableModule] });
    const fixture = TestBed.createComponent(AnalysisResultsTableComponent);
    fixture.componentRef.setInput('view', {
      headers: [{ id: 'fiscalYear', label: 'Fiscal Year', section: 'period' },
        { id: 'actualEnergy', label: 'Actual', section: 'use' }],
      rows: [{ key: '2025-01', label: 'Jan 2025', markers: [], cells: [{ value: null, text: '2025' }, { value: 42 }] }]
    });
    fixture.componentRef.setInput('period', 'monthly');
    fixture.componentRef.setInput('caption', 'Monthly results');
    fixture.componentRef.setInput('sort', { id: 'period', direction: 'ascending' });
    const onSort = vi.fn((id: string) => fixture.componentRef.setInput('sort', { id, direction: 'descending' }));
    fixture.componentInstance.sortRequested.subscribe(onSort);
    fixture.detectChanges();

    const headers = fixture.nativeElement.querySelectorAll('thead button') as NodeListOf<HTMLButtonElement>;
    expect(Array.from(headers, header => header.textContent?.trim())).toEqual(['Month', 'Fiscal Year', 'Actual']);
    const actual = headers[2];
    actual.focus();
    await userEvent.keyboard('{Enter}');
    fixture.detectChanges();
    expect(onSort).toHaveBeenCalledWith('actualEnergy');
    expect(actual.parentElement?.getAttribute('aria-sort')).toBe('descending');
    expect(headers[0].parentElement?.hasAttribute('aria-sort')).toBe(false);
    expect(document.activeElement).toBe(actual);
    fixture.destroy();
  });

  it('retains numeric alignment, themed headings and keyboard scrolling after sharing its table foundation', async () => {
    TestBed.configureTestingModule({ imports: [AnalysisResultsTableModule] });
    const fixture = TestBed.createComponent(AnalysisResultsTableComponent);
    fixture.componentRef.setInput('view', {
      headers: [{ id: 'actual', label: 'Actual Energy', section: 'use' },
        { id: 'savings', label: 'Total Savings % Improvement', section: 'improvement' }],
      rows: [{ key: '2025', label: '2025', markers: [], cells: [{ value: 1234.5 }, { value: 20 }] }]
    });
    fixture.componentRef.setInput('period', 'annual');
    fixture.componentRef.setInput('caption', 'Annual energy results');
    fixture.componentRef.setInput('unit', 'MMBtu');
    fixture.componentRef.setInput('sort', { id: 'period', direction: 'ascending' });
    const root = fixture.nativeElement as HTMLElement;
    try {
      for (const [width, theme] of [[1400, ''], [390, 'v1-theme-dark'], [390, 'v1-theme-dark v1-contrast-strong']] as const) {
        await page.viewport(width, 950); root.className = `v1-root ${theme}`; fixture.detectChanges(); await fixture.whenStable();
        const region = root.querySelector<HTMLElement>('[role=region]')!;
        const cell = root.querySelector<HTMLElement>('tbody td')!;
        const heading = root.querySelector<HTMLElement>('thead tr:last-child th')!;
        expect(getComputedStyle(cell).textAlign).toBe('right');
        expect(getComputedStyle(cell).whiteSpace).toBe('nowrap');
        expect(getComputedStyle(cell).paddingLeft).not.toBe('0px');
        expect(getComputedStyle(heading).textTransform).toBe('uppercase');
        const metricHeadings = Array.from(root.querySelectorAll<HTMLElement>('thead tr:last-child th')).slice(1);
        for (const metric of metricHeadings) {
          expect(getComputedStyle(metric).verticalAlign).toBe('bottom');
          const button = metric.querySelector('button')!;
          expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(metric.getBoundingClientRect().right);
        }
        expect(textContrast(cell, region)).toBeGreaterThanOrEqual(4.5);
        expect(region.scrollHeight).toBeLessThanOrEqual(region.clientHeight + 1);
        const directory = server.config.env['VERIFI_EXPORT_ARTIFACT_DIR'] as string | undefined;
        if (directory) await page.screenshot({ path: directory + '/savings-header-' + width + '-' + theme.replaceAll(' ', '-') + '.png' });
        if (width === 390) {
          expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
          region.focus(); await userEvent.keyboard('{ArrowRight}');
          await vi.waitFor(() => expect(region.scrollLeft).toBeGreaterThan(0));
        }
      }
    } finally { fixture.destroy(); }
  });
});
