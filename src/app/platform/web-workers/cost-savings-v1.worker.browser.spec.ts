import { firstValueFrom } from 'rxjs';
import { calculateCostSavingsReport, prepareCostSavingsRates } from '@domain/reports/cost-savings-report';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { CostSavingsWorkerRequest, CostSavingsWorkerResponse } from './cost-savings-report-worker.contract';
import { runWorker } from './run-worker';

describe('Cost Savings native Worker', () => {
  async function execute(request: CostSavingsWorkerRequest) {
    const url = new URL('./cost-savings-v1.worker', import.meta.url);
    const resource = await fetch(url);
    expect(resource.ok, `${resource.status} ${url}`).toBe(true);
    const worker = new Worker(url, { type: 'module' });
    try { return await firstValueFrom(runWorker<CostSavingsWorkerResponse>(worker, request)); }
    catch (error) {
      if (error instanceof ErrorEvent) throw new Error(`${error.message} (${error.filename}:${error.lineno}:${error.colno})`);
      throw error;
    }
  }

  it.each(['energy', 'water'] as const)('matches synchronous %s report and rate preparation with cloned dates', async category => {
    const { request } = costSavingsReportFixture(category);
    expect(await execute({ operation: 'report', input: request })).toEqual({ ok: true, operation: 'report', value: calculateCostSavingsReport(request) });
    const result = await execute({ operation: 'rates', input: request });
    expect(result).toEqual({ ok: true, operation: 'rates', value: prepareCostSavingsRates(request) });
    if (result.ok && result.operation === 'rates') expect(result.value.missingCosts[0].dates[0]).toBeInstanceOf(Date);
  });

  it('returns a typed failure for an unavailable rate rather than fabricated zero savings', async () => {
    const { request } = costSavingsReportFixture();
    delete request.settings.unitCostTable[2023].group;
    expect(await execute({ operation: 'report', input: request })).toMatchObject({ ok: false, message: expect.stringContaining('Enter a rate') });
  });

  it('rejects an over-precise entered rate in the native report Worker', async () => {
    const { request } = costSavingsReportFixture();
    request.settings.unitCostTable[2023].group = .123;
    expect(await execute({ operation: 'report', input: request })).toMatchObject({ ok: false,
      message: expect.stringContaining('two decimal places') });
  });

  it.each(['__proto__', 'constructor', 'prototype'])('returns typed failures for reserved group identity %s', async groupId => {
    const { request } = costSavingsReportFixture();
    request.inputs.analysis.groups[0].idbGroupId = groupId;
    request.inputs.meters[0].groupId = groupId;
    request.settings.unitCostTable = JSON.parse(`{"2022":{"${groupId}":2},"2023":{"${groupId}":2}}`);
    request.settings.groupUnits = JSON.parse(`{"${groupId}":"MMBtu"}`);
    for (const operation of ['rates', 'report'] as const) {
      expect(await execute({ operation, input: request })).toEqual({ ok: false,
        message: 'The selected analysis contains an invalid rate group. Review Analysis setup.' });
    }
  });

  it('terminates a cancelled native job', () => {
    const { request } = costSavingsReportFixture();
    const worker = new Worker(new URL('./cost-savings-v1.worker', import.meta.url), { type: 'module' });
    const terminate = vi.spyOn(worker, 'terminate');
    const next = vi.fn();
    const subscription = runWorker(worker, { operation: 'report', input: request }).subscribe(next);
    subscription.unsubscribe();
    expect(terminate).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });
});
