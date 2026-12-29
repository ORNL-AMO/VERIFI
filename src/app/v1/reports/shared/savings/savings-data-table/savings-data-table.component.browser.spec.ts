import { TestBed } from '@angular/core/testing';
import { page, server, userEvent } from 'vitest/browser';
import { SavingsReportSharedModule } from '../savings-report-shared.module';
import { SavingsDataTable } from '../savings-document';
import { SavingsDataTableComponent } from './savings-data-table.component';

describe('Combined performance table in Chromium', () => {
  it('renders a separate units row and places year dividers between the displayed year groups after sorting', async () => {
    TestBed.configureTestingModule({ imports: [SavingsReportSharedModule] });
    const fixture = TestBed.createComponent(SavingsDataTableComponent);
    fixture.componentRef.setInput('table', { kind: 'data-table', id: 'monthly', title: 'Monthly Details',
      headers: ['Month', 'Actual Use', 'Actual Cost'], units: ['', 'MMBtu', '$'], rowGroupKeys: [2022, 2023, 2023],
      rows: [['December, 2022', '30', '30'], ['January, 2023', '10', '10'], ['February, 2023', '20', '20']],
      sortValues: [[1, 30, 30], [2, 10, 10], [3, 20, 20]] } satisfies SavingsDataTable);
    const root = fixture.nativeElement as HTMLElement;
    root.classList.add('v1-root'); fixture.detectChanges(); await fixture.whenStable();
    expect([...root.querySelectorAll('.unit-headers th')].map(cell => cell.textContent?.trim())).toEqual(['', 'MMBtu', '$']);
    expect(root.querySelector('.year-divider th')?.textContent).toBe('January, 2023');
    expect(getComputedStyle(root.querySelector('.year-divider th')!).borderTopWidth).toBe('3px');
    await userEvent.click(root.querySelectorAll<HTMLButtonElement>('thead button')[2]);
    expect(root.querySelector('tbody th')?.textContent).toBe('January, 2023');
    expect(root.querySelector('.year-divider th')?.textContent).toBe('December, 2022');
    expect(root.querySelectorAll('.year-divider')).toHaveLength(1);
    fixture.destroy();
  });
  it('keeps grouped headers, shading, numeric sorting and totals in one scrollable table across themes', async () => {
    TestBed.configureTestingModule({ imports: [SavingsReportSharedModule] });
    const fixture = TestBed.createComponent(SavingsDataTableComponent);
    const table: SavingsDataTable = { kind: 'data-table', id: 'performance', title: 'Facility performance',
      headerGroups: [{ label: '', span: 2 }, { label: 'Actual (MMBtu)', span: 2 }, { label: 'Savings (%)', span: 2 }, { label: 'Change (%)', span: 2 }],
      headers: ['Facility', 'State', '2023', '2024', '2023', '2024', 'Savings', 'Contribution'],
      rows: [['Plant A', 'TN', '10', '20', '5%', '10%', '5%', '2%'], ['Plant B', 'OH', '2', '4', '-5%', '0%', '5%', '-2%'],
        ['Totals', '', '12', '24', '0%', '5%', '5%', '0%']],
      sortValues: [['Plant A', 'TN', 10, 20, 5, 10, 5, 2], ['Plant B', 'OH', 2, 4, -5, 0, 5, -2]], totalsRow: true,
      cellStyles: [[{}, {}, { fill: 83.33 }, { fill: 83.33 }, { background: 'rgba(39, 174, 96, 0.25)' }],
        [{}, {}, { fill: 16.67 }, { fill: 16.67 }, { background: 'rgba(236, 112, 99, 0.5)' }]] };
    fixture.componentRef.setInput('table', table);
    const root = fixture.nativeElement as HTMLElement;
    try {
      for (const [width, theme] of [[1280, ''], [800, 'v1-theme-dark'], [320, 'v1-theme-dark v1-contrast-strong']] as const) {
        await page.viewport(width, 900); root.className = 'v1-root ' + theme;
        fixture.detectChanges(); await fixture.whenStable();
        expect(root.querySelectorAll('table')).toHaveLength(1);
        expect(Array.from(root.querySelectorAll('.metric-groups th')).map(cell => [cell.textContent?.trim(), cell.getAttribute('colspan')]))
          .toEqual([['', '2'], ['Actual (MMBtu)', '2'], ['Savings (%)', '2'], ['Change (%)', '2']]);
        const fill = root.querySelector<HTMLElement>('tbody .fill-cell')!, shaded = root.querySelector<HTMLElement>('tbody .shaded-cell')!;
        expect(getComputedStyle(fill).backgroundImage).toContain('241, 196, 15');
        expect(fill.style.backgroundSize).toBe('83.33% 100%');
        expect(getComputedStyle(shaded).backgroundImage).toContain('39, 174, 96');
        expect(getComputedStyle(shaded).backgroundColor).toBe('rgb(255, 255, 255)');
        expect(root.querySelectorAll('tfoot tr')).toHaveLength(1);
        expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
        const directory = server.config.env['VERIFI_EXPORT_ARTIFACT_DIR'] as string | undefined;
        if (directory) await page.screenshot({ path: directory + '/performance-table-' + width + '.png' });
        if (width === 320) {
          const region = root.querySelector<HTMLElement>('[role=region]')!;
          expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
          region.focus(); await userEvent.keyboard('{ArrowRight}');
          await vi.waitFor(() => expect(region.scrollLeft).toBeGreaterThan(0));
        }
      }
      const numeric = root.querySelectorAll<HTMLButtonElement>('thead tr:last-child button')[2];
      await userEvent.click(numeric);
      expect(root.querySelector('tbody th')?.textContent).toContain('Plant B');
      expect(numeric.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
      expect(root.querySelector('tbody .fill-cell')?.getAttribute('style')).toContain('16.67%');
      numeric.focus(); await userEvent.keyboard('{Enter}');
      expect(root.querySelector('tbody th')?.textContent).toContain('Plant A');
      expect(root.querySelector('tfoot th')?.textContent).toBe('Totals');
      expect(table.rows[0][0]).toBe('Plant A');
    } finally { fixture.destroy(); await page.viewport(1280, 720); }
  });
});
