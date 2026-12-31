import { Injectable, computed, effect, inject, signal, untracked, type Signal } from '@angular/core';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { UtilityVisualizationSource, VisualizationPeriod, VisualizationScope } from '@domain/visualizations/visualization-definition';
import { isCurrentVisualizationResponse, type VisualizationSourceRequest, type VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';

export interface HomeUtilityRequest {
  readonly feature: string;
  readonly accountGuid: string;
  readonly scope: VisualizationScope;
  readonly source: UtilityVisualizationSource;
  readonly period: VisualizationPeriod;
  readonly dateContext: VisualizationSourceRequest['dateContext'];
  readonly traceType: 'line' | 'bar';
}

function reusable(resolution: VisualizationSourceResolution): boolean {
  return resolution.state === 'ready' || resolution.state === 'empty'
    || resolution.state === 'unsupported' && !!resolution.projectionLimit?.observedHistoryByMeter;
}

/** Home requests authoritative utility observations through the same provider as saved visualizations. */
@Injectable()
export class HomeUtilityRequests {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly registry = inject(PreviewRegistry);
  private requestSequence = 0;

  async resolve(input: HomeUtilityRequest, abort: AbortSignal): Promise<VisualizationSourceResolution> {
    const { feature, accountGuid, scope, source, period, dateContext } = input;
    const workspaceRevision = this.workspace.revision();
    const request: VisualizationSourceRequest = {
      identity: { accountGuid, workspaceRevision, scope, sourceId: source.id, definitionGuid: feature, definitionRevision: 1,
        requestId: `${feature}:${++this.requestSequence}` },
      source,
      period,
      dateContext,
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: input.traceType, stack: 'none' },
      comparison: { kind: 'none' },
      series: []
    };
    if (source.selection?.kind === 'fixed' && !source.selection.guids.length) {
      return { state: 'empty', identity: request.identity, periods: [], message: 'No meters match this selection.' };
    }
    const provider = this.registry.provider('utility');
    if (!provider) return { state: 'error', identity: request.identity, message: 'Utility calculations are unavailable.' };
    try {
      const resolution = await provider.resolve(request, abort);
      return isCurrentVisualizationResponse(request.identity, resolution, abort) ? resolution
        : { state: 'error', identity: request.identity, message: 'The utility request changed before its result was ready.' };
    } catch (error) {
      return { state: 'error', identity: request.identity, message: error instanceof Error ? error.message : 'Utility calculations are unavailable.' };
    }
  }

  requestKey(request: HomeUtilityRequest): string | undefined {
    const snapshot = this.workspace.snapshot(), fingerprint = this.calendarization.currentInputFingerprint();
    if (!snapshot || snapshot.account.guid !== request.accountGuid || !this.workspace.isReady() || !fingerprint) return;
    const { scope } = request;
    const owner = scope.kind === 'facility' ? snapshot.facilities.find(item => item.guid === scope.facilityGuid) : snapshot.account;
    if (!owner) return;
    // The canonical fingerprint intentionally omits the owner's display and fiscal settings.
    const settings = [owner.energyUnit, owner.energyIsSource, owner.volumeLiquidUnit, owner.volumeGasUnit, owner.massUnit,
      'vehicleCollectionType' in owner ? owner.vehicleCollectionType : undefined,
      'vehicleDistanceUnit' in owner ? owner.vehicleDistanceUnit : undefined,
      owner.fiscalYear, owner.fiscalYearMonth, owner.fiscalYearCalendarEnd];
    return JSON.stringify([this.workspace.sessionRevision(), fingerprint, request, settings]);
  }

  /** Reuse the latest successful result across unrelated saves and cancel any request that loses ownership. */
  observe(input: Signal<HomeUtilityRequest | undefined>, attempt: Signal<number>): Signal<VisualizationSourceResolution | undefined> {
    const wanted = computed(() => {
      const request = input(), key = request && this.requestKey(request);
      return request && key ? { key: JSON.stringify([key, attempt()]), request } : undefined;
    });
    const completed = signal<{ readonly key: string; readonly revision: number; readonly resolution: VisualizationSourceResolution } | undefined>(undefined);
    effect(cleanup => {
      const current = wanted(), revision = this.workspace.revision();
      if (!current) {
        completed.set(undefined);
        return;
      }
      const previous = untracked(completed);
      if (previous?.key === current.key && (reusable(previous.resolution) || previous.revision === revision)) return;

      const abort = new AbortController();
      cleanup(() => abort.abort());
      const publish = (resolution: VisualizationSourceResolution) => {
        if (!abort.signal.aborted && wanted()?.key === current.key && this.workspace.revision() === revision) {
          completed.set({ key: current.key, revision, resolution });
        }
      };
      void this.resolve(current.request, abort.signal).then(publish);
    });
    return computed(() => {
      const result = completed();
      return result && result.key === wanted()?.key && (reusable(result.resolution) || result.revision === this.workspace.revision())
        ? result.resolution : undefined;
    });
  }
}
