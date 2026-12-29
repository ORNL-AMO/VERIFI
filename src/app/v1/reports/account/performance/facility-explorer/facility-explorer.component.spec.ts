import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PerformanceChartStub, setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { FacilityExplorerComponent } from './facility-explorer.component';
import { facilityExplorerFixture } from './facility-explorer.testing';

describe('Facility performance explorer', () => {
  it.each(['savings', 'contribution'] as const)('starts with the selected %s heatmap and keeps the focused trend independent', async metric => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(FacilityExplorerComponent), root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('view', { ...facilityExplorerFixture(), heatmapMetrics: [metric] });
    fixture.detectChanges();
    expect(fixture.componentInstance.metric()).toBe(metric);
    expect(root.querySelector('.explorer-heatmap')).not.toBeNull();
    expect(root.querySelector('.explorer-focus')).not.toBeNull();
    const other = metric === 'savings' ? 'contribution' : 'savings';
    fixture.componentInstance.form.controls.metric.setValue(other); fixture.detectChanges();
    expect(root.querySelector('.explorer-heatmap')).toBeNull();
    expect(root.querySelector('.explorer-search')).toBeNull();
    expect(root.querySelector('.explorer-focus')).not.toBeNull();
    fixture.componentInstance.form.controls.metric.setValue(metric); fixture.detectChanges();
    expect(root.querySelector('.explorer-heatmap')).not.toBeNull();
  });
  it.each([[true, false], [false, true], [false, false]])('independently includes the heatmap=%s and focused trend=%s', async (heatmap, trend) => {
    const { fixture, root } = await setup();
    fixture.componentRef.setInput('showHeatmap', heatmap); fixture.componentRef.setInput('showFocusedTrend', trend); fixture.detectChanges();
    expect(!!root.querySelector('.explorer-heatmap')).toBe(heatmap);
    expect(!!root.querySelector('.explorer-search')).toBe(heatmap);
    expect(!!root.querySelector('.explorer-focus')).toBe(trend);
    expect(!!root.querySelector('.focused-facility-control')).toBe(trend);
    if (heatmap && !trend) expect(root.querySelector('[role=img]')!.getAttribute('aria-label')).not.toContain('dropdown below');
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });
  async function setup() {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const view = facilityExplorerFixture(), before = structuredClone(view), fixture = TestBed.createComponent(FacilityExplorerComponent);
    fixture.componentRef.setInput('view', view);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement, view, before, publish };
  }

  it('shows all facilities, focuses rows beyond the former page limit and switches metrics without saving', async () => {
    const { fixture, component, root, view, before, publish } = await setup();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(18);
    expect(root.querySelector('app-pagination')).toBeNull();
    expect(component.heatmapHeight()).toBe(1062);
    expect(component.selected()!.id).toBe('facility-0');
    fixture.debugElement.query(By.directive(PerformanceChartStub)).injector.get(PerformanceChartStub)
      .chartPointClicked.emit({ componentType: 'series', value: [1, 17, 16] }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-17');
    component.form.controls.metric.setValue('contribution'); fixture.detectChanges();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(18);
    expect(component.selected()!.id).toBe('facility-17');
    expect(root.querySelector('.explorer-heatmap tbody')!.textContent).toContain('pp');
    expect(root.querySelector('.explorer-focus tbody')!.textContent).not.toContain('Corporate savings');
    expect(view).toEqual(before); expect(publish).not.toHaveBeenCalled();
  });

  it('filters the alphabetically ordered heatmap while retaining an independent keyboard-selectable focused facility', async () => {
    const { fixture, component, root } = await setup();
    const select = root.querySelector<HTMLSelectElement>('.explorer-focus select')!;
    select.value = [...select.options].find(option => option.textContent?.trim() === 'Plant 18')!.value;
    select.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(root.querySelector('.explorer-controls select')).toBeNull();
    component.form.controls.search.setValue('facility-1'); fixture.detectChanges();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(1);
    expect(component.selected()!.id).toBe('facility-17');
    component.form.controls.search.setValue('missing facility'); fixture.detectChanges();
    expect(root.querySelector('.explorer-empty')!.textContent).toContain('No facilities match');
    expect(root.querySelector('.explorer-heatmap')).toBeNull();
    expect(root.querySelector('.explorer-focus')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.explorer-controls .v1-btn')!.click(); fixture.detectChanges();
    expect(component.form.controls.search.value).toBe('');
    expect(component.selected()!.id).toBe('facility-17');
  });

  it('keeps corporate totals in an accessible footer through metric changes and facility filtering and does not focus the totals row', async () => {
    const { fixture, component, root, view, publish } = await setup();
    fixture.componentRef.setInput('view', { ...view, annualTotals: [
      { year: 2022, savings: 10, contribution: 10, changeInSavings: 0, changeInContribution: 0 },
      { year: 2023, savings: 12.29, contribution: 12.29, changeInSavings: 2.29, changeInContribution: 2.29 }
    ] }); fixture.detectChanges();
    const cells = () => [...root.querySelectorAll('.explorer-heatmap tfoot td')].map(cell => cell.textContent);
    expect(root.querySelector('.explorer-heatmap tfoot th')!.textContent).toBe('Totals');
    expect(cells()).toEqual(['12.29 %', '10 %', '+2.29 pp']);
    expect([...root.querySelectorAll('.explorer-heatmap thead th')].map(cell => cell.textContent)).toEqual(['Facility', '2023', '2022', '2023 annual change (pp)']);
    component.form.controls.search.setValue('facility-1'); fixture.detectChanges();
    expect(cells()).toEqual(['12.29 %', '10 %', '+2.29 pp']);
    component.selectHeatmapFacility({ componentType: 'series', value: [0, 1, 10] }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-0');
    component.form.controls.metric.setValue('contribution'); fixture.detectChanges();
    expect(cells()).toEqual(['12.29 pp', '10 pp', '+2.29 pp']);
    expect(publish).not.toHaveBeenCalled();
  });

  it('measures labels across all facilities and excludes labels outside the filter', async () => {
    const { fixture, component, view } = await setup();
    const withLargeValue = { ...view, rows: view.rows.map((row, index) => ({ ...row,
      annualData: row.annualData.map(annual => ({ ...annual, savings: index === 17 ? 1234567890123.45 : annual.savings })) })) };
    const originalWidth = component.heatmapWidth();
    fixture.componentRef.setInput('view', withLargeValue); fixture.detectChanges();
    expect(component.heatmapWidth()).toBeGreaterThan(originalWidth);
    component.form.controls.search.setValue('facility-0'); fixture.detectChanges();
    expect(component.heatmapWidth()).toBeLessThanOrEqual(originalWidth);
  });

  it('switches the final column between report-year savings and contribution changes and focuses its facility', async () => {
    const { fixture, component, root, view, publish } = await setup();
    const selected = { ...view, rows: view.rows.map(row => ({ ...row, annualData: row.annualData.map(annual => ({ ...annual,
      changeInSavings: annual.year === view.reportYear ? 2.29 : 99,
      changeInContribution: annual.year === view.reportYear ? -.5 : 99 })) })) };
    fixture.componentRef.setInput('view', selected); fixture.detectChanges();
    expect([...root.querySelectorAll('.explorer-metrics button')].map(button => button.textContent?.trim())).toEqual(['Savings', 'Contribution']);
    expect(root.querySelector('.explorer-heatmap thead th:last-child')!.textContent).toBe('2023 annual change (pp)');
    expect(root.querySelector('.explorer-heatmap tbody tr td:last-child')!.textContent).toBe('+2.29 pp');
    expect(root.querySelectorAll('.explorer-heatmap tbody tr:first-child td')).toHaveLength(3);
    root.querySelector<HTMLButtonElement>('.explorer-metrics button:last-child')!.click(); fixture.detectChanges();
    expect(root.querySelector('.explorer-heatmap tbody tr td:last-child')!.textContent).toBe('-0.5 pp');
    expect(component.trendOption()!.series).toMatchObject([{ data: view.rows[0].annualData.map(annual => annual.contribution) }]);
    component.selectHeatmapFacility({ componentType: 'series', value: [2, 17, -.5] }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-17');
    expect(publish).not.toHaveBeenCalled();
  });

  it('honors enabled metrics, recovers removed selections, and renders empty data without stale charts', async () => {
    const { fixture, component, root, view } = await setup();
    fixture.componentRef.setInput('view', { ...view, metrics: ['contribution'] }); fixture.detectChanges();
    expect(component.metric()).toBe('contribution');
    expect(root.querySelector('.explorer-metrics')).toBeNull();
    fixture.componentRef.setInput('view', { ...view, rows: view.rows.slice(1), metrics: ['savings'] }); fixture.detectChanges();
    expect(component.metric()).toBe('savings'); expect(component.selected()!.id).toBe('facility-1');
    fixture.componentRef.setInput('view', { ...view, rows: [] }); fixture.detectChanges();
    expect(root.querySelector('.explorer-empty')!.textContent).toContain('No facility performance data');
    expect(root.querySelector('[appV1ECharts]')).toBeNull();
    fixture.componentRef.setInput('view', { ...view, metrics: [] }); fixture.detectChanges();
    expect(root.querySelector('.facility-explorer')).toBeNull();
  });
});
