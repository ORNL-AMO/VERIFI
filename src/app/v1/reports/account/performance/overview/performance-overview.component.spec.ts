import { TestBed } from '@angular/core/testing';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { PerformanceOverviewComponent } from './performance-overview.component';
import { performanceOverview } from './performance-overview.view';
import { performanceSummaryResult, SUMMARY_CONTEXT } from '../testing/performance-summary-fixture';

describe('Performance Overview', () => {
  afterEach(() => TestBed.resetTestingModule());
  const context = { baselineYear: 2022, fiscal: false, water: false, unit: 'MMBtu' };
  async function report(contributions = [20]): Promise<PerformanceReportResult> {
    await setupPerformancePresentation();
    return performanceSummaryResult(contributions);
  }

  it('presents report-year savings, usage and percentage-point change with an accessible breakdown', async () => {
    const result = await report(), fixture = TestBed.createComponent(PerformanceOverviewComponent);
    fixture.componentRef.setInput('result', result); fixture.componentRef.setInput('context', context); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect([...root.querySelectorAll('.overview-metric__value')].map(value => value.textContent)).toEqual(['20', '20', '+5']);
    expect(root.textContent).toContain('MMBtu');
    expect(root.querySelector('.overview-takeaway')).toBeNull();
    expect(root.querySelector('.overview-metric__detail')).toBeNull();
    expect(root.querySelector('h4')!.textContent).toBe('Savings Breakdown by Facility');
    expect(root.querySelector('button[aria-label*="PNG"]')).not.toBeNull();
    expect(root.querySelector('app-ranked-contribution-chart')).toBeNull();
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
    fixture.componentRef.setInput('result', result); fixture.componentRef.setInput('context', context); fixture.detectChanges();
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
    expect(view.metrics[0]).toMatchObject({ value: '-3', unit: '%', tone: 'negative' });
    expect(view.metrics[1]).toMatchObject({ value: '-3', unit: 'kgal', tone: 'negative' });
    expect(view.metrics[2]).toMatchObject({ value: '—', unit: 'pp', tone: 'neutral' });
    const incomplete = { ...result, annualFacilityData: [{ ...result.annualFacilityData[0], annualData: [] }] };
    const unavailable = performanceOverview(incomplete, [], context);
    expect(unavailable.steps).toEqual([]); expect(unavailable.waterfallMessage).toContain('missing or invalid');
    expect(unavailable.metrics[0].value).toBe('-3');
  });

  it('shares facility controls across graphs while keeping corporate numbers and the Setup year intact', async () => {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const result = performanceSummaryResult([8, -3, 2]), before = structuredClone(result);
    const fixture = TestBed.createComponent(PerformanceOverviewComponent);
    fixture.componentRef.setInput('result', result); fixture.componentRef.setInput('context', SUMMARY_CONTEXT); fixture.detectChanges();
    const component = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    component.form.patchValue({ search: 'facility-1', sort: 'offsets' }); fixture.detectChanges();
    expect([...root.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['Plant 2', 'Other facilities (2)', 'Corporate total']);
    expect(root.querySelector('.overview-metric__value')!.textContent).toBe('7');
    component.form.controls.graph.setValue('ranked'); fixture.detectChanges();
    expect(root.querySelector('.overview-chart')).toBeNull();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant 2');
    component.form.controls.year.setValue(2022); fixture.detectChanges();
    expect([...root.querySelectorAll('.overview-metric__value')].map(cell => cell.textContent)).toEqual(['15', '15', '—']);
    expect(root.querySelector('#performance-preview-note')!.textContent).toContain('report year remains 2023');
    expect(component.form.controls.search.value).toBe('facility-1');
    component.form.controls.graph.setValue('breakdown'); fixture.detectChanges();
    expect(root.querySelector('tbody th')!.textContent).toBe('Plant 2');
    component.form.controls.search.setValue('missing'); fixture.detectChanges();
    expect(root.querySelector('.overview-empty')!.textContent).toContain('No facilities match');
    expect(root.querySelector('button[aria-label*="PNG"]')).toBeNull();
    component.clearFilters(); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(component.selectedYear()).toBe(2022);
    expect(component.graph()).toBe('breakdown');
    expect(result).toEqual(before);
    expect(publish).not.toHaveBeenCalled();
  });

  it('lists bounded preview years in ascending order, disables a single-year selection and resets when the Setup year changes', async () => {
    const result = await report([8, 12]), fixture = TestBed.createComponent(PerformanceOverviewComponent);
    fixture.componentRef.setInput('result', result); fixture.componentRef.setInput('context', context); fixture.detectChanges();
    const component = fixture.componentInstance;
    const dropdown = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('.overview-preview-controls select')!;
    expect([...dropdown.options].map(option => option.textContent?.trim())).toEqual(['2022', '2023']);
    expect(dropdown.selectedOptions[0].textContent?.trim()).toBe('2023');
    component.form.controls.year.setValue(2030); fixture.detectChanges();
    expect(component.selectedYear()).toBe(2023);
    component.form.controls.year.setValue(2022); fixture.detectChanges();
    fixture.componentRef.setInput('result', { ...result, reportYear: 2022 }); fixture.detectChanges();
    expect(component.form.controls.year.disabled).toBe(true);
    expect(component.selectedYear()).toBe(2022);
    fixture.componentRef.setInput('result', result); fixture.detectChanges();
    expect(component.form.controls.year.enabled).toBe(true);
    expect(component.selectedYear()).toBe(2023);
  });
});
