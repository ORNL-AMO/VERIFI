import { TestBed } from '@angular/core/testing';
import { PerformanceTableComponent } from './performance-table.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';

describe('Performance table', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('sorts values from rendered controls without mutating rows and exposes accessible sorting', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceTableComponent);
    const rows = [{ id: 'a', name: 'Plant A', cells: [{ value: 2, label: '2 %' }] }, { id: 'b', name: 'Plant B', cells: [{ value: 1, label: '1 %' }] }];
    fixture.componentRef.setInput('label', 'Facility details'); fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('columns', [{ id: 'savings', group: '2023', label: 'Savings', metric: 'savings', year: 2023 }]);
    fixture.componentRef.setInput('totals', ['1.5 %']); fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Sort by 2023 Savings"]').click(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('tbody th').textContent).toBe('Plant B');
    expect(rows.map(item => item.id)).toEqual(['a', 'b']);
    expect(fixture.nativeElement.querySelectorAll('[aria-sort=ascending]')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('[role=region]').tabIndex).toBe(0);
  });
});
