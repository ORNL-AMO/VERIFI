import { Injectable, inject } from '@angular/core';
import { Observable, defer, firstValueFrom, race, timeout } from 'rxjs';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { UtilityVisualizationSource, VisualizationSource, VisualizationChart } from '@domain/visualizations/visualization-definition';
import type { VisualizationSourceProvider, VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { resolveNativeUtility } from '@domain/visualizations/utility/utility-native';
import { utilityCapabilities, utilityChartSupport } from '@domain/visualizations/utility/utility-capabilities';
import { resolveUtilitySelection } from '@domain/visualizations/utility/utility-selection';
import { CALCULATION_WORKER_TIMEOUT_MS, runWorker } from '@platform/web-workers/run-worker';
import {
  packUtilityProjection, unpackUtilityProjectionResult, utilityProjectionInputTransfers, type UtilityProjectionWorkerResponse
} from '@platform/web-workers/utility-projection-worker.contract';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { monthlyUtilityWorkReaches, resolveUtilityDisplayProjection } from '@domain/visualizations/utility/utility-display-projection';
import { UtilityDataSession } from './utility-data-session.service';

const OFFLOAD_OBSERVATIONS = 12_000;
const OFFLOAD_METERS = 600;

@Injectable()
export class UtilitySourceProvider implements VisualizationSourceProvider {
  readonly kind = 'utility' as const;
  private readonly data = inject(UtilityDataSession);
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  describe(source: VisualizationSource) { return utilityCapabilities(source as UtilityVisualizationSource); }
  supportsChart(source: VisualizationSource, chart: VisualizationChart) { return utilityChartSupport(source as UtilityVisualizationSource, chart); }
  async resolve(request: VisualizationSourceRequest, signal: AbortSignal): Promise<VisualizationSourceResolution> {
    if (request.source.kind !== 'utility') return { identity: request.identity, state: 'unsupported', message: 'Choose a utility source.' };
    const session = this.workspace.sessionRevision();
    const current = () => !signal.aborted && session === this.workspace.sessionRevision() && this.data.isCurrent(request.identity);
    try {
      const { source, chart } = request;
      const { snapshot, base, emissionsRates } = await this.data.acquire(request.identity, signal, source.dataMode === 'calendarized', this.data.requiresGrid([source], request.identity.scope));
      if (!current()) throw new DOMException('Preview canceled or superseded', 'AbortError');
      if (source.dataMode === 'billing-period') return resolveNativeUtility(snapshot, request, emissionsRates);
      if (!base || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) {
        return { identity: request.identity, state: 'unsupported', message: 'The current calendarized utility data is unavailable.' };
      }

      if (typeof Worker !== 'undefined' && source.measure === 'energy' && chart.kind === 'time-series' && chart.interval === 'monthly' && !chart.yearToDate) {
        const selection = resolveUtilitySelection(snapshot, request.identity.scope, source);
        const selected = new Set(selection.meters.map(meter => meter.guid));
        const canonicalMeters = base.meters.filter(meter => selected.has(meter.meter.guid));
        const monthCount = canonicalMeters.reduce((count, meter) => count + meter.monthlyData.length, 0);
        const offload = !selection.missing.length && (selected.size >= OFFLOAD_METERS || monthCount >= OFFLOAD_OBSERVATIONS
          || monthlyUtilityWorkReaches(snapshot, request, canonicalMeters, selected, OFFLOAD_OBSERVATIONS));
        if (offload) {
          const input = packUtilityProjection(snapshot, base, request, selected);
          // Give the renderer a chance to paint between preparing a dense input and transferring it.
          if (monthCount >= OFFLOAD_OBSERVATIONS || input.billGuids.length >= OFFLOAD_OBSERVATIONS) {
            await new Promise<void>(resolve => setTimeout(resolve));
          }
          if (!current() || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) throw new DOMException('Preview canceled or superseded', 'AbortError');
          const canceled = new Observable<never>(subscriber => {
            const abort = () => subscriber.error(new DOMException('Utility chart canceled', 'AbortError'));
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
            return () => signal.removeEventListener('abort', abort);
          });
          const calculation = defer(() => {
            const worker = new Worker(new URL('../../../platform/web-workers/utility-projection.worker', import.meta.url), { type: 'module' });
            return runWorker<UtilityProjectionWorkerResponse>(worker, input, utilityProjectionInputTransfers(input));
          });
          const response = await firstValueFrom(race(canceled, calculation)
            .pipe(timeout({ first: CALCULATION_WORKER_TIMEOUT_MS, with: () => { throw new Error('The utility chart calculation timed out.'); } })));
          if (!current() || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) throw new DOMException('Preview canceled or superseded', 'AbortError');
          const identity = response.result.identity;
          if (identity.accountGuid !== request.identity.accountGuid || identity.workspaceRevision !== request.identity.workspaceRevision
            || identity.requestId !== request.identity.requestId || identity.sourceId !== request.identity.sourceId
            || identity.definitionGuid !== request.identity.definitionGuid || identity.definitionRevision !== request.identity.definitionRevision) {
            throw new DOMException('Preview canceled or superseded', 'AbortError');
          }
          const result = await unpackUtilityProjectionResult(response, signal);
          if (!current() || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) throw new DOMException('Preview canceled or superseded', 'AbortError');
          return result;
        }
      }
      return resolveUtilityDisplayProjection(snapshot, request, base, emissionsRates);
    } catch (error) {
      return {
        identity: request.identity, state: 'error',
        message: error instanceof Error || error instanceof DOMException ? error.message : 'The utility chart could not be prepared.'
      };
    }
  }
}
