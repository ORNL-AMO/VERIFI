import { homeGoalContext, homeGoalResult } from './home-goals';
import { accountAnalysisFixture, analysisFixture } from '../visualizations/testing/analysis-fixtures';
import { calculateAccountAnalysisResults } from '../calculations/analysis-calculations/account-analysis-results-calculation';
import { calculateFacilityAnalysisResults } from '../calculations/analysis-calculations/facility-analysis-results-calculation';
import { homeSnapshot } from '@app/v1/home/testing/home-testing';
import type { FacilityVisualizationResults } from '../visualizations/analysis/facility-analysis-source';
import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';

describe('Home goals', () => {
  it('keeps goal readiness independent from reporting selection, including wrong category and foreign owner', () => {
    let snapshot = homeSnapshot(); const owner = {kind: 'facility' as const, guid: 'facility-a'};
    const binding = {kind: 'reporting' as const, owner, category: 'energy' as const};
    snapshot.facilities[0].sustainabilityQuestions.energyReductionGoal = false;
    expect(homeGoalContext(binding, snapshot)).toMatchObject({ goal: {state: 'missing'}, resolved: {state: 'setup-required'} });
    const fixture = analysisFixture();
    const selected = {...fixture.analysis, guid: 'selected', accountId: 'account-a', facilityId: 'facility-a', analysisCategory: 'water' as const};
    snapshot = {...snapshot, facilityAnalyses: [selected], facilities: snapshot.facilities.map(f => ({...f, selectedEnergyAnalysisId: 'selected'}))};
    expect(homeGoalContext(binding, snapshot).resolved.state).toBe('missing-source');
    selected.analysisCategory = 'energy' as any; selected.facilityId = 'foreign';
    expect(homeGoalContext(binding, snapshot).resolved.state).toBe('missing-source');
  });
  it.each([0, -5, 101, 150, NaN])('keeps unsupported reduction target %s invalid', target => {
    const initial = homeSnapshot();
    const snapshot = {...initial, facilities: initial.facilities.map(f => ({...f, sustainabilityQuestions: {...f.sustainabilityQuestions,
      energyReductionGoal: true, energyReductionPercent: target, energyReductionBaselineYear: 2020, energyReductionTargetYear: 2030}}))};
    const result = homeGoalContext({kind: 'reporting', owner: {kind: 'facility', guid: 'facility-a'}, category: 'energy'}, snapshot);
    expect(result.goal.state).toBe('invalid'); expect(result.resolved.state).toBe('setup-required');
  });
  it.each([0, -12, 50])('preserves improvement %s and unbounded target attainment', improvement => {
    const fixture = analysisFixture(), calculated = calculateFacilityAnalysisResults(fixture.request);
    const value: FacilityVisualizationResults = {scope: 'facility', analysis: fixture.analysis, facility: fixture.facility, annual: [], groups: [], groupOnly: false,
      monthly: Array.from({length: 12}, (_, index) => ({...calculated.monthlyAnalysisSummaryData[0], date: new Date(2023, 4 + index, 1), rolling12MonthImprovement: improvement, missingValueWarning: false, missingPredictors: []}))};
    expect(homeGoalResult(value, 25)).toMatchObject({state: 'ready', improvement, towardTarget: improvement * 4});
    expect(homeGoalResult(value, 0)).toMatchObject({towardTarget: undefined});
    expect(homeGoalResult(value, 150)).toMatchObject({towardTarget: undefined});
    value.monthly[2].missingValueWarning = true; // Earlier contributing month, with a complete final month.
    expect(homeGoalResult(value, 25)).toMatchObject({partial: true, towardTarget: undefined});
    value.monthly.forEach(row => row.rolling12MonthImprovement = NaN);
    expect(homeGoalResult(value, 25).state).toBe('empty');
  });

  it('prefers the latest complete Home reporting window over a newer finite partial result', () => {
    const fixture = analysisFixture(), calculated = calculateFacilityAnalysisResults(fixture.request);
    const monthly = Array.from({ length: 13 }, (_, index) => ({ ...calculated.monthlyAnalysisSummaryData[0],
      date: new Date(2024, index, 1), rolling12MonthImprovement: index, rollingAdjusted: 1200,
      meterDataComplete: true, predictorDataComplete: index !== 12, missingValueWarning: index === 12, missingPredictors: [] }));
    const value: FacilityVisualizationResults = { scope: 'facility', analysis: fixture.analysis, facility: fixture.facility,
      annual: [], groups: [], groupOnly: false, monthly };
    expect(homeGoalResult(value, 25, true)).toMatchObject({ state: 'ready', through: monthly[11].date,
      horizon: monthly[12].date, improvement: 11, partial: false });
    expect(homeGoalResult(value, 25)).toMatchObject({ state: 'ready', through: monthly[12].date, partial: true });
    monthly[0].predictorDataComplete = false;
    expect(homeGoalResult(value, 25, true)).toMatchObject({ state: 'ready', through: monthly[12].date, partial: true });
  });

  it('distinguishes baseline placeholders from a calculated zero improvement', () => {
    const { request, analysis, facility, meters } = analysisFixture();
    const result = (months: number): FacilityVisualizationResults => {
      const calanderizedMeters = meters.map(meter => ({ ...meter, monthlyData: meter.monthlyData.slice(0, months)
        .map(month => ({ ...month, energyUse: 100, energyConsumption: 100 })) }));
      const calculated = calculateFacilityAnalysisResults({ ...request, calanderizedMeters });
      return { scope: 'facility', analysis, facility, annual: [], groups: [], groupOnly: false, monthly: calculated.monthlyAnalysisSummaryData };
    };
    expect(homeGoalResult(result(12), 25, true).state).toBe('empty');
    expect(homeGoalResult(result(13), 25, true)).toMatchObject({ state: 'ready', through: new Date(2021, 0, 1), improvement: 0, partial: false });
  });

  it('requires observed meter months before crediting facility progress against its goal', () => {
    const { request, analysis, facility, meters } = analysisFixture();
    const calanderizedMeters = meters.map(meter => ({ ...meter, monthlyData: meter.monthlyData.filter(month =>
      month.year !== 2022 || month.monthNumValue !== 1) }));
    const calculated = calculateFacilityAnalysisResults({ ...request, calanderizedMeters });
    const value: FacilityVisualizationResults = { scope: 'facility', analysis, facility, annual: [], groups: [], groupOnly: false,
      monthly: calculated.monthlyAnalysisSummaryData };
    expect(value.monthly.find(month => month.date.getFullYear() === 2022 && month.date.getMonth() === 1))
      .toMatchObject({ energyUse: 0, missingValueWarning: false, meterDataComplete: false });
    expect(homeGoalResult(value, 25, true)).toMatchObject({ state: 'ready', through: new Date(2022, 0, 1), horizon: new Date(2022, 2, 1),
      improvement: 20, towardTarget: 80, partial: false });
    expect(homeGoalResult(value, 25)).toMatchObject({ state: 'ready', through: new Date(2022, 2, 1), towardTarget: undefined, partial: true });
  });

  it('requires complete meter inputs from each selected facility for account reporting coverage', () => {
    const { request, analysis } = accountAnalysisFixture();
    const meterData = request.meterData.filter(reading => reading.meterId !== 'meter-0' || reading.year !== 2022 || reading.month !== 2);
    const calculated = calculateAccountAnalysisResults({ ...request, meterData });
    expect(homeGoalResult({ scope: 'account', analysis, account: request.account, selectedFacilityGuids: ['facility-a', 'facility-b'],
      annual: [], monthly: calculated.monthlyAnalysisSummaryData }, 25, true)).toMatchObject({ state: 'ready', through: new Date(2022, 0, 1),
      horizon: new Date(2022, 2, 1), improvement: 20, towardTarget: 80, partial: false });
  });

  it('excludes months that allocate a blank backwards-calendarized reading', () => {
    const { request, analysis } = accountAnalysisFixture();
    const meters = request.meters.map(meter => ({ ...meter, meterReadingDataApplication: 'backward' as const }));
    const readings = request.meterData.map(reading => ({ ...reading, day: 15 }));
    const valueFor = (meterData: typeof readings) => ({
      scope: 'account' as const, analysis, account: request.account, selectedFacilityGuids: ['facility-a', 'facility-b'],
      annual: [], monthly: calculateAccountAnalysisResults({ ...request, meters, meterData }).monthlyAnalysisSummaryData,
    });
    const damagedReadings = readings.map(reading => reading.meterId === 'meter-0' && reading.year === 2022 && reading.month === 2
      ? { ...reading, totalEnergyUse: null } : reading);
    const value = valueFor(damagedReadings);
    expect(value.monthly.filter(month => month.date.getFullYear() === 2022).map(month => month.meterDataComplete))
      .toEqual([false, false]);
    expect(homeGoalResult(valueFor(readings), 15, true)).toMatchObject({ through: new Date(2022, 1, 1), partial: false });
    const result = homeGoalResult(value, 15, true);
    expect(result).toMatchObject({ through: new Date(2021, 11, 1), partial: false });
    expect(result.towardTarget).toBeLessThan(100);
  });

  it.each([
    { reason: 'a duplicate date', day: 'same' },
    { reason: 'an impossible date', day: 32 },
    { reason: 'a missing day', day: undefined }
  ] as const)('keeps the previous complete account window when a second bill has $reason', ({ day }) => {
    const { request, analysis } = accountAnalysisFixture();
    const original = request.meterData.find(reading => reading.meterId === 'meter-0' && reading.year === 2022 && reading.month === 3);
    const additionalBill = { ...original, guid: 'second-meter-reading', id: 999, day: day === 'same' ? original.day : day, totalEnergyUse: 80 };
    const meterData = [...request.meterData, additionalBill];
    const monthly = calculateAccountAnalysisResults({ ...request, meterData }).monthlyAnalysisSummaryData;
    expect(monthly.at(-1)).toMatchObject({ date: new Date(2022, 2, 1), meterDataComplete: false });
    const result = homeGoalResult({ scope: 'account', analysis, account: request.account, selectedFacilityGuids: ['facility-a', 'facility-b'],
      annual: [], monthly }, 19, true);
    expect(result).toMatchObject({ through: new Date(2022, 1, 1), horizon: new Date(2022, 2, 1), improvement: 20, partial: false });
    expect(result.towardTarget).toBeGreaterThan(100);
  });

  it.each([false, true])('respects whether the meter allows negative readings (%s) before granting attainment', canBeNegative => {
    const { request, analysis } = accountAnalysisFixture();
    const meters = request.meters.map(meter => meter.guid === 'meter-0' ? { ...meter, canBeNegative } : meter);
    const meterData = request.meterData.map(reading => reading.meterId === 'meter-0' && reading.year === 2022 && reading.month === 3
      ? { ...reading, totalEnergyUse: -100 } : reading);
    const { monthlyAnalysisSummaryData: monthly } = calculateAccountAnalysisResults({ ...request, meters, meterData });
    expect(monthly.at(-1)?.meterDataComplete).toBe(canBeNegative);
    const result = homeGoalResult({ scope: 'account', analysis, account: request.account, selectedFacilityGuids: ['facility-a', 'facility-b'],
      annual: [], monthly }, 25, true);
    expect(result).toMatchObject({ through: new Date(2022, canBeNegative ? 2 : 1, 1), towardTarget: canBeNegative ? 100 : 80 });
  });

  it('does not count unused production predictors against absolute-consumption progress', () => {
    const { request, analysis, facility } = analysisFixture();
    const predictor = { ...getNewIdbPredictor(facility.accountId, facility.guid), productionInAnalysis: true };
    const calculated = calculateFacilityAnalysisResults({ ...request, accountPredictors: [predictor] });
    const monthly = calculated.monthlyAnalysisSummaryData;
    expect(monthly.at(-1)).toMatchObject({ missingValueWarning: true, predictorDataComplete: true });
    const value: FacilityVisualizationResults = { scope: 'facility', analysis, facility, annual: [], groups: [], groupOnly: false, monthly };
    const result = homeGoalResult(value, 15, true);
    expect(result).toMatchObject({ state: 'ready', through: new Date(2022, 2, 1), improvement: 20, partial: false });
    expect(result.towardTarget).toBeGreaterThan(100);
  });

  it.each(['blank', 'duplicate'])('excludes a %s required predictor reading from the complete window', defect => {
    const { request, analysis, facility, meters } = analysisFixture();
    const predictor = getNewIdbPredictor(facility.accountId, facility.guid);
    const reportingAnalysis = { ...analysis, groups: analysis.groups.map(group => ({
      ...group, analysisType: 'energyIntensity' as const,
      predictorVariables: [{ id: predictor.guid, name: predictor.name, production: true, productionInAnalysis: true,
        regressionCoefficient: 0, unit: 'units' }],
    })) };
    const accountPredictorEntries = meters[0].monthlyData.map(month => ({
      ...getNewIdbPredictorData(predictor), year: month.year, month: month.monthNumValue + 1,
      amount: defect === 'blank' && month.year === 2022 && month.monthNumValue === 1 ? null : 100,
    }));
    if (defect === 'duplicate') {
      accountPredictorEntries.push({ ...getNewIdbPredictorData(predictor), year: 2022, month: 2, amount: 100 });
    }
    const calculated = calculateFacilityAnalysisResults({ ...request, analysisItem: reportingAnalysis,
      accountAnalysisItems: [reportingAnalysis], accountPredictors: [predictor], accountPredictorEntries });
    const monthly = calculated.monthlyAnalysisSummaryData;
    expect(monthly.find(month => month.date.getFullYear() === 2022 && month.date.getMonth() === 1))
      .toMatchObject({ meterDataComplete: true, predictorDataComplete: false });
    expect(homeGoalResult({ scope: 'facility', analysis: reportingAnalysis, facility, annual: [], groups: [], groupOnly: false, monthly },
      25, true)).toMatchObject({ through: new Date(2022, 0, 1), horizon: new Date(2022, 2, 1), improvement: 20, partial: false });
  });

  it('uses the banked group’s actual predictor coverage before the reporting model takes over', () => {
    const { request, analysis, facility, meters } = analysisFixture();
    const predictor = getNewIdbPredictor(facility.accountId, facility.guid);
    const banked = { ...analysis, guid: 'banked-analysis', groups: analysis.groups.map(group => ({
      ...group, analysisType: 'energyIntensity' as const,
      predictorVariables: [{ id: predictor.guid, name: predictor.name, production: true, productionInAnalysis: true,
        regressionCoefficient: 0, unit: 'units' }],
    })) };
    const reporting = { ...analysis, hasBanking: true, bankedAnalysisItemId: banked.guid,
      groups: analysis.groups.map(group => ({ ...group, applyBanking: true, bankedAnalysisYear: 2021, newBaselineYear: 2022 })) };
    const accountPredictorEntries = meters[0].monthlyData.filter(month => month.year <= 2021)
      .map(month => ({ ...getNewIdbPredictorData(predictor), year: month.year, month: month.monthNumValue + 1,
        amount: month.year === 2021 && month.monthNumValue === 9 ? null : 100 }));
    const { monthlyAnalysisSummaryData: monthly } = calculateFacilityAnalysisResults({ ...request, analysisItem: reporting,
      accountAnalysisItems: [banked, reporting], accountPredictors: [predictor], accountPredictorEntries, reportYear: 2021 });
    const evidence = (year: number, month: number) => monthly.find(row => row.date.getFullYear() === year && row.date.getMonth() === month);
    expect(evidence(2021, 8)?.predictorDataComplete).toBe(true);
    expect(evidence(2021, 9)?.predictorDataComplete).toBe(false);
    expect(evidence(2022, 0)?.predictorDataComplete).toBe(true);
    const value: FacilityVisualizationResults = { scope: 'facility', analysis: reporting, facility, annual: [], groups: [], groupOnly: false, monthly };
    expect(homeGoalResult(value, 5, true)).toMatchObject({ through: new Date(2021, 8, 1), horizon: new Date(2022, 2, 1), partial: false });
  });
});
