import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { firstValueFrom } from 'rxjs';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateFacilitySavings, FacilitySavingsRequest } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from './savings-report-worker.contract';
import { runWorker } from './run-worker';

describe('Savings report Worker', () => {
  async function run(request: SavingsReportWorkerRequest) {
    const url = new URL('./savings-report.worker', import.meta.url);
    const resource = await fetch(url);
    expect(resource.ok, `${resource.status} ${url}`).toBe(true);
    const worker = new Worker(url, { type: 'module' });
    try {
      return await firstValueFrom(runWorker<SavingsReportWorkerResponse>(worker, request));
    } catch (error) {
      if (error instanceof ErrorEvent) throw new Error(`${error.message} (${error.filename}:${error.lineno}:${error.colno})`);
      throw error;
    }
  }

  it('matches account results, clones dates, and reports invalid periods', async () => {
    const snapshot = analysisReportFixture('water');
    Object.assign(snapshot.account, { isSingleFacilityCompany: false });
    const input = { inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 5, endYear: 2023 } };
    const execute = (value: typeof input) => run({ operation: 'account', input: value });
    const result = await execute(input);
    expect(result).toEqual({ ok: true, operation: 'account', value: calculateAccountSavings(input) });
    if (result.ok) expect(result.value.total.latestMonth?.date).toBeInstanceOf(Date);
    await expect(execute({ ...input, period: { ...input.period, endMonth: 12 } })).resolves.toMatchObject({ ok: false, message: expect.stringContaining('reporting period') });
  });
  it('matches synchronous results, retains cloned dates, and returns actionable period errors', async () => {
    const snapshot = analysisReportFixture('water');
    const input: FacilitySavingsRequest = {
      analysis: snapshot.facilityAnalyses[0], dependencies: [...snapshot.facilityAnalyses], facility: snapshot.facilities[0],
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period: { endMonth: 5, endYear: 2023 }
    };
    const result = await run({ operation: 'facility', input });
    expect(result).toEqual({ ok: true, operation: 'facility', value: calculateFacilitySavings(input) });
    if (result.ok) expect(result.value.total.latestMonth?.date).toBeInstanceOf(Date);
    await expect(run({ operation: 'facility', input: { ...input, period: { ...input.period, endMonth: -1 } } })).resolves.toMatchObject({
      ok: false, message: expect.stringContaining('reporting period')
    });
  });
});
