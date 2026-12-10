import { TestBed } from '@angular/core/testing';
import { PerformanceReportModule } from '../performance-report.module';
import { FacilityDetailsComponent } from './facility-details.component';
import { facilityDetailsFixture } from './facility-details.testing';

describe('Facility comparison and history', () => {
  afterEach(() => TestBed.resetTestingModule());
  async function start() {
    await TestBed.configureTestingModule({ imports: [PerformanceReportModule] }).compileComponents();
    const fixture = TestBed.createComponent(FacilityDetailsComponent), data = facilityDetailsFixture();
    for (const [key, value] of Object.entries({ ...data, reportYear: 2023, fiscal: true })) fixture.componentRef.setInput(key, value);
    fixture.detectChanges(); return fixture;
  }
  it('shows every year with all facilities and keeps corporate totals unchanged while searching', async () => {
    const fixture = await start(), component = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('select')).toBeNull();
    expect(root.querySelector('[aria-expanded]')!.getAttribute('aria-expanded')).toBe('false');
    const groups = [...root.querySelectorAll('tbody.year-group')];
    expect(groups).toHaveLength(3);
    expect(groups.map(group => group.querySelector('.year-label')!.textContent)).toEqual(['FY 2021', 'FY 2022', 'FY 2023']);
    for (const group of groups) {
      expect(group.querySelectorAll('.facility-row')).toHaveLength(3);
      expect(group.querySelector('.year-label')!.getAttribute('rowspan')).toBe('4');
      expect(group.querySelector('.totals-row')!.textContent).toContain('Corporate totals ? all facilities');
    }
    const totals = groups.map(group => group.querySelector('.totals-row')!.textContent);
    component.searchControl.setValue('plant-1'); fixture.detectChanges();
    expect(root.querySelectorAll('.facility-row')).toHaveLength(3);
    expect(root.querySelectorAll('.annual-change tbody tr')).toHaveLength(1);
    expect(groups.map(group => group.querySelector('.totals-row')!.textContent)).toEqual(totals);
    expect(groups[0].querySelector('.year-label')!.getAttribute('rowspan')).toBe('2');
    component.searchControl.setValue(''); fixture.detectChanges();
    expect(root.querySelectorAll('.facility-row')).toHaveLength(9);
  });

  it('shares sort order across both tables and supports no results and only annual columns', async () => {
    const fixture = await start(), component = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    const sort = root.querySelector<HTMLButtonElement>('.annual-change thead th:last-child button')!;
    sort.click(); fixture.detectChanges(); sort.click(); fixture.detectChanges();
    const names = (selector: string) => [...root.querySelectorAll(selector)].map(row => row.textContent);
    expect(names('.year-group:first-of-type .facility-row > th[scope=row]')).toEqual(names('.annual-change tbody th'));
    expect(names('.facility-row > th[scope=row]')[0]).toBe('Plant 03');
    component.searchControl.setValue('no matches'); fixture.detectChanges();
    expect(root.querySelectorAll('[role=status]')).toHaveLength(4);
    const data = facilityDetailsFixture();
    fixture.componentRef.setInput('columns', data.columns.slice(-2));
    fixture.componentRef.setInput('rows', data.rows.map(row => ({ ...row, cells: row.cells.slice(-2) })));
    fixture.componentRef.setInput('totals', ['', '']); component.searchControl.setValue(''); fixture.detectChanges();
    expect(root.querySelectorAll('table')).toHaveLength(1); expect(root.querySelector('select')).toBeNull();
    expect(root.querySelector('tfoot')).toBeNull();
    expect(root.textContent).toContain('Annual change — Report year FY 2023');
  });
});
