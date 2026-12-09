import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { getNeededUnits, getFiscalYear } from '@domain/calculations/shared-calculations/calanderizationFunctions';
import { FacilitySavingsReport } from './facilitySavingsReport';
import { calculateFacilitySavings, FacilitySavingsRequest } from './facility-savings-calculation';

describe('facility Savings calculation', () => {
  it.each([false, true])('matches facility consumption to its only group with nested banking=%s', nested => {
    const snapshot = analysisReportFixture();
    const facility = { ...snapshot.facilities[0], fiscalYear: nested ? 'calendarYear' as const : 'nonCalendarYear' as const,
      fiscalYearMonth: 9, fiscalYearCalendarEnd: false };
    const original = structuredClone(snapshot.facilityAnalyses[0]);
    const middle = { ...structuredClone(original), guid: 'middle', hasBanking: true, bankedAnalysisItemId: original.guid };
    Object.assign(middle.groups[0], { applyBanking: true, bankedAnalysisYear: 2023, newBaselineYear: 2024 });
    const analysis = nested ? { ...structuredClone(middle), guid: 'current', bankedAnalysisItemId: middle.guid } : middle;
    if (nested) Object.assign(analysis.groups[0], { bankedAnalysisYear: 2024, newBaselineYear: 2025 });
    const result = calculateFacilitySavings({ analysis, dependencies: [analysis, middle, original], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period: { endMonth: 11, endYear: 2024 } });
    const values = (rows: typeof result.total.monthly) => rows.map(row => [row.date, row.energyUse]);
    expect(values(result.total.monthly)).toEqual(values(result.groups[0].summary.monthly));
    expect(result.total.annual.map(row => row.energyUse)).toEqual(result.groups[0].summary.annual.map(row => row.energyUse));
    expect(result.total.annual.find(row => row.year === 2023)?.energyUse).toBeCloseTo(961.5);
    if (nested) expect(result.total.annual[0].energyUse).toBeCloseTo(1203);
  });

  it.each([
    ['energy', true, false, false, 11],
    ['energy', false, true, false, 8],
    ['energy', true, true, true, 11],
    ['water', false, false, false, 0]
  ] as const)('matches the legacy calculation for %s with source=%s, fiscal=%s, label at end=%s and month=%s',
    (category, source, fiscal, labelAtEnd, endMonth) => {
      const snapshot = analysisReportFixture(category);
      const facility = { ...snapshot.facilities[0], fiscalYear: fiscal ? 'nonCalendarYear' as const : 'calendarYear' as const,
        fiscalYearMonth: 6, fiscalYearCalendarEnd: labelAtEnd };
      const analysis = { ...snapshot.facilityAnalyses[0], energyIsSource: source };
      const meters = snapshot.meters.map(meter => ({ ...meter, siteToSource: 2 }));
      const readings = [...snapshot.meterData];
      const period = { endMonth, endYear: 2023 };
      const assessmentVersion = snapshot.account.assessmentReportVersion;
      const calendarized = getCalanderizedMeterData(meters, readings, facility, false,
        { energyIsSource: source, neededUnits: getNeededUnits(analysis) }, [], [], [facility], assessmentVersion, []);
      const legacy = new FacilitySavingsReport(analysis, facility, calendarized, [], [], { savingsReportSettings: period });
      const ready = calculateFacilitySavings({ analysis, dependencies: [analysis], facility, assessmentVersion, meters, readings,
        predictors: [], predictorData: [], period });
      expect(ready.total.annual).toEqual(legacy.annualAnalysisSummaries);
      expect(ready.total.monthly).toEqual(legacy.monthlyAnalysisSummaryData);
      expect(ready.total.latestMonth).toEqual(ready.total.monthly.at(-1));
      expect(ready.groups[0].summary.monthly).toEqual(legacy.groupSummaries[0].monthlyAnalysisSummaryData);
      expect(ready.total.annual.some(row => row.year === 2023)).toBe(endMonth === 11);
      expect(ready.total.monthly.every(row => endMonth === 11
        ? getFiscalYear(row.date, facility) <= 2023 : row.date < new Date(2023, endMonth + 1))).toBe(true);
    });

  it('passes the linked banking analysis through to the existing group calculator', () => {
    const snapshot = analysisReportFixture();
    const original = snapshot.facilityAnalyses[0];
    const prior = { ...structuredClone(original), guid: 'banked-source', baselineYear: 2022 };
    const analysis = { ...structuredClone(original), baselineYear: 2023, hasBanking: true, bankedAnalysisItemId: prior.guid };
    Object.assign(analysis.groups[0], { applyBanking: true, bankedAnalysisYear: 2022, newBaselineYear: 2023 });

    const request: FacilitySavingsRequest = { analysis, dependencies: [analysis, prior], facility: snapshot.facilities[0],
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period: { endMonth: 11, endYear: 2024 } };
    const result = calculateFacilitySavings(request);
    expect(result.groups[0].summary.monthly.some(row => row.isBanked)).toBe(true);
    expect(result.groups[0].summary.latestMonth?.date).toEqual(new Date(2024, 11, 1));
  });

  it.each([
    [2022, 11, 12, 12, 2022],
    [2023, 5, 18, 18, 2022],
    [2023, 11, 24, 24, 2023],
    [2024, 11, 36, 24, 2024]
  ])('clips Savings through year %i and month %i to %i rows, with %i banked rows',
    (endYear, endMonth, expectedMonths, expectedBankedMonths, lastAnnualYear) => {
      const snapshot = analysisReportFixture();
      const original = snapshot.facilityAnalyses[0];
      const prior = { ...structuredClone(original), guid: 'banked-source' };
      const analysis = { ...structuredClone(original), hasBanking: true, bankedAnalysisItemId: prior.guid };
      Object.assign(analysis.groups[0], { applyBanking: true, bankedAnalysisYear: 2023, newBaselineYear: 2024 });

      const result = calculateFacilitySavings({ analysis, dependencies: [analysis, prior], facility: snapshot.facilities[0],
        assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
        predictors: [], predictorData: [], period: { endMonth, endYear } });
      const group = result.groups[0].summary;
      expect(result.total.monthly).toHaveLength(expectedMonths);
      expect(group.monthly.map(row => [row.date, row.energyUse])).toEqual(result.total.monthly.map(row => [row.date, row.energyUse]));
      expect(group.monthly.filter(row => row.isBanked)).toHaveLength(expectedBankedMonths);
      expect(group.latestMonth?.date).toEqual(new Date(endYear, endMonth, 1));
      expect(group.annual.at(-1)?.year).toBe(lastAnnualYear);
    });
});
