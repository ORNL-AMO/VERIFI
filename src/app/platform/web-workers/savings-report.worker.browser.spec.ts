import { firstValueFrom } from 'rxjs';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateFacilitySavings, FacilitySavingsRequest } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from './savings-report-worker.contract';
import { runWorker } from './run-worker';

describe('Savings report Worker', () => {
  async function run(input: FacilitySavingsRequest) {
    const url = new URL('./savings-report.worker', import.meta.url);
    const resource = await fetch(url);
    expect(resource.ok, `${resource.status} ${url}`).toBe(true);
    const worker = new Worker(url, { type: 'module' });
    try {
      return await firstValueFrom(runWorker<SavingsReportWorkerResponse>(worker, { operation: 'facility', input } satisfies SavingsReportWorkerRequest));
    } catch (error) {
      if (error instanceof ErrorEvent) throw new Error(`${error.message} (${error.filename}:${error.lineno}:${error.colno})`);
      throw error;
    }
  }

  it('matches synchronous results, retains cloned dates, and returns actionable period errors', async () => {
    const snapshot = analysisReportFixture('water');
    const input: FacilitySavingsRequest = {
      analysis: snapshot.facilityAnalyses[0], dependencies: [...snapshot.facilityAnalyses], facility: snapshot.facilities[0],
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period: { endMonth: 5, endYear: 2023 }
    };
    const result = await run(input);
    expect(result).toEqual({ ok: true, operation: 'facility', value: calculateFacilitySavings(input) });
    if (result.ok) expect(result.value.total.latestMonth?.date).toBeInstanceOf(Date);
    await expect(run({ ...input, period: { ...input.period, endMonth: -1 } })).resolves.toMatchObject({
      ok: false, message: expect.stringContaining('reporting period')
    });
  });
});
