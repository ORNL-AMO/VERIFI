import { Injectable } from '@angular/core';
import { CostRatePreparation, CostSavingsResult, calculateCostSavingsReport, prepareCostSavingsRates } from '@domain/reports/cost-savings-report';
import { CostSavingsWorkerRequest, CostSavingsWorkerResponse } from '@platform/web-workers/cost-savings-report-worker.contract';
import { CALCULATION_WORKER_TIMEOUT_MS, runWorker } from '@platform/web-workers/run-worker';
import { Observable, defer, map, of, timeout } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class CostSavingsCalculationService {
  execute(request: Extract<CostSavingsWorkerRequest, { operation: 'report' }>): Observable<CostSavingsResult>;
  execute(request: Extract<CostSavingsWorkerRequest, { operation: 'rates' }>): Observable<CostRatePreparation>;
  execute(request: CostSavingsWorkerRequest): Observable<CostSavingsResult | CostRatePreparation> {
    return defer(() => typeof Worker === 'undefined'
      ? of<CostSavingsWorkerResponse>(request.operation === 'report'
        ? { ok: true, operation: 'report', value: calculateCostSavingsReport(structuredClone(request.input)) }
        : { ok: true, operation: 'rates', value: prepareCostSavingsRates(structuredClone(request.input)) })
      : runWorker<CostSavingsWorkerResponse>(new Worker(new URL('../../../../platform/web-workers/cost-savings-v1.worker', import.meta.url)), request)
    ).pipe(timeout(CALCULATION_WORKER_TIMEOUT_MS), map(response => {
      if (response.ok === false) throw new Error(response.message);
      if (response.operation !== request.operation || (response.operation === 'report'
        ? !Array.isArray(response.value?.years) || !Array.isArray(response.value?.groups) || !Array.isArray(response.value?.tables?.monthKeys)
        : !response.value?.rates || !response.value?.actualCosts || !Array.isArray(response.value?.missingCosts))) {
        throw new Error('The cost savings calculation returned an unexpected result.');
      }
      return response.value;
    }));
  }
}
