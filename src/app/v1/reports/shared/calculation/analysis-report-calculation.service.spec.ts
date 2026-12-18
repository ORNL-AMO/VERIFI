import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { CALCULATION_WORKER_TIMEOUT_MS } from '@platform/web-workers/run-worker';
import { AnalysisReportCalculationService } from './analysis-report-calculation.service';
import { calculateModelingReport } from '@domain/reports/modeling-report-calculation';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';

describe('report calculation lifecycle', () => {
  it.each([2022, 2024])('uses the same Performance year %s and explicit checks policy without Workers', async reportYear => {
    vi.stubGlobal('Worker', undefined);
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis'), service = new AnalysisReportCalculationService();
    expect(await firstValueFrom(service.execute({ operation: 'performance', inputs, reportYear }))).toEqual({ ok: true,
      operation: 'performance', value: calculatePerformanceReport(inputs, reportYear) });
    expect(await firstValueFrom(service.execute({ operation: 'checks', inputs, years: [reportYear], purpose: 'performance' }))).toEqual({ ok: true,
      operation: 'checks', value: [calculateAnalysisDataChecks(inputs, reportYear, 'performance')] });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('uses the same modeling calculation when Workers are unavailable', async () => {
    vi.stubGlobal('Worker', undefined);
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(await firstValueFrom(new AnalysisReportCalculationService().execute({ operation: 'modeling', inputs,
      years: [2023], chartMeters: [] }))).toEqual({ ok: true, operation: 'modeling', value: [calculateModelingReport(inputs, 2023, [])] });
  });
  it('supports baseline-only account Modeling diagnostics in the synchronous fallback', async () => {
    vi.stubGlobal('Worker', undefined);
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(await firstValueFrom(new AnalysisReportCalculationService().execute({ operation: 'modeling', inputs,
      years: [2022], chartMeters: [], includeModelDetails: false }))).toEqual({ ok: true, operation: 'modeling',
      value: [calculateModelingReport(inputs, 2022, [], false)] });
    expect(() => calculateModelingReport(inputs, 2021, [], false)).toThrow();
  });
  it('honors canonical account Modeling periods beyond the selected facilities in the fallback', async () => {
    vi.stubGlobal('Worker', undefined);
    const inputs = buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis');
    expect(await firstValueFrom(new AnalysisReportCalculationService().execute({ operation: 'modeling', inputs,
      years: [2026], chartMeters: [], includeModelDetails: false, availableYears: [2022, 2023, 2026] }))).toEqual({
      ok: true, operation: 'modeling', value: [calculateModelingReport(inputs, 2026, [], false, [2022, 2023, 2026])] });
  });
  it('terminates a timed-out facility report Worker using the same timeout contract', async () => {
    vi.useFakeTimers(); const terminate = vi.fn();
    vi.stubGlobal('Worker', class { addEventListener = vi.fn(); postMessage = vi.fn(); terminate = terminate; });
    const snapshot = analysisReportFixture();
    const promise = firstValueFrom(new AnalysisReportCalculationService().executeFacility({ analysisItem: snapshot.facilityAnalyses[0], facility: snapshot.facilities[0],
      calanderizedMeters: [], accountPredictorEntries: [], accountPredictors: [], accountAnalysisItems: snapshot.facilityAnalyses, reportYear: 2023, calculateAllMonthlyData: false, includeGroupSummaries: true }));
    const rejection = expect(promise).rejects.toThrow('Timeout');
    await vi.advanceTimersByTimeAsync(CALCULATION_WORKER_TIMEOUT_MS); await rejection; expect(terminate).toHaveBeenCalledOnce();
  });
  it('terminates a timed-out Worker and rejects the pending calculation', async () => {
    vi.useFakeTimers(); const terminate = vi.fn();
    vi.stubGlobal('Worker', class { addEventListener = vi.fn(); postMessage = vi.fn(); terminate = terminate; });
    const promise = firstValueFrom(new AnalysisReportCalculationService().execute({ operation: 'checks',
      inputs: buildAnalysisReportInputs(analysisReportFixture(), 'account-analysis'), years: [2023] }));
    const rejection = expect(promise).rejects.toThrow('Timeout');
    await vi.advanceTimersByTimeAsync(CALCULATION_WORKER_TIMEOUT_MS); await rejection;
    expect(terminate).toHaveBeenCalledOnce();
  });
});
