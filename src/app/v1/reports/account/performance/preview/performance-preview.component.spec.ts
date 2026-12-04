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
      includeGroupPerformanceDetails: true, includeSavings: false, includeTopPerformersTable: false,
      includeUtilitySavingsChart: false, includeFacilitySavingsChart: false, includeGroupSavingsChart: false,
      includeFacilityRankings: false, includeGroupRankings: false } };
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
  it('includes the entire Performance Summary from its single section selection and handles no content', async () => {
    const { workspace } = await setupPerformancePresentation(), report = workspace.accountReports()[0];
    const settings = { ...report.performanceReportSetup, includeOverview: true, includeOverviewMetrics: false, includeOverviewContributions: false,
      includeOverviewWaterfall: false, includeOverviewRankedChart: false, includeUtilityTable: false, includeFacilityTable: false, includeFacilityRankings: false,
      includeSavings: false, includeUtilitySavingsChart: true, includeUtilityContributionChart: false,
      includeFacilitySavingsChart: false, includeFacilityContributionChart: false };
    const selected = { ...report, performanceReportSetup: settings };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [selected] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-performance-table')).toBeNull();
    expect(root.querySelector('.overview-summary-panel')).not.toBeNull();
    expect(root.querySelector('.overview-chart')).not.toBeNull();
    expect(root.querySelector('app-ranked-contribution-chart')).not.toBeNull();
    expect(root.querySelectorAll('app-performance-chart')).toHaveLength(1);
    expect(root.querySelector('app-performance-chart')!.textContent).toContain('Savings By Utility');
    expect(root.querySelectorAll('.document-title')).toHaveLength(1);
    const empty = { ...selected, performanceReportSetup: { ...settings, includeOverview: false, includeUtilitySavingsChart: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [empty] }] }); fixture.detectChanges();
    expect(root.textContent).toContain('No report content is enabled.');
    expect(root.querySelector('.report-document')).toBeNull();
  });
});
