import { assertAnalysisReportYears, buildAnalysisReportInputs, reportYears } from './analysis-report-inputs';
import { calculateAnalysisDataChecks } from './analysis-data-checks';
import { calculateBetterPlantsReport } from './better-plants-report-calculation';
import { BetterPlantsReportClass } from '@domain/calculations/better-plants-calculations/betterPlantsReportClass';
import { analysisReportFixture, regressionAnalysisReportFixture } from './testing/analysis-report-fixtures';

describe('analysis report inputs and calculations', () => {
  it('keeps additional facility meters and rejects foreign or missing linked analyses', () => {
    const snapshot = analysisReportFixture();
    const additional = { ...snapshot.meters[0], guid: 'additional', groupId: 'other-group' };
    expect(buildAnalysisReportInputs({ ...snapshot, meters: [...snapshot.meters, additional] }, 'account-analysis').meters).toHaveLength(2);
    expect(() => buildAnalysisReportInputs({ ...snapshot, facilityAnalyses: [{ ...snapshot.facilityAnalyses[0], accountId: 'foreign' }] }, 'account-analysis')).toThrow('unavailable');
  });
  it('retains banking dependencies and rejects cycles or missing sources', () => {
    const snapshot = analysisReportFixture();
    const item = { ...snapshot.facilityAnalyses[0], hasBanking: true, bankedAnalysisItemId: 'source' };
    const source = { ...item, guid: 'source', hasBanking: false };
    expect(buildAnalysisReportInputs({ ...snapshot, facilityAnalyses: [item, source] }, 'account-analysis').facilityAnalyses.map(value => value.guid)).toEqual(['facility-analysis', 'source']);
    expect(() => buildAnalysisReportInputs({ ...snapshot, facilityAnalyses: [item] }, 'account-analysis')).toThrow('banked analysis');
    expect(() => buildAnalysisReportInputs({ ...snapshot, facilityAnalyses: [item, { ...source, hasBanking: true, bankedAnalysisItemId: item.guid }] }, 'account-analysis')).toThrow('cycle');
  });
  it('resolves the facility as review owner only for a current hidden pair', () => {
    const snapshot = analysisReportFixture();
    const single = { ...snapshot, account: { ...snapshot.account, isSingleFacilityCompany: true } };
    expect(buildAnalysisReportInputs(single, 'account-analysis').owner).toEqual({ scope: 'facility', facilityGuid: 'facility', analysisGuid: 'facility-analysis' });
    expect(() => buildAnalysisReportInputs({ ...single, accountAnalyses: [{ ...single.accountAnalyses[0], baselineYear: 2021 }] }, 'account-analysis')).toThrow('Refresh');
  });
  it('returns newest first, excludes baseline, and rejects invalid year ranges', () => {
    expect(reportYears(2022, 2024, true)).toEqual([2024, 2023]);
    expect(reportYears(2022, 2024, false)).toEqual([2024]);
    for (const year of [2022, 2021, NaN, Infinity, 2023.5]) expect(() => reportYears(2022, year, true)).toThrow('after');
  });
  it.each(['energy', 'water'] as const)('matches existing %s summaries with full precision and does not mutate inputs', category => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(category), 'account-analysis');
    const before = structuredClone(inputs);
    const result = calculateBetterPlantsReport(inputs, [2023]);
    const expected = new BetterPlantsReportClass(2022, 2023, inputs.analysis, [...inputs.predictorData], inputs.account,
      [...inputs.facilities], [...inputs.facilityAnalyses], [...inputs.meters], [...inputs.meterData], [...inputs.predictors]).getBetterPlantsSummary();
    expect(result).toEqual([expected]);
    expect(inputs).toEqual(before);
    expect(calculateAnalysisDataChecks(inputs, 2023)).toMatchObject({ reportYear: 2023, hasBlockingErrors: false, groups: [{ critical: [] }] });
  });
  it.each(['energy', 'water'] as const)('preserves every %s report page with different facility calendars, units, and baseline years', category => {
    const snapshot = category === 'energy' ? regressionAnalysisReportFixture() : analysisReportFixture('water');
    const facility = { ...snapshot.facilities[0], guid: 'new-plant', fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 9, fiscalYearCalendarEnd: true };
    const facilityAnalysis = { ...snapshot.facilityAnalyses[0], guid: 'new-analysis', facilityId: facility.guid, baselineYear: 2024,
      energyIsSource: false, energyUnit: 'kWh', waterUnit: 'gal', groups: [{
        ...snapshot.facilityAnalyses[0].groups[0], idbGroupId: 'new-group', analysisType: 'absoluteEnergyConsumption' as const, predictorVariables: []
      }] };
    const meter = { ...snapshot.meters[0], guid: 'new-meter', facilityId: facility.guid, groupId: 'new-group', siteToSource: 2 };
    const additionalIntake = { ...snapshot.meters[0], guid: 'additional-meter', groupId: 'additional-group' };
    const accountAnalysis = snapshot.accountAnalyses[0];
    const inputs = buildAnalysisReportInputs({
      ...snapshot, facilities: [...snapshot.facilities, facility], facilityAnalyses: [...snapshot.facilityAnalyses, facilityAnalysis],
      meters: [...snapshot.meters, meter, ...(category === 'water' ? [additionalIntake] : [])],
      meterData: [...snapshot.meterData, ...snapshot.meterData.slice(21).map(reading => ({
        ...reading, guid: `new-${reading.guid}`, meterId: meter.guid, facilityId: facility.guid
      })), ...(category === 'water' ? snapshot.meterData.map(reading => ({
        ...reading, guid: `additional-${reading.guid}`, meterId: additionalIntake.guid
      })) : [])],
      accountAnalyses: [{ ...accountAnalysis, facilityAnalysisItems: [...accountAnalysis.facilityAnalysisItems,
        { facilityId: facility.guid, analysisItemId: facilityAnalysis.guid }] }]
    }, accountAnalysis.guid);
    if (category === 'water') {
      inputs.facilityAnalyses[0].groups.push({
        ...inputs.facilityAnalyses[0].groups[0], idbGroupId: 'additional-group', analysisType: 'skipAnalysis'
      });
    }
    const uncached = structuredClone(inputs);
    const before = structuredClone(inputs);
    const years = reportYears(2022, 2024, true);
    const expected = years.map(year => new BetterPlantsReportClass(2022, year, uncached.analysis,
      [...uncached.predictorData], uncached.account, [...uncached.facilities], [...uncached.facilityAnalyses],
      [...uncached.meters], [...uncached.meterData], [...uncached.predictors]).getBetterPlantsSummary());

    const results = calculateBetterPlantsReport(inputs, years);
    expect(results).toEqual(expected);
    expect(results.map(result => result.reportYear)).toEqual([2024, 2023]);
    if (category === 'water') {
      expect(results[0].baselineYearWaterResults.additionalWaterUtility.use).toBe(1203);
      expect(results[0].reportYearWaterResults.totalWaterIntake).toBeGreaterThan(results[1].reportYearWaterResults.totalWaterIntake);
      expect(results[0].baselineYearWaterResults.waterUtility).not.toBe(results[1].baselineYearWaterResults.waterUtility);
    } else {
      expect(results[0].reportYearEnergyResults.totalEnergyUse).toBeGreaterThan(results[1].reportYearEnergyResults.totalEnergyUse);
    }
    expect(calculateBetterPlantsReport(inputs, [2023])).toEqual([results[1]]);
    expect(inputs).toEqual(before);
  });
  it('reports an unselected generated model as a blocking finding without crashing', () => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    inputs.facilityAnalyses[0].groups[0].analysisType = 'regression';
    expect(calculateAnalysisDataChecks(inputs, 2023)).toMatchObject({ hasBlockingErrors: true, groups: [{ critical: ['Select an available regression model in the analysis.'] }] });
  });
  it('bounds all-year work by actual meter history before starting calculation', () => {
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(() => assertAnalysisReportYears(inputs, [9999])).toThrow('available meter history');
    expect(() => assertAnalysisReportYears({ ...inputs, analysis: { ...inputs.analysis, baselineYear: 1800 } }, [2023])).toThrow('available meter history');
    expect(() => assertAnalysisReportYears(inputs, [2024, 2023])).not.toThrow();
  });

});
