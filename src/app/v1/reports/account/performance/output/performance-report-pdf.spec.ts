import { performanceExportFixture } from './performance-export.testing';
import { PerformancePdfChart, performancePdfDocument } from './performance-report-pdf';
import { performanceDocumentSections } from '../performance-document.view';
import { performanceContentPresetChanges } from '../setup/performance-content-options';
import { performanceSummaryResult } from '../testing/performance-summary-fixture';
import { performanceOverview } from '../overview/performance-overview.view';
import { facilityExplorerFixture } from '../facility-explorer/facility-explorer.testing';
import { TableSection } from '@shared/report-output/report-section.model';

describe('Performance PDF composition', () => {
  it('uses the report name, account name and generation date on the cover', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-14T17:00:00.000Z'));
      const fixture = performanceExportFixture();
      const document = performancePdfDocument({ ...fixture.snapshot, name: 'Annual Performance', scopeName: 'Acme Manufacturing' });
      expect(document.metadata.title).toBe('Annual Performance');
      expect(document.metadata.subtitle).toBe('Acme Manufacturing');
      expect(document.metadata.dateGenerated).toBe('2026-12-14T17:00:00.000Z');
      expect(document.metadata.skipPage).not.toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it.each([1, 5, 10])('exports all Facility top/low ranking tables with count %s when only rankings are selected', count => {
    const fixture = performanceExportFixture(), result = performanceSummaryResult([3, -1, 2]);
    const settings = { ...fixture.settings, ...performanceContentPresetChanges('tables'), numberOfTopPerformers: count,
      includeUtilityPerformanceDetails: false, includeGroupPerformanceDetails: false,
      includeFacilityActualTable: false, includeFacilityAdjustedTable: false };
    const sections = performanceDocumentSections(result, { ...fixture.report.performanceReportSetup, ...settings }, fixture.context);
    const document = performancePdfDocument({ ...fixture.snapshot, overview: undefined, heatmap: false, sections });
    const rankings = sections[0].rankings;
    expect(rankings.map(ranking => ranking.metric)).toEqual(['savings', 'contribution', 'changeInAdjustedBaseline', 'changeInContribution']);
    const tables = document.sections.filter(section => section.type === 'table') as TableSection[];
    expect(tables.map(table => table.title)).toEqual(rankings.map(ranking => ranking.title));
    expect(tables.every(table => table.rows.length === Math.min(count, 3))).toBe(true);
    expect(tables.filter(table => table.tocInclude).map(table => table.tocLabel)).toEqual(['Facility Top / Low Performers']);
    expect(tables[1].headers).toEqual(['Rank', 'Top performer', 'Value', 'Low performer', 'Value']);
    expect(tables[1].rows[0]).toEqual(['1', 'Plant 1', '3 %', 'Plant 2', '-1 %']);
    expect(tables.every(table => table.rows.every(row => row[1] !== '-' && row[3] !== '-'))).toBe(true);
    const excluded = performanceDocumentSections(result, { ...fixture.report.performanceReportSetup, ...settings, includeFacilityRankings: false }, fixture.context);
    expect(excluded).toHaveLength(0);
  });
  it.each(['energy', 'water'] as const)('preserves selected %s values, units, fiscal labels, totals and report order without mutating the source', category => {
    const fixture = performanceExportFixture(category), context = { ...fixture.context, fiscal: category === 'water' };
    const snapshot = { ...fixture.snapshot, overview: performanceOverview(fixture.result, context.facilities, context),
      sections: performanceDocumentSections(fixture.result, { ...fixture.report.performanceReportSetup, ...fixture.settings }, context) }, before = structuredClone(snapshot);
    const document = performancePdfDocument(snapshot);
    const dividers = document.sections.filter(section => section.type === 'styledText' && section.bookmarkLevel === 0);
    expect(dividers.map(section => section.tocLabel))
      .toEqual(['Performance Summary', 'Facility Performance', 'Utility Performance', 'Group Performance']);
    expect(dividers.every(section => section.pageBreakBefore && section.pageBreakAfter && section.type === 'styledText' && section.verticalCenter)).toBe(true);
    for (const scope of ['Utility', 'Facility', 'Group']) for (const metric of (scope === 'Facility' ? ['Actual', 'Adjusted baseline use'] : ['Actual', 'Adjusted baseline use', 'Savings', 'Contribution'])) {
      const table = document.sections.find(section => section.type === 'table' && section.title === `${scope} ${metric}`) as TableSection;
      expect(table.rows.at(-1)![0]).toBe('Totals');
      expect(table.rows.at(-1)!.slice(scope === 'Group' ? 2 : 1).every(value => value !== '')).toBe(true);
      expect(table.pageBreakBefore).toBe(true);
      expect(table.headers.some(header => typeof header === 'string' && header.includes('2022'))).toBe(true);
      const firstMetricColumn = scope === 'Group' ? 2 : 1;
      expect(table.headers[firstMetricColumn]).toContain('2023');
      expect(table.headers[firstMetricColumn + 1]).toContain('2022');
      if (context.fiscal) expect(table.headers.some(header => typeof header === 'string' && header.includes('FY 2022'))).toBe(true);
      expect(table.rows.length).toBeGreaterThan(1);
    }
    const facility = document.sections.find(section => section.title === 'Facility Actual') as TableSection;
    expect(facility.headers[0]).toBe('Facility');
    expect(facility.headers).not.toContain('State');
    expect(facility.rows[0]).toHaveLength(facility.headers.length);
    expect(document.sections.some(section => section.title === 'Facility Savings' || section.title === 'Facility Contribution')).toBe(false);
    expect(document.sections.indexOf(document.sections.find(section => section.title === 'Facility Adjusted baseline use')!))
      .toBeLessThan(document.sections.findIndex(section => section.title === 'Savings by facility and year (%)'));
    for (const metric of ['Actual', 'Adjusted baseline use', 'Savings', 'Contribution']) {
      const group = document.sections.find(section => section.title === `Group ${metric}`) as TableSection;
      expect(group.headers.slice(0, 2)).toEqual(['Name', 'Utility']);
      expect(group.repeatLeadingColumns).toBe(2);
      expect(group.rows[0].slice(0, 2)).toEqual(['Plant A', 'Main meters']);
      expect(group.rows.every(row => row.length === group.headers.length)).toBe(true);
      expect(group.rows.at(-1)!.slice(0, 2)).toEqual(['Totals', '']);
      if (metric === 'Savings' || metric === 'Contribution') {
        expect(group.headers.at(-1)).toContain('(pp)');
        expect(group.rows[0].at(-1)).toContain('pp');
      }
    }
    expect(JSON.stringify(document)).toContain(category === 'energy' ? 'MMBtu' : 'kgal');
    expect(document.sections.some(section => section.title === 'Savings Breakdown by Facility')).toBe(true);
    expect(document.sections.some(section => section.title?.startsWith('Ranked Group Contribution'))).toBe(true);
    const groupRankings = document.sections.findIndex(section => section.title?.includes('Performing Groups'));
    const groupBreakdown = document.sections.findIndex(section => section.title?.startsWith('Savings Breakdown by Group'));
    const groupRanked = document.sections.findIndex(section => section.title?.startsWith('Ranked Group Contribution'));
    const groupActual = document.sections.findIndex(section => section.title === 'Group Actual');
    const groupContribution = document.sections.findIndex(section => section.title === 'Group Contribution');
    const groupSavingsTrend = document.sections.findIndex(section => section.title === 'Savings By Group');
    const groupContributionTrend = document.sections.findIndex(section => section.title === 'Contribution By Group');
    expect(groupRankings).toBeGreaterThan(-1);
    expect(groupBreakdown).toBeGreaterThan(groupRankings);
    expect(groupActual).toBeGreaterThan(groupRanked);
    expect(groupContribution).toBeGreaterThan(groupActual);
    expect(groupSavingsTrend).toBeGreaterThan(groupContribution);
    expect(groupContributionTrend).toBeGreaterThan(groupSavingsTrend);
    expect(document.sections.some(section => section.title?.startsWith('Plant A -'))).toBe(false);
    expect(document.sections.filter(section => section.type === 'chart').every(section => section.pageBreakBefore)).toBe(true);
    for (const scope of ['Utility', 'Facility', 'Group']) {
      const entries = document.sections.filter(section => section.type === 'table' && section.tocInclude && section.tocLabel === `${scope} Performance Details`);
      expect(entries).toHaveLength(1);
      expect(entries[0].title).toBe(`${scope} Actual`);
      expect(document.sections.some(section => section.tocInclude && ['Actual', 'Adjusted baseline use', 'Savings', 'Contribution'].some(metric => section.tocLabel === `${scope} ${metric}`))).toBe(false);
    }
    expect(snapshot).toEqual(before);
  });
  it.each(['tables', 'charts'] as const)('honors the %s preset and included content flags', preset => {
    const fixture = performanceExportFixture(), settings = { ...fixture.settings, ...performanceContentPresetChanges(preset) };
    const document = performancePdfDocument({ ...fixture.snapshot, overview: undefined, heatmap: settings.includeFacilityHeatmap,
      sections: performanceDocumentSections(fixture.result, { ...fixture.report.performanceReportSetup, ...settings }, fixture.context) });
    expect(document.sections.some(section => section.type === 'chart')).toBe(preset === 'charts');
    expect(document.sections.some(section => section.type === 'table')).toBe(preset === 'tables');
  });
  it('paginates all ranked facilities and waterfalls without losing cumulative positions or changing scales', () => {
    const fixture = performanceExportFixture(), result = performanceSummaryResult(Array.from({ length: 27 }, (_, index) => index % 4 ? .4 : -.1));
    const overview = performanceOverview(result, [], fixture.context);
    const document = performancePdfDocument({ ...fixture.snapshot, sections: [], count: 5, overview });
    const ranked = document.sections.filter(section => section.type === 'chart' && section.title?.startsWith('Ranked Facility')) as PerformancePdfChart[];
    expect(ranked).toHaveLength(6);
    expect(ranked.map(section => (section.option.yAxis as { data: string[] }).data).flat()).toHaveLength(27);
    expect(new Set(ranked.map(section => JSON.stringify(section.option.xAxis))).size).toBe(1);
    const waterfall = document.sections.filter(section => section.type === 'chart' && section.title?.startsWith('Savings Breakdown')) as PerformancePdfChart[];
    expect(waterfall).toHaveLength(3);
    expect(new Set(waterfall.map(section => JSON.stringify(section.option.xAxis))).size).toBe(1);
    expect(ranked.filter(section => section.tocInclude).map(section => section.tocLabel)).toEqual(['Ranked Facility Contributions']);
    expect(waterfall.filter(section => section.tocInclude).map(section => section.tocLabel)).toEqual(['Savings Breakdown by Facility']);
  });
  it('exports independently selected tables and only the selected heatmap metric', () => {
    const fixture = performanceExportFixture(), settings = { ...fixture.settings, ...performanceContentPresetChanges('tables'),
      includeFacilityRankings: false, includeGroupRankings: false,
      includeFacilityActualTable: false, includeFacilityAdjustedTable: true,
      includeUtilityActualTable: false, includeUtilityAdjustedTable: false, includeUtilitySavingsTable: true, includeUtilityContributionTable: false,
      includeGroupActualTable: false, includeGroupAdjustedTable: false, includeGroupSavingsTable: false, includeGroupContributionTable: true,
      includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: true };
    const document = performancePdfDocument({ ...fixture.snapshot, overview: undefined, heatmap: true,
      sections: performanceDocumentSections(fixture.result, { ...fixture.report.performanceReportSetup, ...settings }, fixture.context) });
    expect(document.sections.filter(section => section.type === 'table').map(section => section.title))
      .toEqual(['Facility Adjusted baseline use', 'Utility Savings', 'Group Contribution']);
    expect(document.sections.filter(section => section.type === 'chart').map(section => section.title))
      .toEqual(['Contribution by facility and year (pp)']);
    const savings = document.sections.find(section => section.title === 'Utility Savings') as TableSection;
    const contribution = document.sections.find(section => section.title === 'Group Contribution') as TableSection;
    expect(savings.headers.at(-1)).toContain('Change in Savings');
    expect(contribution.headers.at(-1)).toContain('Change in Contribution');
  });
  it('links each details outline entry to the first included metric table', () => {
    const fixture = performanceExportFixture(), settings = { ...fixture.settings, ...performanceContentPresetChanges('tables'),
      includeUtilityActualTable: false, includeGroupActualTable: false };
    const document = performancePdfDocument({ ...fixture.snapshot, overview: undefined, heatmap: false,
      sections: performanceDocumentSections(fixture.result, { ...fixture.report.performanceReportSetup, ...settings }, fixture.context) });
    for (const scope of ['Utility', 'Facility', 'Group']) {
      const entry = document.sections.find(section => section.tocInclude && section.tocLabel === `${scope} Performance Details`)!;
      expect(entry.title).toBe(`${scope} ${scope === 'Facility' ? 'Actual' : 'Adjusted baseline use'}`);
      expect(document.sections.some(section => section.title === `${scope} Actual`)).toBe(scope === 'Facility');
    }
  });
  it('exports corporate annual changes in the heatmap and group tables', () => {
    const fixture = performanceExportFixture(), result = { ...fixture.result,
      facilityTotals: fixture.result.facilityTotals.map(total => ({ ...total, changeInSavings: 2.29, changeInContribution: 2.29 })) };
    const document = performancePdfDocument({ ...fixture.snapshot,
      sections: performanceDocumentSections(result, { ...fixture.report.performanceReportSetup, ...fixture.settings }, fixture.context) });
    for (const [scope, unit] of [['Group', 'pp']] as const) for (const metric of ['Savings', 'Contribution']) {
      const table = document.sections.find(section => section.type === 'table' && section.title === `${scope} ${metric}`) as TableSection;
      expect(table.rows.at(-1)!.at(-1)).toBe(`2.29 ${unit}`);
    }
    const heatmap = document.sections.find(section => section.title === 'Savings by facility and year (%)') as PerformancePdfChart;
    expect((heatmap.option.series as { data: { value: number[] }[] }[]).at(-1)!.data.at(-1)!.value.at(-1)).toBe(2.29);
  });
  it('bounds heatmap panels across facilities and years while retaining one common color scale and all values', () => {
    const fixture = performanceExportFixture(), original = fixture.snapshot.sections.find(section => section.id === 'facility')!;
    const input = facilityExplorerFixture(27), years = Array.from({ length: 23 }, (_, index) => 2001 + index);
    const explorer = { ...input, metrics: [...input.metrics], reportYear: 2023,
      annualTotals: years.map(year => ({ ...original.facilityExplorer!.annualTotals[0], year, savings: year - 2000, contribution: year - 2000,
        changeInSavings: 2.29, changeInContribution: -.5 })),
      rows: input.rows.map(row => ({ ...row, annualData: years.map(year => ({ ...row.annualData[0], year,
        changeInSavings: year === 2023 ? 2.29 : 99, changeInContribution: year === 2023 ? -.5 : 99 })) })) };
    const document = performancePdfDocument({ ...fixture.snapshot, overview: undefined,
      sections: [{ ...original, showTable: false, charts: [], rankings: [], facilityExplorer: explorer }] });
    const panels = document.sections.filter(section => section.type === 'chart') as PerformancePdfChart[];
    expect(panels).toHaveLength(18);
    for (const metric of ['Savings', 'Contribution']) {
      const selected = panels.filter(panel => panel.title!.startsWith(metric));
      expect(new Set(selected.map(panel => JSON.stringify((panel.option.visualMap as unknown[])[0]))).size).toBe(1);
      expect(selected.reduce((sum, panel) => sum + ((panel.option.series as { data: unknown[] }[])[0].data.length), 0)).toBe(27 * 23);
      expect(selected.filter(panel => (panel.option.series as unknown[]).length === 4)).toHaveLength(3);
      const changePanels = selected.filter(panel => (panel.option.series as unknown[]).length === 4);
      expect(changePanels.reduce((sum, panel) => sum + (panel.option.series as { data: unknown[] }[])[2].data.length, 0)).toBe(27);
      for (const panel of changePanels) {
        expect(panel.option.xAxis).toMatchObject({ data: [...Array.from({ length: 10 }, (_, index) => String(2023 - index)), '2023 annual change (pp)'] });
        expect((panel.option.series as { data: { value: number[] }[] }[])[2].data[0].value).toEqual([10, 0, metric === 'Savings' ? 2.29 : -.5]);
      }
      for (const panel of selected) {
        const axes = panel.option.yAxis as { data: string[] }, xAxis = panel.option.xAxis as { data: string[] };
        expect(axes.data.at(-1)).toBe('Totals');
        const totals = (panel.option.series as { name: string; data: { value: number[] }[] }[]).at(-1)!;
        expect(totals.name).toBe('Totals');
        expect(totals.data.map(point => point.value)).toEqual(xAxis.data.map((label, index) => [index, axes.data.length - 1,
          label.includes('annual change') ? metric === 'Savings' ? 2.29 : -.5 : Number(label) - 2000]));
      }
      expect(selected.flatMap(panel => ((panel.option.xAxis as { data: string[] }).data).filter(label => !label.includes('annual change'))).slice(0, 23))
        .toEqual([...years].reverse().map(String));
    }
    expect(panels.every(panel => panel.height <= 650)).toBe(true);
    expect(panels.filter(panel => panel.tocInclude).map(panel => panel.tocLabel))
      .toEqual(['Savings by facility and year (%)', 'Contribution by facility and year (pp)']);
  });
  it('keeps missing-value and zero-count notices and does not fabricate graphs', () => {
    const fixture = performanceExportFixture();
    let document = performancePdfDocument({ ...fixture.snapshot, sections: [], count: 0 });
    expect(document.sections.some(section => section.type === 'chart' && section.title?.startsWith('Ranked'))).toBe(false);
    expect(document.sections.some(section => section.type === 'text' && section.content.includes('count is set to 0'))).toBe(true);
    document = performancePdfDocument({ ...fixture.snapshot, sections: [], overview: { ...fixture.snapshot.overview!, steps: [], waterfallMessage: 'Unavailable values' } });
    expect(document.sections.some(section => section.type === 'chart')).toBe(false);
    expect(document.sections.some(section => section.type === 'text' && section.content === 'Unavailable values')).toBe(true);
  });
});
