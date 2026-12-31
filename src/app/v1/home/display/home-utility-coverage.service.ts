import { Injectable } from '@angular/core';
import { Observable, defer, firstValueFrom, race, timeout } from 'rxjs';
import type { WorkspaceCalendarizationBaseResult } from '@domain/calculations/calanderization/workspace-calendarization.models';
import type { UtilityVisualizationSource, VisualizationScope } from '@domain/visualizations/visualization-definition';
import { observedCalendarizedUtilityMonths } from '@domain/visualizations/utility/utility-calendarized';
import type { UtilitySnapshot } from '@domain/visualizations/utility/utility-snapshot';
import { CALCULATION_WORKER_TIMEOUT_MS, runWorker } from '@platform/web-workers/run-worker';
import { prepareUtilityHistoryWorkerRequest, type UtilityHistoryWorkerResponse } from '@platform/web-workers/utility-history-worker.contract';
import { utilityProjectionInputTransfers } from '@platform/web-workers/utility-projection-worker.contract';

const REMEMBERED_SCOPES = 8;

/** Keeps compact month coverage available when a Home route is remounted. */
@Injectable({ providedIn: 'root' })
export class HomeUtilityCoverage {
  private readonly monthsByKey = new Map<string, readonly number[]>();

  get(key: string): readonly number[] | undefined {
    const months = this.monthsByKey.get(key);
    if (months) {
      this.monthsByKey.delete(key);
      this.monthsByKey.set(key, months);
    }
    return months;
  }

  remember(key: string, months: readonly number[]): void {
    this.monthsByKey.delete(key);
    this.monthsByKey.set(key, months);
    if (this.monthsByKey.size > REMEMBERED_SCOPES) {
      const oldest = this.monthsByKey.keys().next();
      if (!oldest.done) this.monthsByKey.delete(oldest.value);
    }
  }

  async calculate(snapshot: UtilitySnapshot, canonical: WorkspaceCalendarizationBaseResult, scope: VisualizationScope,
    sources: readonly UtilityVisualizationSource[], key: string, signal: AbortSignal): Promise<readonly number[]> {
    signal.throwIfAborted();
    const input = typeof Worker === 'undefined' ? undefined : prepareUtilityHistoryWorkerRequest(snapshot, canonical, scope, sources, key);
    if (!input) return observedCalendarizedUtilityMonths(snapshot, scope, sources, canonical.meters);

    const canceled = new Observable<never>(subscriber => {
      const abort = () => subscriber.error(new DOMException('Utility history canceled', 'AbortError'));
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      return () => signal.removeEventListener('abort', abort);
    });
    const worker = defer(() => runWorker<UtilityHistoryWorkerResponse>(
      new Worker(new URL('../../../platform/web-workers/utility-history.worker', import.meta.url), { type: 'module' }),
      input, utilityProjectionInputTransfers(input)
    ));
    const result = await firstValueFrom(race(canceled, worker).pipe(timeout({ first: CALCULATION_WORKER_TIMEOUT_MS })));
    signal.throwIfAborted();
    if (result.key !== key) throw new Error('Utility history no longer matches the requested scope.');
    if (result.state === 'error') throw new Error(result.message);
    return result.months;
  }
}
