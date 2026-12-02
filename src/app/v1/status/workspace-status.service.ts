import { Location } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { IdbAccount } from '@data/models/idbModels/account';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { FacilityStatusSnapshot, evaluateWorkspaceFacilityStatus, evaluateWorkspaceStatus } from './status.evaluator';
import { presentFindings } from './status.catalog';
import { StatusDestination, StatusEvaluationState, StatusFinding, StatusItem, summarizeFindings } from './status.models';
import { createStatusWarningDismissal, partitionStatusFindings, statusFindingEvidenceSignature } from './status.dismissals';
import { isReportStatusItem, reportStatusNavigationState, resolveReportStatusItem } from './report-status-destination';
import { statusDestinationRoute } from './status-destination-route';

interface WarningActionState {
  readonly accountGuid: string;
  readonly findingId: string;
}

interface WarningActionErrorState {
  readonly accountGuid: string;
  readonly message: string;
}

@Injectable({ providedIn: 'root' })
export class WorkspaceStatusService {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly commandBoundary = inject(WorkspaceCommandBoundary);
  private readonly accountHandler = inject(AccountCommandHandler);
  private readonly destroyRef = inject(DestroyRef);
  private readonly evaluationDate = signal(startOfToday());
  private readonly coverage = toSignal(this.calendarization.calendarizeBase(), {
    initialValue: IDLE_WORKSPACE_CALENDARIZATION
  });
  private dateRefreshTimeout?: ReturnType<typeof setTimeout>;
  private readonly warningActionState = signal<WarningActionState | undefined>(undefined);
  private readonly warningActionErrorState = signal<WarningActionErrorState | undefined>(undefined);

  private readonly canEvaluate = computed(() => this.workspace.isReady()
    && !!this.workspace.snapshot()
    && this.coverage().state === 'ready'
    && this.coverage().accountGuid === this.workspace.account()?.guid
    && this.coverage().inputFingerprint === this.calendarization.currentInputFingerprint());
  private readonly facilityStatusInputs = computed<FacilityStatusSnapshot | undefined>(() => {
    const snapshot = this.workspace.snapshot();
    if (!snapshot) return undefined;
    const { account, facilities, meters, meterData, meterGroups, predictors, predictorData, customFuels, facilityAnalyses } = snapshot;
    return { account, facilities, meters, meterData, meterGroups, predictors, predictorData, customFuels, facilityAnalyses };
  }, {
    equal: (first, next) => first === next || (!!first && !!next
      && (Object.keys(first) as (keyof FacilityStatusSnapshot)[]).every(key => first[key] === next[key]))
  });
  private readonly calendarizedMeters = computed(() => this.coverage().meters);
  private readonly facilityStatus = computed(() => {
    const inputs = this.facilityStatusInputs();
    return inputs && evaluateWorkspaceFacilityStatus(inputs, this.calendarizedMeters(), this.evaluationDate());
  });
  private readonly evaluationResult = computed(() => {
    const snapshot = this.workspace.snapshot();
    if (!snapshot || !this.canEvaluate()) return undefined;
    try {
      return {
        evaluation: evaluateWorkspaceStatus({
          snapshot,
          calendarizedMeters: this.calendarizedMeters(),
          revision: this.workspace.revision(),
          asOfDate: this.evaluationDate()
        }, this.facilityStatus())
      };
    } catch (error) {
      return { error };
    }
  });
  readonly state = computed<StatusEvaluationState>(() => {
    if (!this.workspace.isReady() || !this.workspace.snapshot()) return 'idle';
    if (this.coverage().state === 'error') return 'error';
    if (!this.canEvaluate()) return 'evaluating';
    return this.evaluationResult()?.error ? 'error' : 'ready';
  });
  readonly evaluation = computed(() => this.evaluationResult()?.evaluation);
  readonly rawFindings = computed<readonly StatusFinding[]>(() => this.evaluation()?.findings ?? []);
  private readonly findingPartition = computed(() => partitionStatusFindings(
    this.rawFindings(),
    this.workspace.account()?.statusWarningDismissals ?? []
  ));
  readonly findings = computed<readonly StatusFinding[]>(() => this.findingPartition().active);
  readonly discardedFindings = computed<readonly StatusFinding[]>(() => this.findingPartition().discarded);
  readonly items = computed<readonly StatusItem[]>(() => this.present(this.findings()));
  readonly discardedItems = computed<readonly StatusItem[]>(() => this.present(this.discardedFindings()));
  readonly accountSummary = computed(() => summarizeFindings(this.findings()));
  readonly accountTodos = computed(() => this.items().filter(item => item.todo && (item.severity === 'error' || item.severity === 'warning')));
  readonly selectedFacilityFindings = computed(() => {
    const facilityGuid = this.workspace.selectedFacility()?.guid;
    return facilityGuid ? this.findings().filter(finding => finding.entity.facilityGuid === facilityGuid) : [];
  });
  readonly selectedFacilitySummary = computed(() => summarizeFindings(this.selectedFacilityFindings()));
  readonly selectedFacilityTodos = computed(() => {
    const facilityGuid = this.workspace.selectedFacility()?.guid;
    return facilityGuid ? this.accountTodos().filter(item => item.entity.facilityGuid === facilityGuid) : [];
  });
  readonly accountDiscardedWarnings = computed(() => this.discardedItems());
  readonly selectedFacilityDiscardedWarnings = computed(() => {
    const facilityGuid = this.workspace.selectedFacility()?.guid;
    return facilityGuid
      ? this.discardedItems().filter(item => item.entity.facilityGuid === facilityGuid)
      : [];
  });
  readonly warningActionId = computed(() => {
    const action = this.warningActionState();
    return action?.accountGuid === this.workspace.account()?.guid ? action.findingId : undefined;
  });
  readonly warningActionError = computed(() => {
    const error = this.warningActionErrorState();
    return error?.accountGuid === this.workspace.account()?.guid ? error.message : undefined;
  });
  readonly canManageWarnings = computed(() => this.workspace.canWrite()
    && !this.workspace.hasPending()
    && !this.warningActionId());

  constructor() {
    this.scheduleDateRefresh();
    this.destroyRef.onDestroy(() => {
      if (this.dateRefreshTimeout) clearTimeout(this.dateRefreshTimeout);
    });
  }

  findingsForEntity(guid: string): StatusItem[] {
    return this.items().filter(finding => finding.entity.guid === guid);
  }

  meterFindings(meterGuid: string): StatusItem[] {
    return this.findingsForEntity(meterGuid);
  }

  predictorFindings(predictorGuid: string): StatusItem[] {
    return this.findingsForEntity(predictorGuid);
  }

  async discardWarning(item: StatusItem): Promise<boolean> {
    if (item.severity !== 'warning') return false;
    const account = this.workspace.account();
    if (!account || !this.canManageWarnings()) return false;

    const dismissal = createStatusWarningDismissal(item, new Date().toISOString());
    const updatedAccount = {
      ...structuredClone(account),
      statusWarningDismissals: [
        ...(account.statusWarningDismissals ?? []).filter(existing => existing.findingId !== item.id),
        dismissal
      ]
    };
    return this.persistWarningPreference(item.id, 'Discarding status warning', updatedAccount);
  }

  async restoreWarning(item: StatusItem): Promise<boolean> {
    if (item.severity !== 'warning') return false;
    const account = this.workspace.account();
    if (!account || !this.canManageWarnings()) return false;
    const signature = statusFindingEvidenceSignature(item);
    const updatedAccount = {
      ...structuredClone(account),
      statusWarningDismissals: (account.statusWarningDismissals ?? []).filter(existing =>
        existing.findingId !== item.id || existing.evidenceSignature !== signature
      )
    };
    return this.persistWarningPreference(item.id, 'Restoring status warning', updatedAccount);
  }

  destinationHref(item: StatusItem): string | undefined {
    const { route, queryParams } = this.destinationLink(item.destination);
    if (route) return this.location.prepareExternalUrl(this.router.serializeUrl(this.router.createUrlTree([...route], { queryParams })));
    return undefined;
  }

  navigateTo(item: StatusItem): void {
    // A rendered action can outlive the report, its owner, or an availability preference.
    if (isReportStatusItem(item)) item = resolveReportStatusItem(item, this.workspace.isReady() ? this.workspace.snapshot() : undefined);
    const { route, queryParams } = this.destinationLink(item.destination);
    const state = reportStatusNavigationState(item);
    if (route) void (state || queryParams ? this.router.navigate([...route], { ...(state ? { state } : {}), ...(queryParams ? { queryParams } : {}) }) : this.router.navigate([...route]));
  }

  private destinationLink(destination: StatusDestination) {
    const account = this.workspace.account();
    const route = statusDestinationRoute(destination, account?.guid);
    const queryParams = destination.kind === 'facility-data' && destination.detail !== 'meter-grouping'
      && account?.isSingleFacilityCompany !== true ? { facility: destination.facilityGuid } : undefined;
    return { route, queryParams };
  }

  private present(findings: readonly StatusFinding[]): StatusItem[] {
    const snapshot = this.workspace.isReady() ? this.workspace.snapshot() : undefined;
    return presentFindings(findings).map(item => resolveReportStatusItem(item, snapshot));
  }

  private scheduleDateRefresh(): void {
    this.dateRefreshTimeout = scheduleNextDateRefresh(() => {
      this.evaluationDate.set(startOfToday());
      this.scheduleDateRefresh();
    });
  }

  private async persistWarningPreference(
    findingId: string,
    label: string,
    updatedAccount: IdbAccount
  ): Promise<boolean> {
    const action: WarningActionState = {
      accountGuid: updatedAccount.guid,
      findingId
    };
    this.warningActionState.set(action);
    this.warningActionErrorState.set(undefined);
    try {
      await this.commandBoundary.execute(
        {
          entityKind: 'account',
          changeKind: 'update',
          entityGuid: updatedAccount.guid,
          label,
          notification: { suppressSuccessToast: true },
          publication: { mode: 'patch', buildPatch: value => ({ account: value }) }
        },
        () => this.accountHandler.update(updatedAccount, updatedAccount.guid)
      );
      return true;
    } catch (error) {
      if (this.warningActionState() === action) {
        this.warningActionErrorState.set({
          accountGuid: action.accountGuid,
          message: error instanceof Error
            ? error.message
            : 'The warning preference could not be saved.'
        });
      }
      return false;
    } finally {
      if (this.warningActionState() === action) {
        this.warningActionState.set(undefined);
      }
    }
  }
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function scheduleNextDateRefresh(callback: () => void): ReturnType<typeof setTimeout> {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  return setTimeout(callback, next.getTime() - now.getTime());
}
