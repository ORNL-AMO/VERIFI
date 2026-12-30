/// <reference lib="webworker" />
import { calculateCostSavingsReport, prepareCostSavingsRates } from '@domain/reports/cost-savings-report';
import { CostSavingsWorkerRequest, CostSavingsWorkerResponse } from './cost-savings-report-worker.contract';

addEventListener('message', ({ data }: MessageEvent<CostSavingsWorkerRequest>) => {
  let response: CostSavingsWorkerResponse;
  try {
    response = data.operation === 'report'
      ? { ok: true, operation: 'report', value: calculateCostSavingsReport(data.input) }
      : { ok: true, operation: 'rates', value: prepareCostSavingsRates(data.input) };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'The cost savings calculation failed.' };
  }
  postMessage(response);
});
