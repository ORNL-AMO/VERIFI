import { TestBed } from '@angular/core/testing';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceColumns, PerformanceTableRow } from '../performance-report.view';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { UtilityHistoryComponent } from './utility-history.component';

describe('Separate utility metric tables', () => {
  afterEach(() => TestBed.resetTestingModule());
  const settings = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
    includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true };
  const columns = performanceColumns([2022, 2023], settings, 'MMBtu', false);
  const rows: PerformanceTableRow[] = ['Natural Gas', 'Electricity'].map(name => ({ id: name, name,
    cells: columns.map((column, index) => ({ label: name + ':' + column.id, value: index,
      ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 30 } : { tone: 'positive' as const, strength: .5 }) })) }));
  const totals = columns.map(column => 'total:' + column.id);

  it('shows four sortable tables with all utilities, projected cells and corporate totals without saving', async () => {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('totals', totals); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement, tables = [...root.querySelectorAll('app-performance-table')];
    expect(root.querySelector('[aria-expanded], [hidden]')).toBeNull();
    expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Utility Performance Details']);
    expect(tables.map(table => table.querySelector('[role=region]')!.getAttribute('aria-label'))).toEqual(['Actual', 'Adjusted baseline use', 'Savings', 'Contribution']);
    const metrics = [['actual'], ['adjusted'], ['savings', 'changeInSavings'], ['contribution', 'changeInContribution']];
    for (const [index, table] of tables.entries()) {
      const selected = [2023, 2022].map(year => columns.findIndex(column => column.year === year && column.metric === metrics[index][0]));
      if (metrics[index][1]) selected.push(columns.findIndex(column => column.metric === metrics[index][1]));
      expect([...table.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Electricity', 'Natural Gas']);
      expect([...table.querySelectorAll('tbody tr:first-child td')].map(cell => cell.textContent)).toEqual(selected.map(column => rows[1].cells[column].label));
      expect([...table.querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(selected.map(column => totals[column]));
      expect(table.querySelector('[role=region]')!.getAttribute('tabindex')).toBe('0');
    }
    const savings = tables[2];
    savings.querySelector<HTMLButtonElement>('th button')!.click(); fixture.detectChanges();
    expect([...savings.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Natural Gas', 'Electricity']);
    expect([...tables[0].querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Electricity', 'Natural Gas']);
    expect(root.querySelectorAll('td.usage')).toHaveLength(8);
    expect(root.querySelectorAll('td.positive')).toHaveLength(12);
    fixture.componentRef.setInput('rows', rows.slice(1)); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(publish).not.toHaveBeenCalled();
    expect(rows[0].name).toBe('Natural Gas');
  });

  it('retains each annual change with its metric when yearly metrics are excluded', async () => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    const indices = columns.flatMap((column, index) => column.group === 'Annual change' ? [index] : []);
    fixture.componentRef.setInput('columns', indices.map(index => columns[index]));
    fixture.componentRef.setInput('rows', rows.map(row => ({ ...row, cells: indices.map(index => row.cells[index]) })));
    fixture.componentRef.setInput('totals', indices.map(index => totals[index])); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('caption')].map(caption => caption.textContent)).toEqual(['Savings', 'Contribution']);
    expect([...root.querySelectorAll('thead tr:last-child th:last-child')].map(heading => heading.textContent?.trim()))
      .toEqual(['Change in Savings', 'Change in Contribution']);
    expect(root.textContent).not.toContain('Choose table columns');
  });

  it('handles empty utilities and excludes tables without selected columns', async () => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', []);
    fixture.componentRef.setInput('totals', []); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(fixture.nativeElement.textContent).toContain('No included data');
    fixture.componentRef.setInput('columns', []); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Choose table columns in Setup');
  });
});
