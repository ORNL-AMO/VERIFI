import { TestBed } from '@angular/core/testing';
import { PerformancePreviewComponent } from './performance-preview.component';
import { setupPerformancePresentation } from '../testing/performance-presentation-test-setup';
import { By } from '@angular/platform-browser';
import { FacilityExplorerComponent } from '../facility-explorer/facility-explorer.component';
import { GroupChartsComponent } from '../group-charts/group-charts.component';
import { performanceSummaryResult } from '../testing/performance-summary-fixture';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { performanceContentPresetChanges } from '../setup/performance-content-options';

describe('Performance preview', () => {
  afterEach(() => TestBed.resetTestingModule());
  it.each([
    ['includeFacilityActualTable', 'Facility Actual'], ['includeFacilityAdjustedTable', 'Facility Adjusted baseline use'],
    ['includeUtilityActualTable', 'Utility Actual'], ['includeUtilityAdjustedTable', 'Utility Adjusted baseline use'],
    ['includeUtilitySavingsTable', 'Utility Savings'], ['includeUtilityContributionTable', 'Utility Contribution'],
    ['includeGroupActualTable', 'Group Actual'], ['includeGroupAdjustedTable', 'Group Adjusted baseline use'],
    ['includeGroupSavingsTable', 'Group Savings'], ['includeGroupContributionTable', 'Group Contribution']
  ] as const)('includes only the selected %s table', async (key, label) => {
    const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
    const selected = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup,
      ...performanceContentPresetChanges('tables'), includeOverview: false, includeFacilityRankings: false, includeGroupRankings: false,
      includeFacilityActualTable: false, includeFacilityAdjustedTable: false,
      includeUtilityActualTable: false, includeUtilityAdjustedTable: false, includeUtilitySavingsTable: false, includeUtilityContributionTable: false,
      includeGroupActualTable: false, includeGroupAdjustedTable: false, includeGroupSavingsTable: false, includeGroupContributionTable: false, [key]: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [selected] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const tables = [...(fixture.nativeElement as HTMLElement).querySelectorAll('app-performance-table [role=region]')];
    expect(tables.map(table => table.getAttribute('aria-label'))).toEqual([label.replace(/^Utility /, '')]);
    expect(tables[0].closest('article')!.getAttribute('aria-label')).toBe(`${label.split(' ')[0]} Performance`);
    expect(tables[0].querySelector('thead')!.textContent).toContain('2023');
    expect(tables[0].querySelector('tfoot')!.textContent).toContain('Totals');
    expect(fixture.nativeElement.querySelector('.explorer-heatmap, .explorer-focus')).toBeNull();
  });
  it('renders corporate annual changes in the facility heatmap and group details', async () => {
    const { workspace, state } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
    const selected = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeGroupPerformanceDetails: true,
      includeSavings: true, includeContribution: true, includeFacilityTable: true, includeGroupTable: true, includeFacilityHeatmap: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [selected] }] });
    state.update(current => ({ ...current, value: { ...current.value!, performance: { ...current.value!.performance!,
      facilityTotals: current.value!.performance!.facilityTotals.map(total => ({ ...total, changeInSavings: 2.29, changeInContribution: 2.29 })) } } }));
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    for (const [scope, suffix] of [['group', 'pp']] as const) {
      const tables = [...root.querySelectorAll(`app-${scope}-details .performance-detail-tables > app-performance-table`)].slice(-2);
      expect(tables).toHaveLength(2);
      expect([...tables].map(table => table.querySelector('tfoot td:last-child')!.textContent)).toEqual([`2.29 ${suffix}`, `2.29 ${suffix}`]);
      expect([...tables[1].querySelectorAll('tfoot td')].slice(scope === 'group' ? 1 : 0).every(cell => !!cell.textContent?.trim())).toBe(true);
    }
    expect(root.querySelector('app-facility-details .performance-detail-tables')!.querySelectorAll('app-performance-table')).toHaveLength(2);
    expect(root.querySelector('.explorer-heatmap tfoot td:last-child')!.textContent).toBe('+2.29 pp');
  });
  it.each([
    ['includeFacilitySavingsHeatmap', '.explorer-heatmap'], ['includeFacilityContributionHeatmap', '.explorer-heatmap'],
    ['includeGroupBreakdown', '.group-waterfall'], ['includeGroupRankedChart', '.group-ranked']
  ] as const)('shows %s independently when all other tables and graphs are excluded', async (key, selector) => {
    const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
    const setup = { ...saved.performanceReportSetup, ...performanceContentPresetChanges('charts'), includeOverview: false,
      includeUtilitySavingsChart: false, includeUtilityContributionChart: false,
      includeFacilitySavingsChart: false, includeFacilityContributionChart: false,
      includeGroupSavingsChart: false, includeGroupContributionChart: false,
      includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: false, includeFacilityFocusedTrend: false,
      includeGroupBreakdown: false, includeGroupRankedChart: false, [key]: true };
    const selected = { ...saved, performanceReportSetup: setup };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [selected] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.canPresent()).toBe(true);
    expect(root.querySelectorAll('.report-document')).toHaveLength(1);
    expect(root.querySelectorAll('.explorer-heatmap, .explorer-focus, .group-waterfall, .group-ranked')).toHaveLength(key.startsWith('includeFacility') ? 2 : 1);
    if (key.startsWith('includeFacility')) {
      const metric = key === 'includeFacilitySavingsHeatmap' ? 'Savings' : 'Contribution';
      expect(root.querySelector('.explorer-heatmap h4')!.textContent).toContain(metric);
      expect(root.querySelector('.explorer-focus h4')!.textContent).toContain(metric);
      expect(root.querySelector('.explorer-metrics')).toBeNull();
    }
    expect(root.querySelector(selector)).not.toBeNull();
    expect(root.querySelector('app-performance-chart, app-performance-table')).toBeNull();
    const disabled = { ...saved, performanceReportSetup: { ...setup, [key]: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [disabled] }] });
    fixture.detectChanges();
    expect(root.textContent).toContain('No report content is enabled.');
    expect(fixture.componentInstance.canPresent()).toBe(false);
  });
  it('offers Present only for ready, included content and unregisters when the preview is destroyed', async () => {
    const { workspace, state } = await setupPerformancePresentation();
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges(); await fixture.whenStable();
    const presentation = TestBed.inject(ReportPresentationController), ready = state();
    expect(presentation.available()).toBe(true);
    for (const readiness of ['waiting', 'loading', 'error', 'review-required'] as const) {
      state.set({ ...ready, state: readiness }); fixture.detectChanges();
      expect(presentation.available()).toBe(false);
    }
    state.set(ready); fixture.detectChanges(); expect(presentation.available()).toBe(true);
    const saved = workspace.accountReports()[0];
    const empty = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeOverview: false,
      includeUtilityPerformanceDetails: false, includeFacilityPerformanceDetails: false, includeGroupPerformanceDetails: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [empty] }] }); fixture.detectChanges();
    expect(presentation.available()).toBe(false);
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [saved] }] }); fixture.detectChanges();
    expect(presentation.available()).toBe(true);
    fixture.destroy(); expect(presentation.available()).toBe(false);
  });
  it.each([
    ...[undefined, 0, 1, 7, 10].map(count => ({ count, facilities: 18, effective: count ?? 5 })),
    { count: 5, facilities: 1, effective: 1 }, { count: 5, facilities: 3, effective: 3 },
    { count: undefined, facilities: 3, effective: 3 }
  ])('uses $effective performers for $facilities facilities while preserving preference $count', async ({ count, facilities, effective }) => {
    const { workspace, state } = await setupPerformancePresentation();
    state.update(current => ({ ...current, value: { ...current.value!, performance: performanceSummaryResult(Array(facilities).fill(.1)) } }));
    const saved = workspace.accountReports()[0];
    const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, numberOfTopPerformers: count, includeGroupPerformanceDetails: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll<HTMLButtonElement>('.overview-graph-switch button')]
      .find(button => button.textContent?.trim() === 'Ranked Facility Contributions')!.click(); fixture.detectChanges();
    const ranked = root.querySelector('app-ranked-contribution-chart')!;
    expect(ranked.querySelectorAll('tbody tr')).toHaveLength(effective);
    expect(ranked.querySelector('.ranked-chart') !== null).toBe(effective > 0);
    const groups = fixture.debugElement.query(By.directive(GroupChartsComponent)).componentInstance as GroupChartsComponent;
    expect(groups.pageSize()).toBe(effective);
    expect(fixture.componentInstance.sections().find(section => section.id === 'facility')!.rankings.every(ranking => ranking.rows.length === effective)).toBe(true);
    expect(workspace.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(count);
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'adds Group chart comparisons independently of Summary with Savings=%s and Contribution=%s', async (savings, contribution) => {
      const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
      const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeGroupPerformanceDetails: true,
        includeGroupSavingsChart: savings, includeGroupContributionChart: contribution,
        includeGroupBreakdown: undefined, includeGroupRankedChart: undefined } };
      workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] });
      const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
      const element = fixture.debugElement.query(By.directive(GroupChartsComponent));
      if (savings || contribution) {
        const component = element.componentInstance as GroupChartsComponent;
        expect(component.view().metrics).toEqual(['savings', 'contribution']);
        const section = (fixture.nativeElement as HTMLElement).querySelector('article[aria-label="Group Performance"]')!;
        const trends = section.querySelectorAll('app-performance-chart');
        expect(trends).toHaveLength(Number(savings) + Number(contribution));
        expect(element.nativeElement.compareDocumentPosition(trends[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(component.view().reportYear).toBe(2023);
        expect(component.data().message).toBeUndefined();
      } else expect(element).toBeNull();
    });
  it('shows only the split group tables under one heading and follows saved table visibility', async () => {
    const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
    const enabled = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup,
      includeGroupPerformanceDetails: true, includeGroupTable: true, includeActual: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [enabled] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const section = (fixture.nativeElement as HTMLElement).querySelector('article[aria-label="Group Performance"]')!;
    const details = section.querySelector('app-group-details')!;
    expect(details).not.toBeNull();
    expect(section.querySelectorAll('app-performance-table')).toHaveLength(4);
    expect(details.querySelectorAll('app-performance-table')).toHaveLength(4);
    expect([...details.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Group Performance Details']);
    const comparisons = section.querySelector('app-group-performance-charts')!;
    expect(section.querySelector('app-performance-ranking')!.compareDocumentPosition(comparisons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(comparisons.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const trends = section.querySelectorAll('app-performance-chart');
    expect(trends).toHaveLength(2);
    expect(details.compareDocumentPosition(trends[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const root = fixture.nativeElement as HTMLElement;
    for (const detail of root.querySelectorAll('app-performance-detail-tables')) {
      expect(detail.querySelectorAll('.performance-detail-tables > app-performance-table')).toHaveLength(detail.closest('app-facility-details') ? 2 : 4);
      expect(detail.querySelector('[aria-expanded], [hidden]')).toBeNull();
    }
    const disabled = { ...enabled, performanceReportSetup: { ...enabled.performanceReportSetup, includeGroupTable: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [disabled] }] }); fixture.detectChanges();
    expect(section.querySelector('app-group-details')).toBeNull();
    expect(section.querySelector('app-performance-table')).toBeNull();
    expect(section.querySelector('app-group-performance-charts')).not.toBeNull();
    const heading = [...section.querySelectorAll('h4')].filter(item => item.textContent === 'Group Performance Details');
    expect(heading).toHaveLength(1);
    expect(heading[0].compareDocumentPosition(section.querySelector('app-performance-chart')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('shows Actual and Adjusted before the heatmap and focused trend under one details heading', async () => {
    const { workspace } = await setupPerformancePresentation();
    const original = workspace.accountReports()[0];
    const enabled = { ...original, performanceReportSetup: { ...original.performanceReportSetup, includeActual: false, includeAdjusted: false,
      includeFacilityHeatmap: true, includeFacilityFocusedTrend: true } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [enabled] }] });
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const section = root.querySelector('article[aria-label="Facility Performance"]')!;
    const details = section.querySelector('app-facility-details')!;
    expect(details).not.toBeNull();
    expect(section.querySelectorAll('app-performance-table')).toHaveLength(2);
    expect(details.querySelectorAll('app-performance-table')).toHaveLength(2);
    expect([...details.querySelectorAll('caption')].map(caption => caption.textContent)).toEqual(['Facility Actual', 'Facility Adjusted baseline use']);
    expect(details.compareDocumentPosition(section.querySelector('.explorer-heatmap')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.querySelector('.explorer-heatmap')!.compareDocumentPosition(section.querySelector('.explorer-focus')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...section.querySelectorAll('h4')].filter(heading => heading.textContent === 'Facility Performance Details')).toHaveLength(1);
    expect(section.textContent).not.toContain('Facility performance overview');
    expect(details.querySelector('select, input, app-performance-facility-select')).toBeNull();
    expect(root.querySelectorAll('app-facility-details')).toHaveLength(1);
    const saved = workspace.accountReports()[0];
    const updated = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup, includeFacilityTable: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] }); fixture.detectChanges();
    expect(section.querySelector('app-performance-table')).toBeNull();
    expect(root.querySelector('app-facility-details')).toBeNull();
    expect([...section.querySelectorAll('h4')].filter(heading => heading.textContent === 'Facility Performance Details')).toHaveLength(1);
  });
  it.each([[true, true], [true, false], [false, true], [false, false]])(
    'adds the facility explorer after existing graphs and honors Savings=%s, Contribution=%s', async (savings, contribution) => {
      const { workspace } = await setupPerformancePresentation(), saved = workspace.accountReports()[0];
      const report = { ...saved, performanceReportSetup: { ...saved.performanceReportSetup,
        includeFacilitySavingsChart: savings, includeFacilityContributionChart: contribution,
        includeFacilityHeatmap: undefined, includeFacilityFocusedTrend: undefined } };
      workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [report] }] });
      const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement, section = root.querySelector('article[aria-label="Facility Performance"]')!;
      const charts = [...section.querySelectorAll('app-performance-chart')], explorer = section.querySelector('app-facility-performance-explorer');
      expect(charts).toHaveLength(Number(savings) + Number(contribution));
      if (savings || contribution) {
        expect(explorer).not.toBeNull();
        expect(charts[charts.length - 1].compareDocumentPosition(explorer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const component = fixture.debugElement.query(By.directive(FacilityExplorerComponent)).componentInstance as FacilityExplorerComponent;
        expect(component.view().metrics).toEqual(['savings', 'contribution']);
        const year = root.querySelector<HTMLSelectElement>('app-performance-overview select')!;
        year.value = [...year.options].find(option => option.textContent?.includes('2022'))!.value;
        year.dispatchEvent(new Event('change')); fixture.detectChanges();
        expect(component.view().reportYear).toBe(2023);
      } else expect(explorer).toBeNull();
      expect(root.querySelectorAll('app-facility-performance-explorer')).toHaveLength(savings || contribution ? 1 : 0);
    });
  it('shows only the separate utility metric tables and follows the same content switch', async () => {
    const { workspace } = await setupPerformancePresentation();
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const section = root.querySelector('article[aria-label="Utility Performance"]')!;
    const history = section.querySelector('app-utility-history')!;
    expect(history).not.toBeNull();
    expect(section.querySelectorAll('app-performance-table')).toHaveLength(3);
    expect(history.querySelectorAll('app-performance-table')).toHaveLength(3);
    expect([...history.querySelectorAll('h4')].map(heading => heading.textContent)).toEqual(['Utility Performance Details']);
    expect(history.querySelector('[aria-expanded], [hidden]')).toBeNull();
    const report = workspace.accountReports()[0];
    const withoutUtilityTable = { ...report, performanceReportSetup: { ...report.performanceReportSetup, includeUtilityTable: false } };
    workspace.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [withoutUtilityTable] }] }); fixture.detectChanges();
    expect(section.querySelector('app-utility-history')).toBeNull();
    expect(section.querySelector('app-performance-table')).toBeNull();
  });
  it.each(['energy', 'water'] as const)('renders complete %s content and reacts to saved visibility and labels', async category => {
    const { workspace } = await setupPerformancePresentation(category);
    const fixture = TestBed.createComponent(PerformancePreviewComponent); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-performance-table')).toHaveLength(5);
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
    expect(fixture.nativeElement.querySelectorAll('app-performance-table')).toHaveLength(6);
    expect([...fixture.nativeElement.querySelectorAll('.document-section > h3')].map(heading => (heading as HTMLElement).textContent))
      .toEqual(['Performance Summary', 'Facility Performance', 'Utility Performance', 'Group Performance']);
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
      includeFacilitySavingsChart: false, includeFacilityContributionChart: false,
      includeFacilityHeatmap: false, includeFacilityFocusedTrend: false };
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
