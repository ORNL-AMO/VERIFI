import { TestBed } from '@angular/core/testing';
import { EmissionsReportModule } from '../emissions-report.module';
import { emissionsCell } from '../emissions-report.view';
import { EmissionsReportTableComponent } from './emissions-report-table.component';

describe('Emissions facility table', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('sorts raw numeric values and exposes accessible sort direction', async () => {
    await TestBed.configureTestingModule({ imports: [EmissionsReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(EmissionsReportTableComponent);
    fixture.componentRef.setInput('table', { title: 'Facilities', columns: ['Name', 'Emissions'], sortable: true,
      rows: [[emissionsCell('A'), emissionsCell(100)], [emissionsCell('B'), emissionsCell(9)]] }); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = root.querySelectorAll<HTMLButtonElement>('thead button')[1];
    button.click(); fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent).toContain('B'); expect(button.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    button.click(); fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent).toContain('A'); expect(button.parentElement?.getAttribute('aria-sort')).toBe('descending');
    expect(root.querySelector('[role="region"]')?.getAttribute('tabindex')).toBe('0');
  });

  it.each([
    { spans: [2, 2, 2], starts: [1, 3, 5] },
    { spans: [1, 1], starts: [1, 2] },
    { spans: [], starts: [] }
  ])('separates enabled metric groups through header, body and totals with spans $spans', async ({ spans, starts }) => {
    await TestBed.configureTestingModule({ imports: [EmissionsReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(EmissionsReportTableComponent);
    const columns = ['Facility', ...Array.from({ length: spans.reduce((sum, span) => sum + span, 0) }, () => '2024')];
    const row = columns.map((label, index) => emissionsCell(index ? index : label));
    fixture.componentRef.setInput('table', { title: 'Grouped metrics', columns, columnHeadings: columns,
      columnGroups: spans.map((span, index) => ({ label: `Metric ${index}`, span })), rows: [row], totals: row });
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    for (const selector of ['tbody tr', 'tfoot tr']) {
      const cells = [...root.querySelector(selector)!.children];
      expect(cells.flatMap((cell, index) => cell.classList.contains('metric-group-start') ? [index] : [])).toEqual(starts);
    }
    expect(root.querySelectorAll('thead tr:last-child .metric-group-start')).toHaveLength(starts.length);
    expect(root.querySelectorAll('th[scope="colgroup"].metric-group-start')).toHaveLength(spans.length);
  });
});
