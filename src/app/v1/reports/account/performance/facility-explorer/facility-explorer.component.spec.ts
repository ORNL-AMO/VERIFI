import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { PerformanceChartStub, setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { FacilityExplorerComponent } from './facility-explorer.component';
import { facilityExplorerFixture } from './facility-explorer.testing';

describe('Facility performance explorer', () => {
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });
  async function setup() {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const view = facilityExplorerFixture(), before = structuredClone(view), fixture = TestBed.createComponent(FacilityExplorerComponent);
    fixture.componentRef.setInput('view', view);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, root: fixture.nativeElement as HTMLElement, view, before, publish };
  }

  it('pages 10 facilities, focuses a clicked row without resetting the page, and switches metrics without saving', async () => {
    const { fixture, component, root, view, before, publish } = await setup();
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(10);
    expect(component.selected()!.id).toBe('facility-0');
    root.querySelector<HTMLButtonElement>('button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    expect(component.page()).toBe(2);
    expect(root.querySelectorAll('.explorer-heatmap tbody tr')).toHaveLength(8);
    fixture.debugElement.query(By.directive(PerformanceChartStub)).injector.get(PerformanceChartStub)
      .chartPointClicked.emit({ componentType: 'series', value: [1, 1, 16] }); fixture.detectChanges();
    expect(component.selected()!.id).toBe('facility-11');
    expect(component.page()).toBe(2);
    component.form.controls.metric.setValue('contribution'); fixture.detectChanges();
    expect(component.page()).toBe(1);
    expect(component.selected()!.id).toBe('facility-11');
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

  it('does not reserve scrolling space for large labels on another page or outside the search', async () => {
    const { fixture, component, view } = await setup();
    const withLargeValue = { ...view, rows: view.rows.map((row, index) => ({ ...row,
      annualData: row.annualData.map(annual => ({ ...annual, savings: index === 17 ? 1234567890123.45 : annual.savings })) })) };
    fixture.componentRef.setInput('view', withLargeValue); fixture.detectChanges();
    const firstPageWidth = component.heatmapWidth();
    component.page.set(2); fixture.detectChanges();
    expect(component.heatmapWidth()).toBeGreaterThan(firstPageWidth);
    component.form.controls.search.setValue('facility-0'); fixture.detectChanges();
    expect(component.heatmapWidth()).toBeLessThanOrEqual(firstPageWidth);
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
