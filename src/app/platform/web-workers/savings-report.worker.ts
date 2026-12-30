/// <reference lib="webworker" />
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from './savings-report-worker.contract';

addEventListener('message', ({ data }: MessageEvent<SavingsReportWorkerRequest>) => {
  let response: SavingsReportWorkerResponse;
  try {
    if (data.operation === 'account') response = { ok: true, operation: 'account', value: calculateAccountSavings(data.input) };
    else if (data.operation === 'facility') response = { ok: true, operation: 'facility', value: calculateFacilitySavings(data.input) };
    else throw new Error('Unknown savings calculation operation.');
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'Savings calculation failed.' };
  }
  postMessage(response);
});
