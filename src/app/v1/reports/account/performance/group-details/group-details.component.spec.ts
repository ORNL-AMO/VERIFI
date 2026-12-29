import { TestBed } from '@angular/core/testing';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { PerformanceReportModule } from '../performance-report.module';
import { performanceColumns, PerformanceTableRow } from '../performance-report.view';
import { GroupDetailsComponent } from './group-details.component';

describe('Group performance details tables', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function start(groupByYear = false) {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const settings = { ...analysisReportFixture().accountReports[0].performanceReportSetup,
      includeActual: true, includeAdjusted: true, includeSavings: true, includeContribution: true, groupPerformanceByYear: groupByYear };
    const columns = performanceColumns([2022, 2023], settings, 'MMBtu', true);
    const rows: PerformanceTableRow[] = ['Plant B', 'Plant A'].map((name, rowIndex) => ({ id: name, name, utility: rowIndex ? 'Heating' : 'Cooling',
      cells: columns.map((column, index) => ({ label: ['actual', 'adjusted'].includes(column.metric) ? name + ':' + column.id : (rowIndex ? '2.29 %' : '-1.5 %'), value: rowIndex + index,
        ...(column.metric === 'actual' || column.metric === 'adjusted' ? { fill: 30 } : { tone: 'negative' as const, strength: .4 }) })) }));
    const totals = columns.map(column => ['actual', 'adjusted'].includes(column.metric) ? 'total:' + column.id : '2.29 %');
    const fixture = TestBed.createComponent(GroupDetailsComponent);
    fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('totals', totals); fixture.detectChanges();
    return { fixture, columns, rows, totals, root: fixture.nativeElement as HTMLElement };
  }

  it.each([false, true])('separates utility from facility names and labels contribution and annual changes in pp for groupByYear=%s', async grouped => {
    const { root, columns, rows, totals } = await start(grouped), tables = [...root.querySelectorAll('app-performance-table')];
    expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Group Performance Details']);
    expect(tables.map(table => table.querySelector('[role=region]')!.getAttribute('aria-label')))
      .toEqual(['Group Actual', 'Group Adjusted baseline use', 'Group Savings', 'Group Contribution']);
    expect(root.querySelector('select, input, app-pagination')).toBeNull();
    expect(root.querySelector('[aria-expanded], [hidden]')).toBeNull();
    const metrics = [['actual'], ['adjusted'], ['savings', 'changeInSavings'], ['contribution', 'changeInContribution']];
    for (const [index, table] of tables.entries()) {
      const indices = [2023, 2022].map(year => columns.findIndex(column => column.year === year && column.metric === metrics[index][0]));
      if (metrics[index][1]) indices.push(columns.findIndex(column => column.metric === metrics[index][1]));
      const display = (label: string, column: number) => ['contribution', 'changeInSavings', 'changeInContribution'].includes(columns[column].metric) ? label.replace(/\s*%$/, ' pp') : label;
      expect([...table.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Plant A', 'Plant B']);
      expect([...table.querySelectorAll('tbody tr:first-child td')].map(cell => cell.textContent)).toEqual(['Heating', ...indices.map(column => display(rows[1].cells[column].label, column))]);
      expect([...table.querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(['', ...indices.map(column => display(totals[column], column))]);
      expect(table.querySelector('thead tr:last-child th:nth-child(2)')!.textContent).toBe('Utility');
      expect((table.querySelector('tfoot th') as HTMLTableCellElement).colSpan).toBe(1);
      expect(table.querySelector('thead')!.textContent).toContain('FY 2022');
      expect(table.querySelector('thead')!.textContent).toContain('FY 2023');
    }
    expect(root.querySelectorAll('td.usage')).toHaveLength(8);
    expect(root.querySelectorAll('td.negative')).toHaveLength(12);
    expect([...tables[3].querySelectorAll('tfoot td')].slice(1).every(cell => cell.textContent === '2.29 pp')).toBe(true);
    expect(tables[2].querySelector('thead tr:last-child th:last-child')!.textContent).toContain('Change in Savings (pp)');
  });

  it('sorts each table independently without changing the input rows or totals', async () => {
    const { fixture, root, rows, totals } = await start(), before = structuredClone({ rows, totals });
    const tables = [...root.querySelectorAll('app-performance-table')];
    const savings = tables[2], footer = savings.querySelector('tfoot')!.textContent;
    savings.querySelector<HTMLButtonElement>('thead tr:last-child th:first-child button')!.click(); fixture.detectChanges();
    expect(savings.querySelector('tbody th')!.textContent).toBe('Plant B');
    expect(tables[0].querySelector('tbody th')!.textContent).toBe('Plant A');
    const utility = savings.querySelector<HTMLButtonElement>('thead tr:last-child th:nth-child(2) button')!;
    utility.click(); fixture.detectChanges();
    expect(savings.querySelector('tbody tr td')!.textContent).toBe('Cooling');
    utility.click(); fixture.detectChanges();
    expect(savings.querySelector('tbody tr td')!.textContent).toBe('Heating');
    expect(savings.querySelector('thead tr:last-child th:nth-child(2)')!.getAttribute('aria-sort')).toBe('descending');
    expect(savings.querySelector('tfoot')!.textContent).toBe(footer);
    expect({ rows, totals }).toEqual(before);
  });

  it('keeps annual changes with their metrics and handles excluded columns and empty groups', async () => {
    const { fixture, root, columns, rows, totals } = await start();
    const indices = columns.flatMap((column, index) => column.group === 'Annual change' ? [index] : []);
    fixture.componentRef.setInput('columns', indices.map(index => columns[index]));
    fixture.componentRef.setInput('rows', rows.map(row => ({ ...row, cells: indices.map(index => row.cells[index]) })));
    fixture.componentRef.setInput('totals', indices.map(index => totals[index])); fixture.detectChanges();
    expect([...root.querySelectorAll('caption')].map(caption => caption.textContent)).toEqual(['Group Savings', 'Group Contribution']);
    fixture.componentRef.setInput('rows', []); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelector('tbody td')!.getAttribute('colspan')).toBe('3');
    expect(root.textContent).toContain('No included data');
    fixture.componentRef.setInput('columns', []); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.textContent).toContain('Choose table columns in Setup');
  });
});
