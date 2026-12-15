import { analysisReportFixture, regressionAnalysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { AccountSavingsReport } from './accountSavingsReport';
import { calculateAccountSavings } from './account-savings-calculation';

describe('account savings calculation', () => {
  it.each(['energy', 'water'] as const)('preserves legacy %s values for full and partial periods without mutating inputs', category => {
    const snapshot = analysisReportFixture(category);
    Object.assign(snapshot.account, { isSingleFacilityCompany: false });
    const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis'), before = structuredClone(inputs);
    for (const endMonth of [0, 5, 11]) {
      const period = { endMonth, endYear: 2023 };
      const legacy = new AccountSavingsReport(period, structuredClone(inputs.analysis), [...structuredClone(inputs.predictorData)], structuredClone(inputs.account),
        [...structuredClone(inputs.facilities)], [...structuredClone(inputs.facilityAnalyses)], [...structuredClone(inputs.meters)], [...structuredClone(inputs.meterData)], [...structuredClone(inputs.predictors)]);
      const result = calculateAccountSavings({ inputs, period });
      expect(result.total.annual).toEqual(legacy.annualAnalysisSummaries);
      expect(result.total.monthly).toEqual(legacy.monthlyAnalysisSummaryData);
      expect(result.performance).toEqual({ reportYear: legacy.performanceReport.reportYear, annualFacilityData: legacy.performanceReport.annualFacilityData, facilityTotals: legacy.performanceReport.facilityTotals });
      expect(result.facilities[0].summary.annual).toEqual(legacy.facilitySummaries[0].annualAnalysisSummaries);
      expect(result.total.monthly.at(-1)?.date).toEqual(new Date(2023, endMonth, 1));
      expect(result.total.annual.some(row => row.year === 2023)).toBe(endMonth === 11);
      expect(result.total.monthly[0].energyUse).toBeCloseTo(100.25);
      expect(result.total.monthly.at(-1)?.energyUse).toBeCloseTo(80.125);
      expect(result.total.latestMonth).toEqual(result.total.monthly.at(-1));
    }
    expect(inputs).toEqual(before);
  });
  it.each([-1, 12, 1.5, NaN])('rejects invalid end month %s', endMonth => {
    const snapshot = analysisReportFixture(); Object.assign(snapshot.account, { isSingleFacilityCompany: false });
    expect(() => calculateAccountSavings({ inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth, endYear: 2023 } })).toThrow('reporting period');
  });
  it('bounds calculation years by history and retains displayed predictor data', () => {
    const snapshot = regressionAnalysisReportFixture(); Object.assign(snapshot.account, { isSingleFacilityCompany: false });
    const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis');
    const result = calculateAccountSavings({ inputs, period: { endMonth: 5, endYear: 2023 } });
    expect(result.facilities[0].summary.latestMonth?.predictorUsage).toHaveLength(2);
    expect(() => calculateAccountSavings({ inputs, period: { endMonth: 11, endYear: 9999 } })).toThrow('available meter history');
  });
  it.each([false, true])('preserves fiscal periods and nested banking with fiscal year ending=%s', fiscalYearCalendarEnd => {
    const source = analysisReportFixture();
    const original = source.facilityAnalyses[0];
    const prior = { ...structuredClone(original), guid: 'banked-source' };
    const middle = { ...structuredClone(original), guid: 'middle', hasBanking: true, bankedAnalysisItemId: prior.guid };
    Object.assign(middle.groups[0], { applyBanking: true, bankedAnalysisYear: 2023, newBaselineYear: 2024 });
    const current = { ...structuredClone(middle), guid: original.guid, bankedAnalysisItemId: middle.guid };
    Object.assign(current.groups[0], { applyBanking: true, bankedAnalysisYear: 2024, newBaselineYear: 2025 });
    const calendar = { fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd };
    const snapshot = { ...source, account: { ...source.account, ...calendar, isSingleFacilityCompany: false },
      facilities: source.facilities.map(item => ({ ...item, ...calendar })), facilityAnalyses: [current, middle, prior] };
    const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis');
    expect(inputs.facilityAnalyses.map(item => item.guid)).toEqual(['facility-analysis', 'middle', 'banked-source']);
    const period = { endMonth: 5, endYear: 2024 };
    const legacy = new AccountSavingsReport(period, inputs.analysis, [...inputs.predictorData], inputs.account,
      [...inputs.facilities], [...inputs.facilityAnalyses], [...inputs.meters], [...inputs.meterData], [...inputs.predictors]);
    const result = calculateAccountSavings({ inputs, period });
    expect(result.total.monthly).toEqual(legacy.monthlyAnalysisSummaryData);
    expect(result.facilities[0].summary.annual).toEqual(legacy.facilitySummaries[0].annualAnalysisSummaries);
    expect(result.total.monthly.length).toBeGreaterThan(0);
    expect(result.total.monthly.every(row => new Date(row.date) < new Date(2024, 6, 1))).toBe(true);
  });
  it('keeps zero consumption finite and handles an omitted facility selection', () => {
    const source = analysisReportFixture('water');
    const snapshot = { ...source, account: { ...source.account, isSingleFacilityCompany: false },
      meterData: source.meterData.map(row => ({ ...row, totalVolume: 0, totalEnergyUse: 0 })),
      accountAnalyses: source.accountAnalyses.map(item => ({ ...item, facilityAnalysisItems: [...item.facilityAnalysisItems, { facilityId: 'skipped', analysisItemId: 'skip' }] })) };
    const result = calculateAccountSavings({ inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 11, endYear: 2023 } });
    expect(result.facilities).toHaveLength(1);
    expect(result.total.monthly.every(row => row.energyUse === 0)).toBe(true);
  });

});
