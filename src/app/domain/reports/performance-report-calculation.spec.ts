import { buildAnalysisReportInputs } from './analysis-report-inputs';
import { calculateAnalysisDataChecks } from './analysis-data-checks';
import { calculatePerformanceReport, performanceReportYears } from './performance-report-calculation';
import { analysisReportFixture, regressionAnalysisReportFixture } from './testing/analysis-report-fixtures';
import { PerformanceReport } from '@domain/calculations/performance-report-calculations/performanceReport';

describe('Performance report calculation adapter', () => {
  it.each(['energy', 'water'] as const)('preserves annual %s values and full precision without mutating inputs', category => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(category), 'account-analysis'), before = structuredClone(inputs);
    const result = calculatePerformanceReport(inputs, 2024);
    expect(result.facilityTotals.map(item => item.year)).toEqual([2022, 2023, 2024]);
    const total = result.facilityTotals[1];
    expect(total.actual).toBeCloseTo(80.125 * 12, 8);
    expect(total.adjusted).toBeCloseTo(100.25 * 12, 8);
    expect(total.savings).toBeCloseTo((100.25 - 80.125) / 100.25 * 100, 8);
    expect(result.annualFacilityData[0].annualData[1].contribution).toBeCloseTo(total.savings, 8);
    expect(inputs).toEqual(before);
    expect(result).not.toHaveProperty('annualFacilityAnalysisSummaries');
  });
  it('permits baseline-only Performance and checks without relaxing normal account review', () => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(performanceReportYears(inputs, 2022)).toEqual([2022]);
    expect(calculatePerformanceReport(inputs, 2022).facilityTotals).toHaveLength(1);
    expect(calculateAnalysisDataChecks(inputs, 2022, 'performance').hasBlockingErrors).toBe(false);
    expect(() => calculateAnalysisDataChecks(inputs, 2022)).toThrow('reporting periods');
  });
  it('allows a boundary year without extending the trend beyond the meter history limit', () => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(performanceReportYears(inputs, 2025)).toEqual([2022, 2023, 2024, 2025]);
    const earlyBaseline = { ...inputs, analysis: { ...inputs.analysis, baselineYear: 2021 } };
    expect(performanceReportYears(earlyBaseline, 2024)).toEqual([2021, 2022, 2023, 2024]);
    expect(() => performanceReportYears(earlyBaseline, 2025)).toThrow('outside the available meter history');
  });
  it.each([2021, 2023.5, 10000, Number.NaN, -1])('rejects invalid or unbounded year %s', year => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(() => calculatePerformanceReport(inputs, year)).toThrow();
  });
  it('retains legacy fiscal/regression results and adjusted-baseline annual changes', () => {
    const original = regressionAnalysisReportFixture();
    const snapshot = { ...original, account: { ...original.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6 },
      facilities: original.facilities.map(item => ({ ...item, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6 })) };
    const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis');
    const legacyInputs = structuredClone(inputs);
    const legacy = new PerformanceReport(2022, 2024, legacyInputs.analysis, [...legacyInputs.predictorData], legacyInputs.account,
      [...legacyInputs.facilities], [...legacyInputs.facilityAnalyses], [...legacyInputs.meters], [...legacyInputs.meterData], [...legacyInputs.predictors]);
    const result = calculatePerformanceReport(inputs, 2024);
    expect(result.facilityTotals).toEqual(legacy.facilityTotals);
    expect(result.annualGroupData).toEqual(legacy.annualGroupData);
    expect(result.annualUtilityData).toEqual(legacy.annualUtilityData);
  });
  it('preserves zero and missing-year calculation semantics', () => {
    const original = analysisReportFixture();
    const snapshot = { ...original, meterData: original.meterData.filter(reading => reading.year !== 2023).map(reading => ({ ...reading, totalEnergyUse: 0 })) };
    const result = calculatePerformanceReport(buildAnalysisReportInputs(snapshot, 'account-analysis'), 2024);
    expect(result.annualFacilityData[0].annualData.map(item => item.actual)).toEqual([0, 0, 0]);
    expect(result.annualFacilityData[0].annualData.every(item => Number.isFinite(item.changeInAdjustedBaseline))).toBe(true);
  });
  it('carries transitive banking inputs through the legacy calculation without mutation', () => {
    const snapshot = analysisReportFixture();
    const current = { ...snapshot.facilityAnalyses[0], hasBanking: true, bankedAnalysisItemId: 'banked' };
    const banked = { ...snapshot.facilityAnalyses[0], guid: 'banked', hasBanking: false };
    const inputs = buildAnalysisReportInputs({ ...snapshot, facilityAnalyses: [current, banked] }, 'account-analysis');
    const before = structuredClone(inputs), detached = structuredClone(inputs);
    const expected = new PerformanceReport(2022, 2024, detached.analysis, [...detached.predictorData], detached.account,
      [...detached.facilities], [...detached.facilityAnalyses], [...detached.meters], [...detached.meterData], [...detached.predictors]);
    expect(calculatePerformanceReport(inputs, 2024).facilityTotals).toEqual(expected.facilityTotals);
    expect(inputs).toEqual(before);
  });
});
