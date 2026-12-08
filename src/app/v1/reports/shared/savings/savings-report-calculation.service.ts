import { Injectable } from '@angular/core';
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { runWorker, CALCULATION_WORKER_TIMEOUT_MS } from '@platform/web-workers/run-worker';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from '@platform/web-workers/savings-report-worker.contract';
import { defer, map, of, timeout } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SavingsReportCalculationService {
  execute(request: SavingsReportWorkerRequest) {
    return defer(() => typeof Worker === 'undefined'
      ? of<SavingsReportWorkerResponse>({ ok: true, operation: 'facility', value: calculateFacilitySavings(structuredClone(request.input)) })
      : runWorker<SavingsReportWorkerResponse>(
          new Worker(new URL('../../../../platform/web-workers/savings-report.worker', import.meta.url)), request)
    ).pipe(timeout(CALCULATION_WORKER_TIMEOUT_MS), map(response => {
      if (response.ok === false) throw new Error(response.message);
      if (response.operation !== request.operation || !Array.isArray(response.value?.total?.monthly) ||
        !Array.isArray(response.value?.total?.annual) || !Array.isArray(response.value?.groups)) {
        throw new Error('The savings calculation returned an unexpected result.');
      }
      return response.value;
    }));
  }
}
