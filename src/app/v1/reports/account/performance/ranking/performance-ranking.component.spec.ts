import { TestBed } from '@angular/core/testing';
import { PerformanceRankingComponent } from './performance-ranking.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';

describe('Performance ranking', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('sorts the two lists independently while preserving ranking values and source rank identities', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceRankingComponent);
    const rows = [{ rank: 1, high: 'Zulu', highValue: '2 %', highNumber: 2, low: 'Alpha', lowValue: '1 %', lowNumber: 1 },
      { rank: 2, high: 'Alpha', highValue: '1 %', highNumber: 1, low: 'Zulu', lowValue: '2 %', lowNumber: 2 }];
    const before = structuredClone(rows);
    fixture.componentRef.setInput('ranking', { title: 'Savings', metric: 'savings', rows });
    fixture.componentRef.setInput('label', 'Facility Savings rankings'); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const top = root.querySelector('section[aria-label="Top performers"]')!, low = root.querySelector('section[aria-label="Low performers"]')!;
    root.querySelector<HTMLButtonElement>('button[aria-label="Sort top performers by name"]')!.click(); fixture.detectChanges();
    expect([...top.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['2', '1']);
    expect([...low.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['1', '2']);
    expect([...top.querySelectorAll('.performer-value')].map(cell => cell.textContent)).toEqual(['1 %', '2 %']);
    const lowValue = root.querySelector<HTMLButtonElement>('button[aria-label="Sort low performers by savings"]')!;
    lowValue.click(); fixture.detectChanges(); lowValue.click(); fixture.detectChanges();
    expect([...low.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['2', '1']);
    expect(lowValue.closest('th')!.getAttribute('aria-sort')).toBe('descending');
    expect([...top.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['2', '1']);
    expect([...root.querySelectorAll('[role=region]')].every(region => region.getAttribute('tabindex') === '0')).toBe(true);
    expect(rows).toEqual(before);
  });

  it('shows the metric name in both panels and updates it when the ranking metric changes', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceRankingComponent);
    fixture.componentRef.setInput('label', 'Facility rankings');
    for (const [metric, label] of [
      ['savings', 'Savings'], ['contribution', 'Contribution'], ['changeInSavings', 'Change in Savings'],
      ['changeInContribution', 'Change in Contribution'], ['changeInAdjustedBaseline', 'Change in Performance (Annual Savings)'],
      ['actual', 'Actual'], ['adjusted', 'Adjusted baseline use']
    ] as const) {
      fixture.componentRef.setInput('ranking', { title: label, metric, rows: [{ rank: 1, highValue: '2 %', lowValue: '1 %' }] });
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      expect([...root.querySelectorAll('thead th:last-child')].map(cell => cell.textContent?.trim())).toEqual([label, label]);
      expect(root.querySelector(`button[aria-label="Sort top performers by ${label.toLowerCase()}"]`)).not.toBeNull();
      expect(root.querySelector(`button[aria-label="Sort low performers by ${label.toLowerCase()}"]`)).not.toBeNull();
    }
  });

  it('retains unavailable ranking slots and handles no highlighted performers', async () => {
    await setupPerformancePresentation(); const fixture = TestBed.createComponent(PerformanceRankingComponent);
    fixture.componentRef.setInput('ranking', { title: 'Savings', metric: 'savings', rows: [
      { rank: 1, high: 'Only facility', highValue: '2 %', highNumber: 2, lowValue: '—' },
      { rank: 2, highValue: '—', lowValue: '—' }
    ] });
    fixture.componentRef.setInput('label', 'Facility Savings rankings'); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(root.querySelector('section[aria-label="Low performers"] tbody')!.textContent).toContain('—');
    fixture.componentRef.setInput('ranking', { title: 'Savings', metric: 'savings', rows: [] }); fixture.detectChanges();
    expect(root.querySelector('table')).toBeNull();
    expect(root.querySelector('[role=status]')!.textContent).toContain('No performers are highlighted');
  });
});
