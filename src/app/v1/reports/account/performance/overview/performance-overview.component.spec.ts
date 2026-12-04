import { TestBed } from '@angular/core/testing';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { PerformanceOverviewComponent } from './performance-overview.component';
import { performanceOverview } from './performance-overview.view';

describe('Performance Overview', () => {
  afterEach(() => TestBed.resetTestingModule());
  const context = { baselineYear: 2022, fiscal: false, water: false, unit: 'MMBtu' };
  async function report(contributions = [20]): Promise<PerformanceReportResult> {
    const { state } = await setupPerformancePresentation();
    const original = state().value!.performance!, source = original.annualFacilityData[0];
    const savings = contributions.reduce((sum, value) => sum + value, 0);
    return { ...original, reportYear: 2023,
      facilityTotals: [
        { ...original.facilityTotals[0], year: 2022, savings: 15 },
        { ...original.facilityTotals[0], year: 2023, actual: 100 - savings, adjusted: 100, savings }
      ],
      annualFacilityData: contributions.map((contribution, index) => ({ facility: { ...source.facility, guid: `facility-${index}`, name: `Plant ${index + 1}` },
        annualData: [{ ...source.annualData[0], year: 2023, contribution }] })) };
  }

  it('presents report-year savings, usage and percentage-point change with an accessible breakdown', async () => {
    const result = await report(), fixture = TestBed.createComponent(PerformanceOverviewComponent);
    fixture.componentRef.setInput('view', performanceOverview(result, [], context)); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('.overview-metric__value')].map(value => value.textContent)).toEqual(['20', '20', '+5']);
    expect(root.textContent).toContain('MMBtu');
    expect(root.querySelector('.overview-takeaway')!.textContent).toContain('20% below the adjusted baseline');
    expect(root.querySelector('h4')!.textContent).toBe('Savings Breakdown by Facility');
    expect(root.querySelector('button')!.getAttribute('aria-label')).toContain('PNG');
    expect(root.querySelector('table')!.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelector('tbody')!.textContent).toContain('Corporate total');
    expect(root.querySelector('thead')!.textContent).toContain('Impact (percentage points)');
    expect(root.querySelector('thead')!.textContent).toContain('Savings so far (%)');
    const total = root.querySelector('table')!.querySelector('tbody tr:last-child')!;
    expect(total.querySelectorAll('td')[0].textContent).toBe('—');
    expect(total.querySelectorAll('td')[1].textContent).toBe('20%');
    expect(root.querySelector('.overview-chart-note')).toBeNull();
  });

  it('distinguishes each signed impact from the cumulative savings percentage', async () => {
    const result = await report([2, -.5]), fixture = TestBed.createComponent(PerformanceOverviewComponent);
    fixture.componentRef.setInput('view', performanceOverview(result, [], context)); fixture.detectChanges();
    const rows = [...(fixture.nativeElement as HTMLElement).querySelector('table')!.querySelectorAll('tbody tr')];
    expect(rows.map(row => [...row.querySelectorAll('td')].slice(0, 2).map(cell => cell.textContent)))
      .toEqual([['+2 pp', '2%'], ['-0.5 pp', '1.5%'], ['—', '1.5%']]);
    expect(fixture.nativeElement.textContent).not.toContain('Positive contributions add');
  });

  it('shows all 18 facilities individually, including zero contributions, without losing the net total', async () => {
    const result = await report([8, 6, 4, 2, 1, .5, -.25, -.5, -1, .2, .1, .05, -.1, -.05, 0, 0, 0, 0]);
    const view = performanceOverview(result, [], context);
    const ids = Array.from({ length: 18 }, (_, index) => `facility-${index}`);
    expect(view.steps).toHaveLength(19);
    expect(view.steps.map(step => step.id)).toEqual(expect.arrayContaining(ids));
    expect(view.steps.filter(step => !step.total && step.value === 0)).toHaveLength(4);
    expect(view.steps.filter(step => !step.total).every(step => step.members.length === 1)).toBe(true);
    expect(view.steps.filter(step => !step.total).reduce((sum, step) => sum + step.value, 0)).toBeCloseTo(19.95);
    expect(view.steps[view.steps.length - 1]).toMatchObject({ label: 'Corporate total', start: 0 });
    expect(view.steps[view.steps.length - 1].end).toBeCloseTo(19.95);
    expect(result.annualFacilityData.map(row => row.facility.guid)).toEqual(ids);
  });

  it('handles excess usage, water/fiscal labels, baseline-only comparisons and unavailable contributions', async () => {
    const result = await report([-3]);
    const view = performanceOverview(result, [], { ...context, baselineYear: 2023, fiscal: true, water: true, unit: 'kgal' });
    expect(view.period).toBe('FY 2023 · Water performance');
    expect(view.takeaway).toContain('3% above');
    expect(view.metrics[1]).toMatchObject({ value: '-3', unit: 'kgal', tone: 'negative' });
    expect(view.metrics[2]).toMatchObject({ value: '—', detail: 'No prior year in report' });
    const incomplete = { ...result, annualFacilityData: [{ ...result.annualFacilityData[0], annualData: [] }] };
    const unavailable = performanceOverview(incomplete, [], context);
    expect(unavailable.steps).toEqual([]); expect(unavailable.waterfallMessage).toContain('missing or invalid');
    expect(unavailable.metrics[0].value).toBe('-3');
  });
});
