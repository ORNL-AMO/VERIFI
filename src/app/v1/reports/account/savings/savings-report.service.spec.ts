import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { analysisReviewContent } from '@domain/reports/analysis-review-inputs';
import { buildSingleFacilityAnalysisPair } from '@data/account-workspace/single-facility-analysis-pairs';
import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { regressionAnalysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { buildUserDefinedRegressionModel } from '@shared/shared-analysis/calculations/regression-models-calculation';
import { AnalysisReviewCommandHandler } from '@data/account-workspace/handlers/analysis-review-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { calculateAccountSavings, AccountSavingsResult } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { AnalysisReportCalculationService } from '@app/v1/reports/shared/calculation/analysis-report-calculation.service';
import { SavingsReportCalculationService } from '@app/v1/reports/shared/savings/savings-report-calculation.service';
import { AnalysisReportWorkerRequest } from '@platform/web-workers/analysis-report-worker.contract';
import { SavingsReportWorkerRequest } from '@platform/web-workers/savings-report-worker.contract';
import { AccountReportWorkbenchContext } from '../workbench/account-report-workbench-context.service';
import { AccountSavingsReportEditor } from './savings-report-editor.service';
import { AccountSavingsReportService } from './savings-report.service';
import { accountSavingsSnapshot } from './testing/savings-report-fixtures';

describe('account Savings runtime', () => {
  afterEach(() => TestBed.resetTestingModule());
  function setup(single = false, original = accountSavingsSnapshot()) {
    if (single) {
      original.account.isSingleFacilityCompany = true;
      original.accountAnalyses = [{ ...buildSingleFacilityAnalysisPair(original.account, original.facilities[0], original.facilityAnalyses[0]), guid: 'account-analysis' }];
    }
    const snapshot = signal(original), stage = signal('setup'), warnings = signal(false), pending = signal(false);
    const context = { key: () => 'account:report', accountGuid: () => 'account', guid: () => 'report', stage,
      report: computed(() => snapshot().accountReports[0]), status: { state: () => 'ready' },
      findings: computed(() => warnings() ? [{ severity: 'warning' }] : []),
      navigation: { accountReportWorkbenchRoute: () => ['/setup'] }, workspace: { snapshot, isReady: () => true, canWrite: () => true,
        hasPending: pending, accountAnalyses: computed(() => snapshot().accountAnalyses), facilityAnalyses: computed(() => snapshot().facilityAnalyses),
        meterGroups: computed(() => snapshot().meterGroups), facilities: computed(() => snapshot().facilities) } };
    const execute = vi.fn((request: Extract<SavingsReportWorkerRequest, { operation: 'account' }>) => of(calculateAccountSavings(request.input)));
    const check = vi.fn((request: AnalysisReportWorkerRequest) => {
      if (request.operation !== 'checks') throw new Error('Unexpected operation');
      return of({ ok: true, operation: 'checks', value: request.years.map(year => calculateAnalysisDataChecks(request.inputs, year)) });
    });
    const confirm = vi.fn(async (_account, _analysis, inputs, years: number[]) => {
      const reviews = years.map(year => ({ checksVersion: 1, reportYear: year, inputFingerprint: analysisReviewContent(inputs, year), reviewedAt: new Date().toISOString() }));
      const value = snapshot();
      // Use the contract version rather than coupling the test to a stored literal.
      const version = (await import('@data/models/analysis-review')).ANALYSIS_DATA_CHECKS_VERSION;
      reviews.forEach(review => review.checksVersion = version);
      if (inputs.owner.scope === 'account') snapshot.set({ ...value, accountAnalyses: value.accountAnalyses.map(item => ({ ...item, dataCheckReviews: reviews })) });
      else snapshot.set({ ...value, facilityAnalyses: value.facilityAnalyses.map(item => ({ ...item, dataCheckReviews: reviews })) });
      return { scope: inputs.owner.scope, analysis: inputs.analysis };
    });
    const write = vi.fn(async (_options, action) => action());
    TestBed.configureTestingModule({ providers: [AccountSavingsReportService,
      { provide: AccountReportWorkbenchContext, useValue: context },
      { provide: AccountSavingsReportEditor, useValue: { state: () => 'saved', saving: () => false, years: () => [2023, 2024], calendarizationState: () => 'ready' } },
      { provide: SavingsReportCalculationService, useValue: { execute } },
      { provide: AnalysisReportCalculationService, useValue: { execute: check, fingerprint: async (content: string) => content } },
      { provide: WorkspaceCommandBoundary, useValue: { execute: write } }, { provide: AnalysisReviewCommandHandler, useValue: { confirm } }
    ] });
    const report = TestBed.inject(AccountSavingsReportService); TestBed.tick();
    return { report, snapshot, stage, execute, check, confirm, write, warnings, pending };
  }
  async function ready(report: AccountSavingsReportService) { await vi.waitFor(() => { TestBed.tick(); expect(report.state().state).toBe('ready'); }); }
  it('starts work on demand, reuses checks across stages and avoids writes for clean checks', async () => {
    const view = setup(); expect(view.check).not.toHaveBeenCalled(); expect(view.execute).not.toHaveBeenCalled();
    view.stage.set('data-checks'); await vi.waitFor(() => { TestBed.tick(); expect(view.report.workflow().completed).toBe(true); });
    expect(view.check.mock.calls[0][0]).toMatchObject({ years: [2023] }); expect(view.write).not.toHaveBeenCalled();
    view.stage.set('report'); await ready(view.report); expect(view.execute).toHaveBeenCalledTimes(1);
    view.stage.set('setup'); TestBed.tick(); view.stage.set('report'); await ready(view.report);
    expect(view.execute).toHaveBeenCalledTimes(1); expect(view.check).toHaveBeenCalledTimes(1);
    view.snapshot.update(value => ({ ...value, facilities: value.facilities.map(item => ({ ...item, name: 'Renamed' })) }));
    await ready(view.report); expect(view.execute).toHaveBeenCalledTimes(1);
  });
  it.each(['add', 'edit', 'remove'] as const)('retains ready results when an unused predictor is changed: %s', async change => {
    const view = setup();
    const predictor = { ...getNewIdbPredictor('account', 'facility'), guid: 'unused-predictor', production: true };
    const reading = { ...getNewIdbPredictorData(predictor), guid: 'unused-reading', month: 1, year: 2023, amount: 100 };
    if (change !== 'add') view.snapshot.update(value => ({ ...value, predictors: [...value.predictors, predictor], predictorData: [...value.predictorData, reading] }));
    view.stage.set('report'); await ready(view.report);
    const result = view.report.state().value!.results, checkCount = view.check.mock.calls.length;
    expect(view.execute).toHaveBeenCalledTimes(1);
    view.snapshot.update(value => ({ ...value,
      predictors: change === 'add' ? [...value.predictors, predictor]
        : change === 'remove' ? value.predictors.filter(item => item.guid !== predictor.guid) : value.predictors,
      predictorData: change === 'add' ? [...value.predictorData, reading]
        : change === 'remove' ? value.predictorData.filter(item => item.predictorId !== predictor.guid)
          : value.predictorData.map(item => item.guid === reading.guid ? { ...item, amount: 200 } : item)
    }));
    expect(view.report.state().state).toBe('ready');
    await ready(view.report);
    expect(view.execute).toHaveBeenCalledTimes(1);
    expect(view.check).toHaveBeenCalledTimes(checkCount);
    expect(view.report.state().value!.results).toBe(result);
  });
  it.each(['configured', 'selected-model', 'banking'] as const)('retains required %s predictors and recalculates when their readings change', async source => {
    const regression = regressionAnalysisReportFixture(), original = accountSavingsSnapshot();
    original.predictors = regression.predictors;
    original.predictorData = regression.predictorData;
    const analysis = { ...structuredClone(regression.facilityAnalyses[0]),
      guid: source === 'banking' ? 'banked-source' : regression.facilityAnalyses[0].guid };
    if (source === 'selected-model') {
      const group = analysis.groups[0];
      const model = buildUserDefinedRegressionModel(group, original.facilities[0], analysis, 2023, original.predictorData);
      Object.assign(group, { isGeneratedModel: true, selectedModelId: 'selected',
        models: [{ ...model, modelId: 'selected', isUserDefinedModel: false,
          R2: 0.9, adjust_R2: 0.9, f: { ...model.f, pvalue: 0.01 }, t: { ...model.t, p: [0.01, 0.01, 0.01] } }], predictorVariables: [] });
    }
    if (source === 'banking') {
      const current = original.facilityAnalyses[0];
      Object.assign(current, { hasBanking: true, bankedAnalysisItemId: analysis.guid });
      Object.assign(current.groups[0], { applyBanking: true, bankedAnalysisYear: 2022, newBaselineYear: 2023 });
      original.facilityAnalyses = [current, analysis];
    } else original.facilityAnalyses = [analysis];
    const unused = { ...getNewIdbPredictor('account', 'facility'), guid: 'unused-predictor' };
    original.predictors = [...original.predictors, unused];
    original.predictorData = [...original.predictorData,
      { ...getNewIdbPredictorData(unused), guid: 'unused-reading', month: 1, year: 2023, amount: 100 }];
    const view = setup(false, original);
    view.stage.set('report');
    await vi.waitFor(() => { TestBed.tick(); expect(view.report.checks.state().state).toBe('ready'); });
    expect(view.report.checks.state().value!.blocked).toBe(false);
    if (!view.report.workflow().completed) await view.report.confirmReview();
    await ready(view.report);
    const first = view.execute.mock.calls[0][0].input;
    expect(first.inputs.predictors.map(item => item.guid)).toEqual(['predictor-0', 'predictor-1']);
    expect(first.inputs.predictorData.every(item => item.predictorId !== unused.guid)).toBe(true);
    if (source === 'selected-model') expect(first.inputs.facilityAnalyses[0].groups[0].predictorVariables).toEqual([]);
    if (source === 'banking') expect(first.inputs.facilityAnalyses.map(item => item.guid)).toEqual(['facility-analysis', 'banked-source']);
    view.snapshot.update(value => ({ ...value, predictorData: value.predictorData.map(item =>
      item.predictorId === 'predictor-0' ? { ...item, amount: item.amount + 1 } : item) }));
    expect(view.report.state().value?.results).toBeUndefined();
    await vi.waitFor(() => { TestBed.tick(); expect(view.report.checks.state().state).toBe('ready'); });
    expect(view.report.checks.state().value!.blocked).toBe(false);
    if (!view.report.workflow().completed) await view.report.confirmReview();
    await ready(view.report);
    expect(view.execute).toHaveBeenCalledTimes(2);
    const second = view.execute.mock.calls[1][0].input;
    expect(second.inputs.predictorData.find(item => item.guid === first.inputs.predictorData[0].guid)?.amount)
      .toBe(first.inputs.predictorData[0].amount + 1);
  });
  it.each([false, true])('requires explicit acknowledgment and uses canonical ownership (single=%s)', async single => {
    const view = setup(single); view.warnings.set(true); view.stage.set('report');
    await vi.waitFor(() => { TestBed.tick(); expect(view.report.state().state).toBe('review-required'); });
    expect(view.execute).not.toHaveBeenCalled(); expect(view.write).not.toHaveBeenCalled();
    await view.report.confirmReview(); await ready(view.report);
    expect(view.confirm.mock.calls[0][2].owner.scope).toBe(single ? 'facility' : 'account');
    expect(view.write).toHaveBeenCalledTimes(1);
  });
  it('hides obsolete values immediately and cancels pending results when inputs change', async () => {
    const view = setup(); view.stage.set('report'); await ready(view.report);
    const late = new Subject<AccountSavingsResult>(); view.execute.mockReturnValueOnce(late);
    view.snapshot.update(value => ({ ...value, accountReports: value.accountReports.map(item => ({ ...item, endMonth: 5 })) }));
    expect(view.report.state().value?.results).toBeUndefined(); TestBed.tick();
    view.pending.set(true); TestBed.tick(); late.error(new Error('Obsolete')); view.pending.set(false);
    await ready(view.report); expect(view.report.state().value?.results?.total.latestMonth?.date).toEqual(new Date(2023, 5, 1));
  });
});
