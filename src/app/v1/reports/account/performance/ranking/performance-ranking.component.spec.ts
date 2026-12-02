import { TestBed } from '@angular/core/testing';
import { PerformanceRankingComponent } from './performance-ranking.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';

describe('Performance ranking', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('sorts top and low names independently without changing rank identity', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceRankingComponent);
    const rows = [{ rank: 1, high: 'Zulu', highValue: '2 %', low: 'Alpha', lowValue: '1 %' }, { rank: 2, high: 'Alpha', highValue: '1 %', low: 'Zulu', lowValue: '2 %' }];
    fixture.componentRef.setInput('ranking', { title: 'Savings', metric: 'savings', rows });
    fixture.componentRef.setInput('label', 'Facility Savings rankings'); fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Sort high"]').click(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('tbody th').textContent).toBe('2');
    expect(rows.map(row => row.rank)).toEqual([1, 2]);
  });
});
