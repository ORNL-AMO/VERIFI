import { TestBed } from '@angular/core/testing';
import { PerformancePreviewComponent } from './performance-preview.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { By } from '@angular/platform-browser';
import { FacilityExplorerComponent } from '../facility-explorer/facility-explorer.component';
import { GroupChartsComponent } from '../group-charts/group-charts.component';
import { performanceSummaryResult } from '../testing/performance-summary-fixture';

describe('Performance preview', () => {
  afterEach(() => TestBed.resetTestingModule());
  it.each([undefined, 0, 1, 7, 10])('uses the saved performer count %s for ranked facility and group pages', async count => {
    const { workspace, state } = await setupPerformancePresentation();
    state.update(current => ({ ...current, value: { ...current.value!, performance: performanceSummaryResult(Array(18).fill(.1)) } }));
    const saved = workspace.accountReports()[0];
    const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, numberOfTopPerformers: count, includeGroupPerformanceDetails: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll<HTMLButtonElement>('.overview-graph-switch button')]
      .find(button => button.textContent?.trim() === 'Ranked Facility Contributions')!.click(); fixture.detectChanges();
    const ranked = root.querySelector('app-ranked-contribution-chart')!;
    expect(ranked.querySelectorAll('tbody tr')).toHaveLength(count ?? 5);
    expect(ranked.querySelector('.ranked-chart') !== null).toBe((count ?? 5) > 0);
    const groups = fixture.debugElement.query(By.directive(GroupChartsComponent)).componentInstance as GroupChartsComponent;
    expect(groups.pageSize()).toBe(count ?? 5);
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'adds Group chart comparisons independently of Summary with Savings=%s and Contribution=%s', async (savings, contribution) => {
      const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
      const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeGroupPerformanceDetails: true,
        includeGroupSavingsChart: savings, includeGroupContributionChart: contribution } };
      workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] });
      const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
      const element = fixture.debugElement.query(By.directive(GroupChartsComponent));
      if (savings || contribution) {
        const component = element.componentInstance as GroupChartsComponent;
        expect(component.view().metrics).toEqual([...(savings ? ['savings'] : []), ...(contribution ? ['contribution'] : [])]);
        const section = (fixture.nativeElement as HTMLElement).querySelector('article[aria-label="Group Performance"]')!;
        const trends = section.querySelectorAll('app-performance-chart');
        expect(trends).toHaveLength(Number(savings) + Number(contribution));
        expect(trends[trends.length - 1].compareDocumentPosition(element.nativeElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(component.view().reportYear).toBe(2023);
        expect(component.data().message).toBeUndefined();
      } else expect(element).toBeNull();
    });
  it('adds facility comparison after the original details and follows saved table visibility', async () => {
    const { workspace } = await setupPerformancePresentation();
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const section = root.querySelector('article[aria-label="Facility Performance"]')!;
    const original = section.querySelector('app-performance-table')!, details = section.querySelector('app-facility-details')!;
    expect(details).not.toBeNull();
    expect(original.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(root.querySelectorAll('app-facility-details')).toHaveLength(1);
    const saved = workspace.accountReports()[0];
    const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeFacilityTable: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] }); fixture.detectChanges();
    expect(section.querySelector('app-performance-table')).toBeNull();
    expect(root.querySelector('app-facility-details')).toBeNull();
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'adds the facility explorer after existing graphs and honors Savings=%s, Contribution=%s', async (savings, contribution) => {
      const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
      const report = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup,
        includeFacilitySavingsChart: savings, includeFacilityContributionChart: contribution } };
      workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [report] }] });
      const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement, section = root.querySelector('article[aria-label="Facility Performance"]')!;
      const charts = [...section.querySelectorAll('app-performance-chart')], explorer = section.querySelector('app-facility-performance-explorer');
      expect(charts).toHaveLength(Number(savings) + Number(contribution));
      if (savings || contribution) {
        expect(explorer).not.toBeNull();
        expect(charts[charts.length - 1].compareDocumentPosition(explorer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const component = fixture.debugElement.query(By.directive(FacilityExplorerComponent)).componentInstance as FacilityExplorerComponent;
        expect(component.view().metrics).toEqual([...(savings ? ['savings'] : []), ...(contribution ? ['contribution'] : [])]);
        const year = root.querySelector<HTMLSelectElement>('app-performance-overview select')!;
        year.value = [...year.options].find(option => option.textContent?.includes('2022'))!.value;
        year.dispatchEvent(new Event('change')); fixture.detectChanges();
        expect(component.view().reportYear).toBe(2023);
      } else expect(explorer).toBeNull();
      expect(root.querySelectorAll('app-facility-performance-explorer')).toHaveLength(savings || contribution ? 1 : 0);
    });
  it('places utility history immediately after the comparison table and follows the same content switch', async () => {
    const { workspace } = await setupPerformancePresentation();
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const section = root.querySelector('article[aria-label="Utility Performance"]')!;
    const current = section.querySelector('app-performance-table')!, history = section.querySelector('app-utility-history')!;
    expect(history).not.toBeNull();
    expect(current.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const report = workspace.accountReports()[0];
    const withoutUtilityTable = { ...report, performanceReportSetup: { ...report.performanceReportSetup, includeUtilityTable: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [withoutUtilityTable] }] }); fixture.detectChanges();
    expect(section.querySelector('app-utility-history')).toBeNull();
    expect(section.querySelector('app-performance-table')).toBeNull();
  });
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
    expect(root.querySelector('app-ranked-contribution-chart')).toBeNull();
    [...root.querySelectorAll<HTMLButtonElement>('app-performance-overview button')]
      .find(button => button.textContent?.trim() === 'Ranked Facility Contributions')!.click(); fixture.detectChanges();
    expect(root.querySelector('app-ranked-contribution-chart')).not.toBeNull();
    expect(root.querySelector('.overview-chart')).toBeNull();
    const sections = fixture.componentInstance.sections(), saved = structuredClone(workspace.accountReports()[0]);
    const year = root.querySelector<HTMLSelectElement>('app-performance-overview select')!;
    year.value = [...year.options].find(option => option.textContent?.includes('2022'))!.value;
    year.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(root.querySelector('.overview-period')!.textContent).toContain('2022');
    expect(fixture.componentInstance.sections()).toBe(sections);
    expect(workspace.accountReports()[0]).toEqual(saved);
    expect(root.querySelectorAll('app-performance-chart')).toHaveLength(1);
    expect(root.querySelector('app-performance-chart')!.textContent).toContain('Savings By Utility');
    expect(root.querySelectorAll('.document-title')).toHaveLength(1);
    const empty = { ...selected, performanceReportSetup: { ...settings, includeOverview: false, includeUtilitySavingsChart: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [empty] }] }); fixture.detectChanges();
    expect(root.textContent).toContain('No report content is enabled.');
    expect(root.querySelector('.report-document')).toBeNull();
  });
});
