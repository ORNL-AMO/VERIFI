import { Injectable, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { CalanderizedMeter } from '@data/models/calanderization';
import { SubregionEmissions } from '@data/models/eGridEmissions';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { CALCULATION_WORKER_TIMEOUT_MS, runWorker } from '@platform/web-workers/run-worker';
import {
  Observable,
  TimeoutError,
  catchError,
  concat,
  defer,
  distinctUntilChanged,
  map,
  of,
  shareReplay,
  switchMap,
  throwError,
  timeout
} from 'rxjs';
import {
  IDLE_WORKSPACE_CALENDARIZATION,
  WorkspaceCalendarizationBaseResult,
  WorkspaceCalendarizationProjectionRequest,
  WorkspaceCalendarizationProjectionResult
} from './workspace-calendarization.models';
import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';
import {
  BuiltWorkspaceCalendarizationRequest,
  WorkspaceCalendarizationWorkerPayload,
  buildWorkspaceCalendarizationRequest
} from './workspace-calendarization-request';

interface CalendarizationWorkerResponse {
  readonly calanderizedMeters?: CalanderizedMeter[];
  readonly error?: boolean;
}

interface WorkspaceCalendarizationInput {
  readonly ready: boolean;
  readonly attempt: number;
  readonly request?: BuiltWorkspaceCalendarizationRequest;
}

@Injectable({ providedIn: 'root' })
export class WorkspaceCalendarizationService {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly eGrid = inject(EGridService);
  private readonly retryAttempt = signal(0);
  private readonly projectionInputs = computed(() => {
    const snapshot = this.workspace.snapshot();
    if (!snapshot) return undefined;
    const { account, facilities, meters } = snapshot;
    return { account, facilities, meters };
  }, {
    equal: (first, second) => first?.account === second?.account
      && first?.facilities === second?.facilities && first?.meters === second?.meters
  });
  private readonly requestInputs = computed(() => {
    const snapshot = this.workspace.snapshot();
    const projection = this.projectionInputs();
    if (!snapshot || !projection) return undefined;
    const { meterData, customEmissions, customFuels, customGWPs } = snapshot;
    return { projection, meterData, customEmissions, customFuels, customGWPs };
  }, {
    equal: (first, second) => first?.projection === second?.projection && first?.meterData === second?.meterData
      && first?.customEmissions === second?.customEmissions && first?.customFuels === second?.customFuels
      && first?.customGWPs === second?.customGWPs
  });
  private readonly currentInput = computed<WorkspaceCalendarizationInput>(() => {
    const attempt = this.retryAttempt();
    const inputs = this.requestInputs();
    if (!this.workspace.isReady() || !inputs) return { ready: false, attempt };
    const { projection, ...data } = inputs;
    return {
      ready: true,
      attempt,
      request: buildWorkspaceCalendarizationRequest({ ...projection, ...data }, this.eGrid.builtinEmissions() ?? [])
    };
  });
  readonly currentEmissionsRates = computed<readonly SubregionEmissions[]>(() => this.currentInput().request?.payload.co2Emissions ?? []);
  readonly currentInputFingerprint = computed(() => this.currentInput().request?.inputFingerprint);
  private readonly input$ = toObservable(this.currentInput).pipe(
    distinctUntilChanged((first, second) => first.ready === second.ready
      && first.attempt === second.attempt
      && first.request?.accountGuid === second.request?.accountGuid
      && first.request?.inputFingerprint === second.request?.inputFingerprint)
  );
  private readonly baseResult$ = this.input$.pipe(
    switchMap(input => input.ready && input.request
      ? this.createResult(input.request)
      : of(IDLE_WORKSPACE_CALENDARIZATION)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  calendarizeBase(): Observable<WorkspaceCalendarizationBaseResult> {
    return this.baseResult$;
  }

  /** Explicit retry reuses the current snapshot and existing shared Worker lifecycle. */
  retry(): void {
    this.retryAttempt.update(attempt => attempt + 1);
  }

  project(
    base: WorkspaceCalendarizationBaseResult,
    request: WorkspaceCalendarizationProjectionRequest
  ): WorkspaceCalendarizationProjectionResult {
    const snapshot = this.projectionInputs();
    if (!snapshot) {
      return {
        state: 'error', accountGuid: base.accountGuid ?? '', inputFingerprint: base.inputFingerprint ?? '', meters: [],
        error: { code: 'invalid-projection', message: 'The account workspace is not ready.' }
      };
    }
    if (base.inputFingerprint !== this.currentInputFingerprint()) {
      return {
        state: 'error', accountGuid: base.accountGuid ?? snapshot.account.guid,
        inputFingerprint: base.inputFingerprint ?? '', meters: [],
        error: {
          code: 'invalid-projection',
          message: 'Canonical calendarization is stale for the current workspace inputs.'
        }
      };
    }
    return projectWorkspaceCalendarization(base, snapshot, request);
  }

  private createResult(request: BuiltWorkspaceCalendarizationRequest): Observable<WorkspaceCalendarizationBaseResult> {
    const evaluating: WorkspaceCalendarizationBaseResult = {
      state: 'evaluating',
      accountGuid: request.accountGuid,
      inputFingerprint: request.inputFingerprint,
      meters: []
    };
    const calculation$ = this.execute(request.payload).pipe(
      map(meters => this.assertCompleteResult(meters, request)),
      map(meters => ({
        state: 'ready' as const,
        accountGuid: request.accountGuid,
        inputFingerprint: request.inputFingerprint,
        meters
      })),
      catchError(error => of({
        state: 'error' as const,
        accountGuid: request.accountGuid,
        inputFingerprint: request.inputFingerprint,
        meters: [],
        error: {
          code: 'calculation-failed' as const,
          message: error instanceof TimeoutError
            ? 'Calendarization timed out for the current workspace.'
            : 'Calendarization could not be completed for the current workspace.'
        }
      }))
    );
    return concat(of(evaluating), calculation$);
  }

  private execute(payload: WorkspaceCalendarizationWorkerPayload): Observable<readonly CalanderizedMeter[]> {
    if (typeof Worker === 'undefined') {
      return defer(() => of(getCalanderizedMeterData(
        payload.meters,
        payload.allMeterData,
        payload.accountOrFacility,
        payload.monthDisplayShort,
        payload.calanderizationOptions,
        payload.co2Emissions,
        payload.customFuels,
        payload.facilities,
        payload.assessmentReportVersion,
        payload.customGWPs
      )));
    }
    return defer(() => {
      const worker = new Worker(new URL('../../../platform/web-workers/calanderization.worker', import.meta.url));
      return runWorker<CalendarizationWorkerResponse>(worker, payload).pipe(
        timeout({ first: CALCULATION_WORKER_TIMEOUT_MS }),
        switchMap(response => response.error
          ? throwError(() => new Error('Calendarization worker reported an error.'))
          : of(response.calanderizedMeters ?? []))
      );
    });
  }

  private assertCompleteResult(
    meters: readonly CalanderizedMeter[],
    request: BuiltWorkspaceCalendarizationRequest
  ): readonly CalanderizedMeter[] {
    const expectedIds = request.payload.meters.map(meter => meter.guid).sort();
    const actualIds = meters.map(item => item.meter.guid).sort();
    if (expectedIds.length !== actualIds.length || expectedIds.some((guid, index) => guid !== actualIds[index])) {
      throw new Error('Calendarization did not return every workspace meter.');
    }
    return meters;
  }
}
