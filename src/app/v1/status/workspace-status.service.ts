import { Location } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { GoalChoiceCommandHandler } from '@data/account-workspace/handlers/goal-choice-command-handler.service';
import { SingleFacilitySettingsCommandHandler } from '@data/account-workspace/handlers/single-facility-settings-command-handler.service';
import type { WorkspacePatch } from '@data/account-workspace/account-workspace.models';
import { goalSettings } from '@domain/home/home-goals';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { IdbAccount } from '@data/models/idbModels/account';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { FacilityStatusSnapshot, evaluateWorkspaceFacilityStatus, evaluateWorkspaceStatus } from './status.evaluator';
import { presentFindings } from './status.catalog';
import { StatusDestination, StatusEvaluationState, StatusFinding, StatusItem, StatusRuleCode, summarizeFindings } from './status.models';
import { closedReportingMonth } from './status-closure';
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

const FACILITY_SETUP_TODOS: ReadonlySet<StatusRuleCode> = new Set([
  'facility.meters.missing', 'facility.meter-groups.missing', 'facility.predictors.missing',
  'goal.energy.setup', 'goal.water.setup', 'facility.analysis.energy.create'
]);

@Injectable({ providedIn: 'root' })
export class WorkspaceStatusService {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly commandBoundary = inject(WorkspaceCommandBoundary);
  private readonly accountHandler = inject(AccountCommandHandler);
  private readonly goalChoices = inject(GoalChoiceCommandHandler);
  private readonly singleFacilitySettings = inject(SingleFacilitySettingsCommandHandler);
  private readonly destroyRef = inject(DestroyRef);
  private readonly evaluationDate = signal(startOfToday());
  readonly asOfDate = this.evaluationDate.asReadonly();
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
  readonly accountTodos = computed(() => {
    const asOf = this.evaluationDate();
    const closedFacilities = new Set(this.workspace.snapshot()?.facilities
      .filter(facility => closedReportingMonth(facility.closureMonth, asOf) !== undefined)
      .map(facility => facility.guid));
    return this.items().filter(item => item.todo && (item.severity === 'error' || item.severity === 'warning')
      && !(item.entity.kind === 'facility' && closedFacilities.has(item.entity.guid) && FACILITY_SETUP_TODOS.has(item.code)));
  });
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
    && this.state() === 'ready'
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

  discardWarning(item: StatusItem): Promise<boolean> {
    return canDiscardStatusWarning(item) ? this.setWarningDiscarded(item, true) : Promise.resolve(false);
  }

  restoreWarning(item: StatusItem): Promise<boolean> {
    return this.setWarningDiscarded(item, false);
  }

  goalSetupToSkip(item: StatusItem): 'energy' | 'water' | undefined {
    const category = item.code === 'goal.energy.setup' ? 'energy' : item.code === 'goal.water.setup' ? 'water' : undefined;
    const snapshot = this.workspace.snapshot();
    if (!category || !snapshot || snapshot.account.guid !== item.entity.accountGuid) return undefined;
    // A legacy single-site account can disagree with its facility. The Home choice cannot turn an active goal off.
    if (snapshot.account.isSingleFacilityCompany
      && goalSettings(snapshot.account.sustainabilityQuestions, category).enabled !== false) return undefined;
    const owner = item.entity.kind === 'facility'
      ? snapshot.facilities.find(facility => facility.guid === item.entity.guid && facility.accountId === snapshot.account.guid)
      : item.entity.kind === 'account' && item.entity.guid === snapshot.account.guid ? snapshot.account : undefined;
    const goal = goalSettings(owner?.sustainabilityQuestions, category);
    return goal.enabled === false && !goal.confirmedOff ? category : undefined;
  }

  skipGoalSetup(item: StatusItem): Promise<boolean> {
    const category = this.goalSetupToSkip(item);
    const { accountGuid, guid: ownerGuid, kind } = item.entity;
    const current = () => this.state() === 'ready'
      && this.findings().some(finding => finding.id === item.id && finding.entity.accountGuid === accountGuid)
      && this.goalSetupToSkip(item) === category;
    if (!category || !this.canManageWarnings() || !current()) return Promise.resolve(false);

    return this.runWarningAction(item, async () => {
      const result = await this.commandBoundary.execute<WorkspacePatch | undefined>({
        entityKind: kind === 'facility' ? 'facility' : 'account',
        changeKind: 'update',
        entityGuid: ownerGuid,
        label: 'Saving goal choice',
        notification: { suppressSuccessToast: true },
        isNoop: value => !value,
        publication: { mode: 'patch', buildPatch: value => value ?? {} }
      }, async () => {
        const snapshot = this.workspace.snapshot();
        if (!snapshot || !current()) return undefined;
        const account = snapshot.account;
        if (kind === 'account') {
          return this.goalChoices.confirmOff(accountGuid, category);
        }
        const facility = snapshot.facilities.find(record => record.guid === ownerGuid && record.accountId === accountGuid);
        if (!facility) return undefined;
        if (account.isSingleFacilityCompany) {
          const saved = await this.singleFacilitySettings.update(account, facility, { group: 'goal-off', category }, accountGuid);
          return { account: saved.account, collections: [{ collection: 'facilities', upsert: [saved.facility] }] };
        }
        return this.goalChoices.confirmOff(accountGuid, category, facility.guid);
      });
      return !!result.value;
    }, 'Couldn’t save the goal choice. Try again.', 'The goal choice was saved. Reopen this account to refresh To-dos.');
  }

  destinationHref(item: StatusItem): string | undefined {
    // Report inspection needs router state to avoid the ordinary Analysis entry repair.
    if (reportStatusNavigationState(item)) return undefined;
    const { route, queryParams } = this.destinationLink(item.destination);
    if (route) return this.location.prepareExternalUrl(this.router.serializeUrl(this.router.createUrlTree([...route], { queryParams })));
    return undefined;
  }

  async navigateTo(item: StatusItem): Promise<boolean> {
    // A rendered action can outlive the report, its owner, or an availability preference.
    if (isReportStatusItem(item)) item = resolveReportStatusItem(item, this.workspace.isReady() ? this.workspace.snapshot() : undefined);
    const { route, queryParams } = this.destinationLink(item.destination);
    const state = reportStatusNavigationState(item);
    if (!route) return false;
    const navigated = await (state || queryParams
      ? this.router.navigate([...route], { ...(state ? { state } : {}), ...(queryParams ? { queryParams } : {}) })
      : this.router.navigate([...route]));
    return navigated || this.router.url === this.router.serializeUrl(this.router.createUrlTree([...route], { queryParams }));
  }

  private destinationLink(destination: StatusDestination) {
    const account = this.workspace.account();
    const route = statusDestinationRoute(destination, account?.guid);
    const queryParams = destination.kind === 'create-facility-energy-analysis'
      ? { createEnergyFor: destination.facilityGuid, ...(account?.isSingleFacilityCompany ? {} : { facility: destination.facilityGuid }) }
      : destination.kind === 'facility-data' && destination.detail !== 'meter-grouping'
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

  private async setWarningDiscarded(item: StatusItem, discard: boolean): Promise<boolean> {
    if (item.severity !== 'warning' || !this.canManageWarnings()) return false;
    const accountGuid = item.entity.accountGuid;
    const signature = statusFindingEvidenceSignature(item);
    const currentWarning = () => {
      if (this.workspace.account()?.guid !== accountGuid || this.state() !== 'ready') return undefined;
      const findings = discard ? this.findings() : this.discardedFindings();
      return findings.find(finding => finding.id === item.id && finding.entity.accountGuid === accountGuid
        && finding.severity === 'warning' && statusFindingEvidenceSignature(finding) === signature);
    };
    if (!currentWarning()) return false;

    return this.runWarningAction(item, async () => {
      const result = await this.commandBoundary.execute<IdbAccount | undefined>(
        {
          entityKind: 'account',
          changeKind: 'update',
          entityGuid: accountGuid,
          label: discard ? 'Discarding status warning' : 'Restoring status warning',
          notification: { suppressSuccessToast: true },
          isNoop: value => !value,
          publication: { mode: 'patch', buildPatch: value => ({ account: value }) }
        },
        async () => {
          const warning = currentWarning();
          const account = this.workspace.account();
          if (!warning || !account) return undefined;
          const dismissals = (account.statusWarningDismissals ?? []).filter(existing =>
            existing.findingId !== warning.id || (!discard && existing.evidenceSignature !== signature)
          );
          if (discard) dismissals.push(createStatusWarningDismissal(warning, new Date().toISOString()));
          return this.accountHandler.update({ ...structuredClone(account), statusWarningDismissals: dismissals }, accountGuid);
        }
      );
      return !!result.value;
    }, discard ? 'Couldn’t discard the warning. Try again.' : 'Couldn’t restore the warning. Try again.',
    'The warning preference was saved. Reopen this account to refresh To-dos.');
  }

  private async runWarningAction(item: StatusItem, work: () => Promise<boolean>, failureMessage: string, refreshMessage: string): Promise<boolean> {
    const { accountGuid } = item.entity;
    const action: WarningActionState = { accountGuid, findingId: item.id };
    this.warningActionState.set(action);
    this.warningActionErrorState.set(undefined);
    try {
      return await work();
    } catch (error) {
      let message = failureMessage;
      if (error instanceof WorkspaceWriteError && error.persistenceCommitted && this.workspace.account()?.guid === accountGuid) {
        try {
          await this.commandBoundary.recoverCommittedPublication(accountGuid);
          return true;
        } catch {
          message = refreshMessage;
        }
      }
      if (this.warningActionState() === action) {
        this.warningActionErrorState.set({ accountGuid, message });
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

export function canDiscardStatusWarning(item: StatusItem): boolean {
  return item.severity === 'warning' && item.code !== 'goal.energy.setup' && item.code !== 'goal.water.setup';
}
