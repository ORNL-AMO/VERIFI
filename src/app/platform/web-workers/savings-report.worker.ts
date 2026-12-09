/// <reference lib="webworker" />
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from './savings-report-worker.contract';

addEventListener('message', ({ data }: MessageEvent<SavingsReportWorkerRequest>) => {
  let response: SavingsReportWorkerResponse;
  try {
    response = { ok: true, operation: 'facility', value: calculateFacilitySavings(data.input) };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'Savings calculation failed.' };
  }
  postMessage(response);
});
