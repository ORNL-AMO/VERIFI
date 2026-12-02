import { TestBed } from '@angular/core/testing';
import { PerformancePreviewComponent } from './performance-preview.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';

describe('Performance preview', () => {
  afterEach(() => TestBed.resetTestingModule());
  it.each(['energy', 'water'] as const)('renders complete %s content and reacts to saved visibility and labels', async category => {
    const { workspace } = await setupPerformancePresentation(category);
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-performance-table')).toHaveLength(2);
    expect(fixture.nativeElement.textContent).toContain(category === 'energy' ? 'MMBtu' : 'kgal');
    const report = workspace.accountReports()[0];
    const updated = { ...report, performanceReportSetup: { ...report.performanceReportSetup,
      includeGroupPerformanceDetails: true, includeSavings: false, includeTopPerformersTable: false } };
    const facility = { ...workspace.facilities()[0], name: 'Renamed plant' };
    workspace.publishCommittedPatch({ collections: [
      { collection: 'accountReports', upsert: [updated] },
      { collection: 'facilities', upsert: [facility] }
    ] }); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-performance-table')).toHaveLength(3);
    expect(fixture.nativeElement.textContent).toContain('Renamed plant');
    expect(fixture.nativeElement.querySelector('.rankings table')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Savings By');
  });
  it('hides prior values during review and failures, providing recovery', async () => {
    const { state, retry } = await setupPerformancePresentation();
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    state.set({ key: 'review', state: 'review-required', message: 'Review required' }); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/checks');
    state.set({ key: 'failed', state: 'error', message: 'Worker failed' }); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('Worker failed');
    fixture.nativeElement.querySelector('button').click(); expect(retry).toHaveBeenCalledOnce();
  });
});
