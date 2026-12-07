import { TestBed } from '@angular/core/testing';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { GroupChartsComponent } from './group-charts.component';
import { groupChartsFixture } from './group-charts.testing';

describe('Group waterfall and ranking', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('switches metrics, searches and pages without saving or changing totals', async () => {
    const { workspace } = await setupPerformancePresentation(), publish = vi.spyOn(workspace, 'publishCommittedPatch');
    const fixture = TestBed.createComponent(GroupChartsComponent), original = groupChartsFixture(18);
    fixture.componentRef.setInput('view', original); fixture.detectChanges();
    const component = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('figure')).toHaveLength(1); expect(root.querySelector('.group-ranked')).toBeNull();
    component.form.controls.graph.setValue('ranked'); fixture.detectChanges();
    expect(root.querySelector('.group-waterfall')).toBeNull(); expect(root.querySelector('.group-ranked')).not.toBeNull();
    expect(component.pageRows()).toHaveLength(10);
    component.page.set(2); fixture.detectChanges(); expect(component.pageRows()).toHaveLength(8);
    root.querySelectorAll<HTMLButtonElement>('.metric-switch button')[1].click(); fixture.detectChanges();
    expect(component.metric()).toBe('contribution'); expect(component.page()).toBe(1);
    expect(component.data().rankUnit).toBe('pp');
    const total = component.data().total;
    component.form.controls.search.setValue('Facility 2 ('); fixture.detectChanges();
    expect(component.filtered()).toHaveLength(1); expect(component.steps().at(-1)!.end).toBe(total);
    expect(component.steps().some(row => row.id === 'other-groups')).toBe(true);
    root.querySelector<HTMLButtonElement>('.graph-switch button')!.click(); fixture.detectChanges();
    expect(root.querySelectorAll('figure')).toHaveLength(1); expect(root.querySelector('.group-ranked')).toBeNull();
    expect(component.metric()).toBe('contribution'); expect(component.filtered()).toHaveLength(1);
    component.form.controls.search.setValue('not matching'); fixture.detectChanges();
    expect(root.querySelector('figure')).toBeNull(); expect(root.querySelector('[role=status]')).not.toBeNull();
    component.clearFilters(); fixture.detectChanges(); expect(component.filtered()).toHaveLength(18);
    expect(publish).not.toHaveBeenCalled();
    fixture.componentRef.setInput('view', { ...original, metrics: ['contribution'] }); fixture.detectChanges();
    expect(root.querySelector('.metric-switch')).toBeNull(); expect(component.metric()).toBe('contribution');
  });
  it('shows an unreconciled waterfall warning while retaining valid ranked values', async () => {
    await setupPerformancePresentation();
    const fixture = TestBed.createComponent(GroupChartsComponent), original = groupChartsFixture();
    fixture.componentRef.setInput('view', { ...original, totals: [{ ...original.totals[0], actual: 0 }] }); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('could not be reconciled');
    expect(fixture.nativeElement.querySelector('.group-waterfall')).toBeNull();
    expect(fixture.nativeElement.querySelector('.group-ranked')).toBeNull();
    fixture.componentInstance.form.controls.graph.setValue('ranked'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.group-ranked')).not.toBeNull();
  });
});
