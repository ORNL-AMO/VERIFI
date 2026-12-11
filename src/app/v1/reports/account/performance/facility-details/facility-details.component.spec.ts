import { TestBed } from '@angular/core/testing';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilityDetailsComponent } from './facility-details.component';
import { facilityDetailsFixture } from './facility-details.testing';

describe('Facility performance details tables', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function start() {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityDetailsComponent), data = facilityDetailsFixture();
    for (const [key, value] of Object.entries(data)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges(); return { fixture, data, root: fixture.nativeElement as HTMLElement };
  }

  it('lists four metric tables under one heading without facility or year filters', async () => {
    const { root, data } = await start(), tables = [...root.querySelectorAll('app-performance-table')];
    expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Facility Performance Details']);
    expect(tables.map(table => table.querySelector('[role=region]')!.getAttribute('aria-label')))
      .toEqual(['Facility Actual', 'Facility Adjusted', 'Facility Savings', 'Facility Contribution']);
    expect(root.querySelector('select, input, app-performance-facility-select')).toBeNull();
    expect(root.querySelector<HTMLElement>('.performance-usage-tables')!.hidden).toBe(true);
    expect(root.querySelector('.performance-usage-toggle')!.getAttribute('aria-expanded')).toBe('false');
    expect(tables.map(table => table.querySelectorAll('tbody tr').length)).toEqual([3, 3, 3, 3]);
    expect(tables.map(table => table.querySelectorAll('thead tr:last-child th').length)).toEqual([4, 4, 5, 5]);
    for (const table of tables) {
      expect([...table.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(data.rows.map(row => row.name));
      expect([...table.querySelectorAll('thead th')].map(cell => cell.textContent?.trim())).not.toContain('State');
      expect(table.querySelector('tfoot th')!.textContent).toBe('Totals');
    }
    expect(tables[0].querySelector('tbody td')!.textContent).toBe(data.rows[0].cells[0].label);
    expect([...tables[2].querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(['2.5 %', '2.5 %', '2.5 %', '']);
    expect([...tables[3].querySelectorAll('tfoot td')].every(cell => cell.textContent === '')).toBe(true);
  });

  it('sorts Facility and numeric columns independently without changing data or totals', async () => {
    const { fixture, root, data } = await start(), before = structuredClone(data);
    const tables = [...root.querySelectorAll('app-performance-table')], savings = tables[2];
    root.querySelector<HTMLButtonElement>('.performance-usage-toggle')!.click(); fixture.detectChanges();
    const totals = savings.querySelector('tfoot')!.textContent;
    savings.querySelector<HTMLButtonElement>('thead tr:last-child th:last-child button')!.click(); fixture.detectChanges();
    savings.querySelector<HTMLButtonElement>('thead tr:last-child th:last-child button')!.click(); fixture.detectChanges();
    expect(savings.querySelector('tbody th')!.textContent).toBe('Plant 03');
    expect(tables[0].querySelector('tbody th')!.textContent).toBe('Plant 01');
    tables[0].querySelector<HTMLButtonElement>('thead tr:last-child th:nth-child(2) button')!.click(); fixture.detectChanges();
    expect(tables[0].querySelector('thead tr:last-child th:nth-child(2)')!.getAttribute('aria-sort')).toBe('ascending');
    expect(savings.querySelector('tfoot')!.textContent).toBe(totals);
    expect(data).toEqual(before);
  });

  it('honors enabled columns, keeps annual changes with their metrics and handles empty facilities', async () => {
    const { fixture, root, data } = await start();
    fixture.componentRef.setInput('columns', data.columns.slice(-2));
    fixture.componentRef.setInput('rows', data.rows.map(row => ({ ...row, cells: row.cells.slice(-2) })));
    fixture.componentRef.setInput('totals', ['', '']); fixture.detectChanges();
    expect([...root.querySelectorAll('caption')].map(caption => caption.textContent)).toEqual(['Facility Savings', 'Facility Contribution']);
    expect(root.textContent).toContain('pp');
    fixture.componentRef.setInput('rows', []); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.textContent).toContain('No included data');
    fixture.componentRef.setInput('columns', []); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.textContent).toContain('Choose table columns in Setup');
  });
});
