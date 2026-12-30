import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from 'ngx-webstorage';
import { analysisResultColumnsForPeriod } from '../columns/analysis-result-columns';
import { analysisResultTableProfile } from './analysis-result-table-profile';
import {
  ANALYSIS_TABLE_COLUMNS_STORAGE_KEY,
  AnalysisResultsDisplayService,
  AnalysisResultTableProfile,
  DEFAULT_ANALYSIS_TABLE_COLUMNS
} from './analysis-results-display.service';

describe('AnalysisResultsDisplayService', () => {
  it('stores period-specific preferences under the existing compatibility key', () => {
    const store = vi.fn();
    TestBed.configureTestingModule({ providers: [AnalysisResultsDisplayService, { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store } }] });
    const service = TestBed.inject(AnalysisResultsDisplayService);
    service.setColumn('monthly', 'modeledEnergy', false);
    expect(service.monthlyColumns().modeledEnergy).toBe(false);
    expect(service.annualColumns().modeledEnergy).toBe(true);
    expect(store).toHaveBeenCalledWith(ANALYSIS_TABLE_COLUMNS_STORAGE_KEY, expect.objectContaining({ monthly: expect.objectContaining({ modeledEnergy: false }) }));
  });

  it.each(['flat', 'period-based'])('preserves %s legacy overrides without treating old defaults as choices', format => {
    const predictor = { id: 'a', name: 'Production', unit: 'units', production: true, productionInAnalysis: true, regressionCoefficient: 1 };
    const profile: AnalysisResultTableProfile = {
      id: 'group:annual', period: 'annual', defaultMetrics: ['actualEnergy', 'adjusted', 'savings'],
      predictors: [predictor], predictorScopeId: 'group-a', defaultPredictors: new Set(['a'])
    };
    const legacy = {
      ...DEFAULT_ANALYSIS_TABLE_COLUMNS, SEnPI: true, predictorGroupId: 'group-a',
      predictors: [{ predictor, display: false, usedInAnalysis: true }]
    };
    const values = new Map<string, unknown>([[ANALYSIS_TABLE_COLUMNS_STORAGE_KEY,
      format === 'flat' ? legacy : { annual: legacy, monthly: DEFAULT_ANALYSIS_TABLE_COLUMNS }]]);
    const store = vi.fn((key: string, value: unknown) => values.set(key, structuredClone(value)));
    const storage = { retrieve: (key: string) => values.get(key), store } as unknown as LocalStorageService;
    const display = new AnalysisResultsDisplayService(storage);
    expect(display.tableColumns(profile)).toMatchObject({
      savings: true, baselineAdjustment: false, SEnPI: true, predictors: [{ display: false }]
    });
    expect(store).not.toHaveBeenCalled();

    const facility: AnalysisResultTableProfile = { ...profile, id: 'facility:annual', predictorScopeId: 'facility:analysis-a',
      defaultMetrics: ['actualEnergy', 'adjusted'], defaultPredictors: new Set() };
    display.applyTableColumns(profile, { savings: true, SEnPI: false }, { a: null });
    display.applyTableColumns(facility, { adjusted: false, savings: true }, { a: true });

    const reloaded = new AnalysisResultsDisplayService(storage);
    expect(reloaded.tableColumns(profile)).toMatchObject({ adjusted: true, savings: true, SEnPI: false, predictors: [{ display: true }] });
    expect(reloaded.tableColumns(facility)).toMatchObject({ adjusted: false, savings: true, predictors: [{ display: true }] });
    expect(reloaded.tableColumns({ ...profile, predictorScopeId: 'group-b', defaultPredictors: new Set() }).predictors[0].display).toBe(false);
    expect(reloaded.annualColumns().SEnPI).toBe(true);
    expect(reloaded.tableColumns({ ...profile, defaultPredictors: new Set() }).predictors[0].display).toBe(false);
  });

  it('keeps subsequent Account edits out of untouched Facility table profiles', () => {
    const storage = new Map<string, unknown>([[ANALYSIS_TABLE_COLUMNS_STORAGE_KEY, { savings: true }]]);
    const localStorage = {
      retrieve: (key: string) => storage.get(key),
      store: (key: string, value: unknown) => storage.set(key, structuredClone(value))
    } as unknown as LocalStorageService;
    const account = new AnalysisResultsDisplayService(localStorage);
    account.setColumn('monthly', 'actualEnergy', false);
    account.setColumn('monthly', 'savings', false);
    const display = new AnalysisResultsDisplayService(localStorage);
    expect(display.monthlyColumns()).toMatchObject({ actualEnergy: false, savings: false });
    const accountMonthly = analysisResultTableProfile('account', 'monthly');
    expect(display.tableColumns(accountMonthly)).toMatchObject({ actualEnergy: false, savings: true, adjusted: true });
    display.applyTableColumns(accountMonthly, { actualEnergy: true, rollingSavings: true }, {});
    expect(new AnalysisResultsDisplayService(localStorage).tableColumns(accountMonthly))
      .toMatchObject({ actualEnergy: true, rollingSavings: true });
    expect(display.tableColumns({ id: 'facility:monthly', period: 'monthly', defaultMetrics: ['actualEnergy'],
      predictors: [], defaultPredictors: new Set(), predictorScopeId: '' })).toMatchObject({ actualEnergy: true, savings: true, rollingSavings: false });
  });

  it.each([false, true])('preserves legacy bulk column selections set to %s', visible => {
    const metrics = analysisResultColumnsForPeriod('annual', false);
    const legacy = { ...DEFAULT_ANALYSIS_TABLE_COLUMNS, ...Object.fromEntries(metrics.map(({ id }) => [id, visible])) };
    const values = { annual: legacy, monthly: DEFAULT_ANALYSIS_TABLE_COLUMNS };
    const storage = {
      retrieve: (key: string) => key === ANALYSIS_TABLE_COLUMNS_STORAGE_KEY ? values : undefined
    } as unknown as LocalStorageService;
    const display = new AnalysisResultsDisplayService(storage);
    const columns = display.tableColumns({ id: 'group:annual', period: 'annual',
      defaultMetrics: ['actualEnergy', 'adjusted', 'savings', 'totalSavingsPercentImprovement', 'annualSavingsPercentImprovement'],
      predictors: [], defaultPredictors: new Set(), predictorScopeId: 'group-a' });
    expect(metrics.map(({ id }) => columns[id])).toEqual(metrics.map(() => visible));
  });

  it.each([
    { scope: 'facility:analysis-a', table: 'facility:monthly', visible: false, metricsVisible: false },
    { scope: 'group-a', table: 'group:monthly', visible: true, metricsVisible: true },
    { scope: 'facility:analysis-a', table: 'facility:monthly', visible: false, metricsVisible: true },
    { scope: 'group-a', table: 'group:monthly', visible: true, metricsVisible: false }
  ])('migrates $table predictor choice $visible with legacy bulk metric choice $metricsVisible', ({ scope, table, visible, metricsVisible }) => {
    const predictor = { id: 'production', name: 'Production', unit: 'units', production: true,
      productionInAnalysis: visible, regressionCoefficient: 1 };
    const metrics = analysisResultColumnsForPeriod('monthly', false).filter(({ id }) => id !== 'modeledEnergy');
    const legacy = {
      ...DEFAULT_ANALYSIS_TABLE_COLUMNS,
      ...Object.fromEntries(metrics.map(({ id }) => [id, metricsVisible])),
      predictorGroupId: scope,
      predictors: [{ predictor, display: visible, usedInAnalysis: visible }]
    };
    const storage = {
      retrieve: (key: string) => key === ANALYSIS_TABLE_COLUMNS_STORAGE_KEY ? { annual: {}, monthly: legacy } : undefined
    } as unknown as LocalStorageService;
    const profile = { id: table, period: 'monthly' as const, defaultMetrics: ['actualEnergy', 'adjusted'] as const,
      predictors: [predictor], defaultPredictors: new Set(visible ? [] : [predictor.id]), predictorScopeId: scope };
    const display = new AnalysisResultsDisplayService(storage);
    expect(display.tableColumns(profile).predictors[0].display).toBe(metricsVisible);
    expect(display.tableColumns({ ...profile, predictorScopeId: 'other-scope' }).predictors[0].display).toBe(!visible);
  });
});
