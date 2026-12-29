import { accountReportSnapshot } from '../testing/account-report-test-fixtures';
import { performanceSummaryResult } from './testing/performance-summary-fixture';
import { effectivePerformanceSetup, performanceFacilityIds, performancePerformerLimit } from './performance-performers';

describe('Performance performer limits', () => {
  it.each([0, 1, 3, 10, 18])('caps %s included facilities at ten while preserving the preference and results', count => {
    const result = performanceSummaryResult(Array(count).fill(.1)), before = structuredClone(result);
    const settings = { numberOfTopPerformers: 5, includeOverview: false };
    expect(performancePerformerLimit(count)).toBe(Math.min(10, count));
    expect(effectivePerformanceSetup(settings, result)).toEqual({ ...settings, numberOfTopPerformers: Math.min(5, count) });
    expect(effectivePerformanceSetup({ numberOfTopPerformers: 10 }, result).numberOfTopPerformers).toBe(Math.min(10, count));
    expect(effectivePerformanceSetup({ numberOfTopPerformers: 0 }, result).numberOfTopPerformers).toBe(0);
    expect(settings.numberOfTopPerformers).toBe(5); expect(result).toEqual(before);
  });

  it('counts only distinct owned facilities with available selected analyses of the matching category', () => {
    const snapshot = accountReportSnapshot(), analysis = snapshot.accountAnalyses[0];
    const facility = snapshot.facilities[0], selected = snapshot.facilityAnalyses[0], link = analysis.facilityAnalysisItems[0];
    const other = { ...facility, guid: 'other-facility' };
    const foreign = { ...facility, guid: 'foreign-facility', accountId: 'other-account' };
    const wrongCategory = { ...selected, guid: 'water-analysis', facilityId: other.guid, analysisCategory: 'water' as const };
    const foreignAnalysis = { ...selected, guid: 'foreign-analysis', facilityId: foreign.guid, accountId: foreign.accountId };
    const links = [link, link, { facilityId: other.guid, analysisItemId: 'skip' },
      { facilityId: other.guid, analysisItemId: undefined }, { facilityId: other.guid, analysisItemId: 'missing' },
      { facilityId: other.guid, analysisItemId: selected.guid },
      { facilityId: other.guid, analysisItemId: wrongCategory.guid },
      { facilityId: foreign.guid, analysisItemId: foreignAnalysis.guid }];
    const available = [selected, wrongCategory, foreignAnalysis];
    expect(performanceFacilityIds({ ...analysis, facilityAnalysisItems: links }, snapshot.account.guid,
      [facility, other, foreign], available).size).toBe(1);
    expect(performanceFacilityIds(undefined, snapshot.account.guid, [facility], available).size).toBe(0);
    expect(performanceFacilityIds(analysis, 'other-account', [facility], available).size).toBe(0);
    expect(performanceFacilityIds(selected, snapshot.account.guid, [facility], available).size).toBe(1);
    expect(performanceFacilityIds(selected, snapshot.account.guid, [], available).size).toBe(0);
    const result = performanceSummaryResult([1]);
    expect(effectivePerformanceSetup({ numberOfTopPerformers: 5 }, {
      annualFacilityData: [...result.annualFacilityData, ...result.annualFacilityData]
    }).numberOfTopPerformers).toBe(1);
  });
});
