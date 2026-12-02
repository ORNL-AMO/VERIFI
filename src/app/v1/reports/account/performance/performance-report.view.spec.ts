import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { performanceDraft } from './editing/performance-editor.service';
import { performanceChart, performanceChartOption, performanceColumns, performanceRankings, performanceSections, performanceTableRows, performanceValue, sortPerformanceRows, PerformanceSection } from './performance-report.view';

describe('Performance report projections', () => {
  function fixture() {
    const snapshot = analysisReportFixture(), setup = snapshot.accountReports[0].performanceReportSetup;
    const result = calculatePerformanceReport(buildAnalysisReportInputs(snapshot, 'account-analysis'), 2023);
    const section = performanceSections(result, setup, snapshot.facilities, {})[1];
    return { snapshot, setup, result, section };
  }
  it('uses factory defaults for absent legacy options while preserving false and zero', () => {
    const { snapshot, setup } = fixture();
    expect(performanceDraft()).toEqual({ ...setup, reportYear: null, analysisItemId: undefined });
    Object.assign(setup, { includeSavings: false, numberOfTopPerformers: 0 });
    expect(performanceDraft(snapshot.accountReports[0])).toMatchObject({ includeSavings: false, numberOfTopPerformers: 0 });
  });
  it('resolves current names, supports all sections and respects disabled content', () => {
    const { snapshot, result, setup } = fixture();
    setup.includeGroupPerformanceDetails = true;
    const sections = performanceSections(result, setup, [{ ...snapshot.facilities[0], name: 'Current facility' }], { group: 'Current group' });
    expect(sections.map(item => item.id)).toEqual(['utility', 'facility', 'group']);
    expect(sections[1].rows[0].name).toBe('Current facility');
    expect(sections[2].rows[0].name).toBe('Current facility (Current group)');
    expect(performanceSections(result, { ...setup, includeUtilityPerformanceDetails: false, includeFacilityPerformanceDetails: false, includeGroupPerformanceDetails: false }, [], {})).toEqual([]);
  });
  it('groups by year or metric, preserves values, sorts copies and represents unavailable values', () => {
    const { result, setup, section } = fixture();
    const years = result.facilityTotals.map(item => item.year);
    const byMetric = performanceColumns(years, setup, 'MMBtu', true);
    const byYear = performanceColumns(years, { ...setup, groupPerformanceByYear: true }, 'MMBtu', true);
    expect(byYear.map(item => item.id).sort()).toEqual(byMetric.map(item => item.id).sort());
    expect(byYear[0].group).toBe('FY 2022');
    const rows = performanceTableRows(section, byYear, result, 25);
    const before = structuredClone(rows); sortPerformanceRows(rows, '0', true); expect(rows).toEqual(before);
    expect(rows[0].cells.some(cell => cell.tone === 'positive')).toBe(true);
    expect(performanceValue(Number.NaN, 'savings')).toBe('—'); expect(performanceValue(0, 'savings')).toBe('0 %');
  });
  it('retains stable ties, overlap, missing ranking slots and adjusted-baseline ranking semantics', () => {
    const { setup, section } = fixture();
    const tied: PerformanceSection = { ...section, rows: ['First', 'Second'].map((name, index) => ({ ...section.rows[0], id: `${index}`, name,
      annualData: section.rows[0].annualData.map(item => ({ ...item, changeInAdjustedBaseline: index * 10, changeInSavings: (1 - index) * 10 })) })) };
    const rankings = performanceRankings(tied, { ...setup, numberOfTopPerformers: 3 }, 2023);
    expect(rankings[0].rows[0].high).toBe('First'); expect(rankings[0].rows[0].low).toBe('Second');
    expect(rankings[0].rows[2].high).toBeUndefined();
    expect(rankings.find(item => item.metric === 'changeInAdjustedBaseline')?.rows[0].high).toBe('Second');
    expect(performanceRankings(tied, { ...setup, includeTopPerformersTable: false }, 2023)).toEqual([]);
  });
  it('retains count-based visibility independently of ranking tables, corporate comparison and chart gaps', () => {
    const { result, setup, section } = fixture();
    const zero = performanceChart(section, result, { ...setup, numberOfTopPerformers: 0, includeTopPerformersTable: false }, 'savings');
    expect(zero.series.map(item => item.selected)).toEqual([false, true]);
    expect(zero.series[1].name).toBe('Corporate');
    const all = performanceChart(section, result, { ...setup, numberOfTopPerformers: 10 }, 'contribution');
    expect(all.series.every(item => item.selected)).toBe(true);
    const options = performanceChartOption(zero);
    expect(options.legend).toEqual(expect.arrayContaining([
      expect.objectContaining({ data: ['Plant A'], selected: { 'Plant A': false } }),
      expect.objectContaining({ data: ['Corporate'], selected: { Corporate: true } })
    ]));
    const invalid = { ...section, rows: [{ ...section.rows[0], annualData: section.rows[0].annualData.map(item => ({ ...item, savings: Number.NaN })) }] };
    expect(performanceChart(invalid, result, setup, 'savings').series[0].values).toEqual([null, null]);
  });
});
