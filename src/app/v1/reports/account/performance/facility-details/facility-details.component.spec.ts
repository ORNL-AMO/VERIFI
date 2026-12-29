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

  it('shows only Actual and Adjusted under one heading, with newest-first values and totals', async () => {
    const { root, data } = await start(), tables = [...root.querySelectorAll('app-performance-table')];
    expect([...root.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Facility Performance Details']);
    expect(tables.map(table => table.querySelector('[role=region]')!.getAttribute('aria-label')))
      .toEqual(['Facility Actual', 'Facility Adjusted baseline use']);
    expect(root.querySelector('select, input, app-performance-facility-select, [aria-expanded], [hidden]')).toBeNull();
    for (const table of tables) {
      expect([...table.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(data.rows.map(row => row.name));
      expect(table.querySelectorAll('thead tr:last-child th')).toHaveLength(4);
      expect(table.querySelector('tfoot th')!.textContent).toBe('Totals');
      expect([...table.querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(['10000', '10000', '10000']);
    }
    expect(tables[0].querySelector('tbody td')!.textContent).toBe(data.rows[0].cells[8].label);
    expect(root.textContent).not.toContain('Change in Savings');
  });

  it('sorts the two usage tables independently without changing inputs or totals', async () => {
    const { fixture, root, data } = await start(), before = structuredClone(data);
    const tables = [...root.querySelectorAll('app-performance-table')], adjusted = tables[1];
    const totals = adjusted.querySelector('tfoot')!.textContent;
    adjusted.querySelector<HTMLButtonElement>('thead tr:last-child th:last-child button')!.click(); fixture.detectChanges();
    adjusted.querySelector<HTMLButtonElement>('thead tr:last-child th:last-child button')!.click(); fixture.detectChanges();
    expect(adjusted.querySelector('tbody th')!.textContent).toBe('Plant 03');
    expect(tables[0].querySelector('tbody th')!.textContent).toBe('Plant 01');
    expect(adjusted.querySelector('tfoot')!.textContent).toBe(totals);
    expect(data).toEqual(before);
  });

  it('omits savings-only inputs and handles empty usage rows', async () => {
    const { fixture, root, data } = await start();
    fixture.componentRef.setInput('columns', data.columns.slice(-2));
    fixture.componentRef.setInput('rows', data.rows.map(row => ({ ...row, cells: row.cells.slice(-2) })));
    fixture.componentRef.setInput('totals', ['', '']); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.textContent).toContain('No facility usage data');
    for (const [key, value] of Object.entries(data)) fixture.componentRef.setInput(key, value);
    fixture.componentRef.setInput('rows', []); fixture.detectChanges();
    expect(root.querySelectorAll('table')).toHaveLength(2);
    expect(root.textContent).toContain('No included data');
  });
});
