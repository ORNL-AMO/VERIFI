import { AccountSavingsResult, calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { Injectable } from '@angular/core';
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { runWorker, CALCULATION_WORKER_TIMEOUT_MS } from '@platform/web-workers/run-worker';
import { SavingsReportWorkerRequest, SavingsReportWorkerResponse } from '@platform/web-workers/savings-report-worker.contract';
import { Observable, defer, map, of, timeout } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SavingsReportCalculationService {
  execute(request: Extract<SavingsReportWorkerRequest, { operation: 'facility' }>): Observable<FacilitySavingsResult>;
  execute(request: Extract<SavingsReportWorkerRequest, { operation: 'account' }>): Observable<AccountSavingsResult>;
  execute(request: SavingsReportWorkerRequest): Observable<FacilitySavingsResult | AccountSavingsResult> {
    return defer(() => typeof Worker === 'undefined'
      ? of<SavingsReportWorkerResponse>(request.operation === 'facility'
        ? { ok: true, operation: 'facility', value: calculateFacilitySavings(structuredClone(request.input)) }
        : { ok: true, operation: 'account', value: calculateAccountSavings(structuredClone(request.input)) })
      : runWorker<SavingsReportWorkerResponse>(
          new Worker(new URL('../../../../platform/web-workers/savings-report.worker', import.meta.url)), request)
    ).pipe(timeout(CALCULATION_WORKER_TIMEOUT_MS), map(response => {
      if (response.ok === false) throw new Error(response.message);
      if (response.operation !== request.operation || !Array.isArray(response.value?.total?.monthly) ||
        !Array.isArray(response.value?.total?.annual) || (response.operation === 'facility'
          ? !Array.isArray(response.value?.groups) : !Array.isArray(response.value?.facilities) || !Array.isArray(response.value?.performance?.annualFacilityData))) {
        throw new Error('The savings calculation returned an unexpected result.');
      }
      return response.value;
    }));
  }
}
