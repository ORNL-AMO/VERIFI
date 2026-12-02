import { homeGoalContext, homeGoalResult } from './home-goals';
import { accountAnalysisFixture, analysisFixture } from '../visualizations/testing/analysis-fixtures';
import { calculateAccountAnalysisResults } from '../calculations/analysis-calculations/account-analysis-results-calculation';
import { calculateFacilityAnalysisResults } from '../calculations/analysis-calculations/facility-analysis-results-calculation';
import { homeSnapshot } from '@app/v1/home/testing/home-testing';
import type { FacilityVisualizationResults } from '../visualizations/analysis/facility-analysis-source';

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
      meterDataComplete: true, missingValueWarning: index === 12, missingPredictors: [] }));
    const value: FacilityVisualizationResults = { scope: 'facility', analysis: fixture.analysis, facility: fixture.facility,
      annual: [], groups: [], groupOnly: false, monthly };
    expect(homeGoalResult(value, 25, true)).toMatchObject({ state: 'ready', through: monthly[11].date,
      horizon: monthly[12].date, improvement: 11, partial: false });
    expect(homeGoalResult(value, 25)).toMatchObject({ state: 'ready', through: monthly[12].date, partial: true });
    monthly[0].missingValueWarning = true;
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
  });

  it('requires complete meter inputs from each selected facility for account reporting coverage', () => {
    const { request, analysis } = accountAnalysisFixture();
    const meterData = request.meterData.filter(reading => reading.meterId !== 'meter-0' || reading.year !== 2022 || reading.month !== 2);
    const calculated = calculateAccountAnalysisResults({ ...request, meterData });
    expect(homeGoalResult({ scope: 'account', analysis, account: request.account, selectedFacilityGuids: ['facility-a', 'facility-b'],
      annual: [], monthly: calculated.monthlyAnalysisSummaryData }, 25, true)).toMatchObject({ state: 'ready', through: new Date(2022, 0, 1),
      horizon: new Date(2022, 2, 1), improvement: 20, towardTarget: 80, partial: false });
  });
});
