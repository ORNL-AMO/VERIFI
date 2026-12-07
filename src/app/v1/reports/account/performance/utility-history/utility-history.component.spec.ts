import { TestBed } from '@angular/core/testing';
import { PerformanceColumn, PerformanceTableRow } from '../performance-report.view';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { UtilityHistoryComponent } from './utility-history.component';

describe('Utility history and report-year annual change', () => {
  afterEach(() => TestBed.resetTestingModule());
  const columns: PerformanceColumn[] = [
    { id: 'a', year: 2022, metric: 'savings', label: '2022', group: 'Savings' },
    { id: 'b', year: 2023, metric: 'savings', label: '2023', group: 'Savings' },
    { id: 'c', year: 2023, metric: 'changeInSavings', label: 'Change in Savings', group: 'Annual change' },
    { id: 'd', year: 2023, metric: 'changeInContribution', label: 'Change in Contribution', group: 'Annual change' }
  ];
  const rows: PerformanceTableRow[] = [
    { id: 'gas', name: 'Natural Gas', cells: [{ label: '1 %' }, { label: '2 %' }, { label: '1 %' }, { label: '0.4 %' }] },
    { id: 'electricity', name: 'Electricity', cells: [{ label: '3 %' }, { label: '4 %' }, { label: '1 %' }, { label: '0.6 %' }] }
  ];
  const totals = ['2.5 %', '3.5 %', '1 %', '1 %'];

  it('shows every utility and corporate totals in separate history and annual-change tables without saving', async () => {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('totals', totals); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('select')).toBeNull();
    expect(root.querySelectorAll('table')).toHaveLength(2);
    expect(root.querySelector('caption')!.textContent).toBe('All utilities performance by year, with corporate totals');
    const groups = [...root.querySelectorAll('tbody.year-group')];
    expect(groups).toHaveLength(2);
    expect([...groups[0].querySelectorAll('th[scope=row]')].map(cell => cell.textContent)).toEqual(['Electricity', 'Natural Gas', 'Totals']);
    expect([...groups[1].querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['4 %', '2 %', '3.5 %']);
    expect(root.querySelector('th[scope=rowgroup]')!.getAttribute('rowspan')).toBe('3');
    expect([...root.querySelector('.utility-history-scroll')!.querySelectorAll('thead th')].map(cell => cell.textContent?.trim()))
      .toEqual(['Year', 'Utility', 'Savings']);
    const annual = root.querySelector('.annual-change-section')!;
    expect(annual.querySelector('h4')!.textContent).toBe('Annual change — Report year 2023');
    expect([...annual.querySelectorAll('thead th')].map(cell => cell.textContent)).toEqual(['Utility', 'Change in Savings', 'Change in Contribution']);
    expect([...annual.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Electricity', 'Natural Gas']);
    expect([...annual.querySelectorAll('tbody td')].map(cell => cell.textContent)).toEqual(['1 %', '0.6 %', '1 %', '0.4 %']);
    expect([...annual.querySelectorAll('tfoot td')].map(cell => cell.textContent)).toEqual(['1 %', '1 %']);
    expect([...root.querySelectorAll('tbody.year-group .totals-row td')].map(cell => cell.textContent)).toEqual(['2.5 %', '3.5 %']);
    fixture.componentRef.setInput('rows', rows.slice(1)); fixture.detectChanges();
    expect(root.querySelectorAll('tbody.year-group tr')).toHaveLength(4);
    expect(annual.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('caption')!.textContent).toBe('All utilities performance by year, with corporate totals');
    expect(root.querySelector('[role=region]')!.getAttribute('tabindex')).toBe('0');
    expect(publish).not.toHaveBeenCalled();
    expect(rows[0].id).toBe('gas');
  });

  it('keeps report-year annual change when all yearly metrics are excluded', async () => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    fixture.componentRef.setInput('columns', columns.slice(2));
    fixture.componentRef.setInput('rows', rows.map(row => ({ ...row, cells: row.cells.slice(2) })));
    fixture.componentRef.setInput('totals', totals.slice(2)); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('table')).toHaveLength(1);
    expect(root.querySelector('.utility-history-scroll')).toBeNull();
    expect(root.querySelector('.annual-change-section')).not.toBeNull();
    expect(root.textContent).not.toContain('Choose table columns');
  });

  it('handles empty utility data and excluded metric columns', async () => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(UtilityHistoryComponent);
    fixture.componentRef.setInput('columns', columns); fixture.componentRef.setInput('rows', []);
    fixture.componentRef.setInput('totals', []); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No included utility data');
    fixture.componentRef.setInput('columns', []); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Choose table columns in Setup');
  });
});
