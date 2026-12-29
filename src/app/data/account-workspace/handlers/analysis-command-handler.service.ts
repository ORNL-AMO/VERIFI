/**
 * Handler for facility-analysis, account-analysis, and predictor-analysis commands.
 */
import { Injectable } from '@angular/core';
import { AnalysisDeletionPreview, AnalysisDeletionTarget, analysisDeletionPreview } from '../analysis-deletion';
import { firstValueFrom } from 'rxjs';
import { AccountAnalysisDbService } from '@data/indexedDB/account-analysis-db.service';
import { AnalysisDbService } from '@data/indexedDB/analysis-db.service';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { AnalysisGroup, AnalysisGroupPredictorVariable } from '@data/models/analysis';
import { WorkspaceWriteError } from '../workspace-commands.models';
import { AccountWorkspaceStore } from '../account-workspace.store';
import {
  IndexedDbTransactionContext,
  IndexedDbTransactionService
} from '@data/indexedDB/indexed-db-transaction.service';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import {
  buildSingleFacilityAnalysisPair,
  singleFacilityAnalysisPairCandidates,
  singleFacilityAnalysisPairIsCurrent
} from '../single-facility-analysis-pairs';

export interface DeleteFacilityAnalysisCommand {
  readonly accountGuid: string;
  readonly facilityGuid: string;
  readonly analysisGuid: string;
}

export interface DeleteFacilityAnalysisResult {
  readonly deletedAnalysis: IdbAnalysisItem;
  readonly clearedAccountAnalysisCount: number;
  readonly clearedActiveSelection: boolean;
  readonly deletedAccountAnalysisCount: number;
}

export interface SingleFacilityAnalysisPairSyncResult {
  readonly accountAnalyses: readonly IdbAccountAnalysisItem[];
  readonly account?: IdbAccount;
}

export interface FacilityAnalysisPairWriteResult extends SingleFacilityAnalysisPairSyncResult {
  readonly analysis: IdbAnalysisItem;
}

export interface SetActiveFacilityAnalysisResult extends SingleFacilityAnalysisPairSyncResult {
  readonly facility: IdbFacility;
}

export interface DeleteAccountAnalysisCommand {
  readonly accountGuid: string;
  readonly analysisGuid: string;
}

export interface DeleteAccountAnalysisResult {
  readonly deletedAnalysis: IdbAccountAnalysisItem;
  readonly clearedActiveSelection: boolean;
}

export interface CreateBulkFacilityAnalysesCommand {
  readonly accountGuid: string;
  readonly accountAnalysisGuid: string;
  readonly analyses: readonly IdbAnalysisItem[];
}

export interface CreateBulkFacilityAnalysesResult {
  readonly accountAnalysis: IdbAccountAnalysisItem;
  readonly analyses: readonly IdbAnalysisItem[];
}

export interface CreateLinkedFacilityAnalysisCommand {
  readonly accountGuid: string;
  readonly accountAnalysisGuid: string;
  readonly facilityGuid: string;
  readonly analysis: IdbAnalysisItem;
}

export interface CreateLinkedFacilityAnalysisResult {
  readonly accountAnalysis: IdbAccountAnalysisItem;
  readonly analysis: IdbAnalysisItem;
}

export type FacilityAnalysisFieldChanges = Partial<Omit<IdbAnalysisItem, 'id' | 'guid' | 'accountId' | 'facilityId' | 'groups'>>;
export type AccountAnalysisFieldChanges = Partial<Omit<IdbAccountAnalysisItem, 'id' | 'guid' | 'accountId' | 'facilityAnalysisItems'>>;
export type AnalysisPredictorChanges = Pick<AnalysisGroupPredictorVariable, 'id'>
  & Partial<Pick<AnalysisGroupPredictorVariable, 'productionInAnalysis' | 'regressionCoefficient'>>;
export type AnalysisGroupChanges = Partial<Omit<AnalysisGroup, 'idbGroupId' | 'predictorVariables'>> & {
  predictorVariables?: readonly AnalysisPredictorChanges[];
};
export type AccountFacilityAssignment = IdbAccountAnalysisItem['facilityAnalysisItems'][number];

@Injectable({ providedIn: 'root' })
export class AnalysisCommandHandler {
  constructor(
    private readonly analysisDb: AnalysisDbService,
    private readonly accountAnalysisDb: AccountAnalysisDbService,
    private readonly accountWorkspaceStore: AccountWorkspaceStore,
    private readonly transactions: IndexedDbTransactionService
  ) { }

  // ---------------------------------------------------------------------------
  // Facility analysis
  // ---------------------------------------------------------------------------

  async addFacilityAnalysis(analysis: IdbAnalysisItem, activeAccountGuid: string): Promise<IdbAnalysisItem> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'facility analysis');
    return firstValueFrom(this.analysisDb.addWithObservable({ ...analysis }));
  }

  async updateFacilityAnalysis(analysis: IdbAnalysisItem, activeAccountGuid: string): Promise<IdbAnalysisItem> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'facility analysis');
    return firstValueFrom(this.analysisDb.updateWithObservable({ ...analysis }));
  }

  async addFacilityAnalysisWithSingleSitePair(
    analysis: IdbAnalysisItem,
    activeAccountGuid: string,
    requireFirstOfCategory = false
  ): Promise<FacilityAnalysisPairWriteResult> {
    return this.transactions.runTransaction(
      ['accounts', 'facilities', 'analysisItems', 'accountAnalysisItems'],
      'readwrite',
      async transaction => {
        this.assertOwnership(analysis.accountId, activeAccountGuid, 'facility analysis');
        const persisted = structuredClone(analysis);
        delete persisted.id;
        const existing = await transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', activeAccountGuid);
        if (requireFirstOfCategory && existing.some(item =>
          item.facilityId === persisted.facilityId && item.analysisCategory === persisted.analysisCategory
        )) {
          throw new WorkspaceWriteError('validation-failed', 'This facility already has an analysis of this type. Open it from Analysis.');
        }
        if (existing.some(item => item.guid === persisted.guid)) {
          throw new WorkspaceWriteError('validation-failed', 'The facility analysis identifier is already in use.');
        }
        const key = await transaction.add('analysisItems', persisted);
        persisted.id = Number(key);
        const pairs = await this.reconcileSingleFacilityAnalysisPairsInTransaction(transaction, activeAccountGuid);
        return { analysis: persisted, ...pairs };
      }
    );
  }

  async updateFacilityAnalysisWithSingleSitePair(
    analysis: IdbAnalysisItem,
    activeAccountGuid: string
  ): Promise<FacilityAnalysisPairWriteResult> {
    return this.transactions.runTransaction(
      ['accounts', 'facilities', 'analysisItems', 'accountAnalysisItems'],
      'readwrite',
      async transaction => {
        this.assertOwnership(analysis.accountId, activeAccountGuid, 'facility analysis');
        const existing = await transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', activeAccountGuid);
        const persisted = existing.find(item => item.guid === analysis.guid);
        if (!persisted || persisted.id === undefined || persisted.facilityId !== analysis.facilityId) {
          throw new WorkspaceWriteError('validation-failed', 'The facility analysis is missing or does not belong to the selected facility.');
        }
        const updated = structuredClone({ ...analysis, id: persisted.id });
        await transaction.put('analysisItems', updated);
        const pairs = await this.reconcileSingleFacilityAnalysisPairsInTransaction(transaction, activeAccountGuid);
        return { analysis: updated, ...pairs };
      }
    );
  }

  async setActiveFacilityAnalysisAtomic(
    accountGuid: string,
    facilityGuid: string,
    analysisGuid: string
  ): Promise<SetActiveFacilityAnalysisResult> {
    return this.transactions.runTransaction(
      ['accounts', 'facilities', 'analysisItems', 'accountAnalysisItems'],
      'readwrite',
      async transaction => {
        const analyses = await transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', accountGuid);
        const analysis = analyses.find(item => item.guid === analysisGuid && item.facilityId === facilityGuid);
        if (!analysis) {
          throw new WorkspaceWriteError('validation-failed', 'The analysis is missing or does not belong to the selected facility.');
        }
        const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', accountGuid);
        const facility = facilities.find(item => item.guid === facilityGuid);
        if (!facility || facility.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'The selected facility could not be found.');
        }
        const updatedFacility: IdbFacility = {
          ...facility,
          selectedEnergyAnalysisId: analysis.analysisCategory === 'energy'
            ? analysis.guid : facility.selectedEnergyAnalysisId,
          selectedWaterAnalysisId: analysis.analysisCategory === 'water'
            ? analysis.guid : facility.selectedWaterAnalysisId,
          modifiedDate: new Date()
        };
        await transaction.put('facilities', updatedFacility);
        const pairs = await this.reconcileSingleFacilityAnalysisPairsInTransaction(transaction, accountGuid);
        return { facility: updatedFacility, ...pairs };
      }
    );
  }

  async reconcileSingleFacilityAnalysisPairs(
    accountGuid: string
  ): Promise<SingleFacilityAnalysisPairSyncResult> {
    return this.transactions.runTransaction(
      ['accounts', 'facilities', 'analysisItems', 'accountAnalysisItems'],
      'readwrite',
      transaction => this.reconcileSingleFacilityAnalysisPairsInTransaction(transaction, accountGuid)
    );
  }

  /** Resolve inside the command callback so queued edits merge with earlier commits. */
  async updateFacilityAnalysisFields(
    analysisGuid: string,
    changes: FacilityAnalysisFieldChanges,
    activeAccountGuid: string
  ): Promise<IdbAnalysisItem> {
    const current = this.requireFacilityAnalysis(analysisGuid, activeAccountGuid);
    return this.updateFacilityAnalysis({ ...current, ...structuredClone(changes) }, activeAccountGuid);
  }

  async updateFacilityAnalysisGroup(
    analysisGuid: string,
    groupGuid: string,
    changes: AnalysisGroupChanges,
    activeAccountGuid: string
  ): Promise<IdbAnalysisItem> {
    const current = this.requireFacilityAnalysis(analysisGuid, activeAccountGuid);
    const group = current.groups.find(item => item.idbGroupId === groupGuid);
    if (!group) throw new WorkspaceWriteError('validation-failed', 'The analysis group no longer exists.');
    const { predictorVariables, ...fields } = structuredClone(changes);
    const predictorChanges = new Map(predictorVariables?.map(variable => [variable.id, variable]));
    if (predictorVariables?.some(variable => !group.predictorVariables.some(currentVariable => currentVariable.id === variable.id))) {
      throw new WorkspaceWriteError('validation-failed', 'An edited analysis predictor no longer exists.');
    }
    const updatedGroup: AnalysisGroup = {
      ...group,
      ...fields,
      predictorVariables: group.predictorVariables.map(variable => {
        const changed = predictorChanges.get(variable.id);
        return changed ? { ...variable, ...changed } : variable;
      })
    };
    return this.updateFacilityAnalysis({
      ...current,
      isAnalysisVisited: false,
      groups: current.groups.map(item => item.idbGroupId === groupGuid ? updatedGroup : item)
    }, activeAccountGuid);
  }

  async clearFacilityAnalysisModels(
    analysisGuid: string,
    activeAccountGuid: string,
    changes: FacilityAnalysisFieldChanges = {}
  ): Promise<IdbAnalysisItem> {
    const current = this.requireFacilityAnalysis(analysisGuid, activeAccountGuid);
    return this.updateFacilityAnalysis({
      ...current,
      ...structuredClone(changes),
      isAnalysisVisited: false,
      groups: current.groups.map(group => ({
        ...group,
        models: [],
        selectedModelId: undefined,
        regressionConstant: undefined,
        regressionModelYear: undefined,
        predictorVariables: group.predictorVariables.map(variable => ({ ...variable, regressionCoefficient: undefined }))
      }))
    }, activeAccountGuid);
  }

  async deleteFacilityAnalysis(analysis: IdbAnalysisItem, activeAccountGuid: string): Promise<number> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'facility analysis');
    await firstValueFrom(this.analysisDb.deleteWithObservable(analysis.id));
    return analysis.id;
  }

  async deleteFacilityAnalysisAtomic(command: DeleteFacilityAnalysisCommand): Promise<DeleteFacilityAnalysisResult> {
    const result = await this.deleteAnalysisTargets(command.accountGuid, [{ ...command, scope: 'facility' }]);
    return result.facility[0];
  }

  // ---------------------------------------------------------------------------
  // Account analysis
  // ---------------------------------------------------------------------------

  async addAccountAnalysis(analysis: IdbAccountAnalysisItem, activeAccountGuid: string): Promise<IdbAccountAnalysisItem> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'account analysis');
    return firstValueFrom(this.accountAnalysisDb.addWithObservable({ ...analysis }));
  }

  async updateAccountAnalysis(analysis: IdbAccountAnalysisItem, activeAccountGuid: string): Promise<IdbAccountAnalysisItem> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'account analysis');
    return firstValueFrom(this.accountAnalysisDb.updateWithObservable({ ...analysis }));
  }

  async createBulkFacilityAnalysesForAccount(
    command: CreateBulkFacilityAnalysesCommand
  ): Promise<CreateBulkFacilityAnalysesResult> {
    return this.transactions.runTransaction(
      ['analysisItems', 'accountAnalysisItems', 'facilities'],
      'readwrite',
      async transaction => {
        const accountAnalyses = await transaction.getAllByIndex<IdbAccountAnalysisItem>(
          'accountAnalysisItems', 'accountId', command.accountGuid
        );
        const accountAnalysis = accountAnalyses.find(item => item.guid === command.accountAnalysisGuid);
        if (!accountAnalysis || accountAnalysis.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'The account analysis is missing or does not belong to the selected account.');
        }
        this.assertOwnership(accountAnalysis.accountId, command.accountGuid, 'account analysis');
        if ((accountAnalysis.facilityAnalysisItems ?? []).some(item => item.analysisItemId !== undefined)) {
          throw new WorkspaceWriteError('validation-failed', 'Clear the current facility selections before creating analyses in bulk.');
        }

        const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', command.accountGuid);
        const facilityGuids = new Set(facilities.map(facility => facility.guid));
        const analysisFacilityGuids = new Set(command.analyses.map(analysis => analysis.facilityId));
        const analysisGuids = new Set(command.analyses.map(analysis => analysis.guid));
        if (command.analyses.length !== facilities.length
          || analysisFacilityGuids.size !== facilities.length
          || analysisGuids.size !== command.analyses.length
          || [...facilityGuids].some(guid => !analysisFacilityGuids.has(guid))) {
          throw new WorkspaceWriteError('validation-failed', 'Bulk creation must provide exactly one analysis for every current facility.');
        }

        const existingAnalyses = await transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', command.accountGuid);
        const existingGuids = new Set(existingAnalyses.map(analysis => analysis.guid));
        for (const analysis of command.analyses) {
          this.assertOwnership(analysis.accountId, command.accountGuid, 'facility analysis');
          if (!facilityGuids.has(analysis.facilityId)
            || analysis.analysisCategory !== accountAnalysis.analysisCategory
            || existingGuids.has(analysis.guid)) {
            throw new WorkspaceWriteError('validation-failed', 'A generated facility analysis does not match the current account analysis.');
          }
        }

        const persistedAnalyses: IdbAnalysisItem[] = [];
        for (const analysis of command.analyses) {
          const persisted = structuredClone(analysis);
          delete persisted.id;
          const key = await transaction.add('analysisItems', persisted);
          persisted.id = Number(key);
          persistedAnalyses.push(persisted);
        }

        const analysisByFacility = new Map(persistedAnalyses.map(analysis => [analysis.facilityId, analysis]));
        const updatedAccountAnalysis: IdbAccountAnalysisItem = {
          ...accountAnalysis,
          isAnalysisVisited: false,
          modifiedDate: new Date(),
          facilityAnalysisItems: facilities.map(facility => ({
            facilityId: facility.guid,
            analysisItemId: analysisByFacility.get(facility.guid)!.guid
          }))
        };
        await transaction.put('accountAnalysisItems', updatedAccountAnalysis);
        return { accountAnalysis: updatedAccountAnalysis, analyses: persistedAnalyses };
      }
    );
  }

  async createLinkedFacilityAnalysisForAccount(
    command: CreateLinkedFacilityAnalysisCommand
  ): Promise<CreateLinkedFacilityAnalysisResult> {
    return this.transactions.runTransaction(
      ['analysisItems', 'accountAnalysisItems', 'facilities'],
      'readwrite',
      async transaction => {
        const accountAnalyses = await transaction.getAllByIndex<IdbAccountAnalysisItem>(
          'accountAnalysisItems', 'accountId', command.accountGuid
        );
        const accountAnalysis = accountAnalyses.find(item => item.guid === command.accountAnalysisGuid);
        if (!accountAnalysis || accountAnalysis.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'The account analysis is missing or does not belong to the selected account.');
        }
        this.assertOwnership(accountAnalysis.accountId, command.accountGuid, 'account analysis');

        const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', command.accountGuid);
        const facility = facilities.find(item => item.guid === command.facilityGuid);
        if (!facility || facility.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'The selected facility is missing or does not belong to the selected account.');
        }

        const analysis = { ...command.analysis };
        delete analysis.id;
        this.assertOwnership(analysis.accountId, command.accountGuid, 'facility analysis');
        const facilityBaseline = accountAnalysis.analysisCategory === 'water'
          ? facility.sustainabilityQuestions.waterReductionBaselineYear
          : facility.sustainabilityQuestions.energyReductionBaselineYear;
        const expectedBaseline = facility.isNewFacility
          && Number.isFinite(facilityBaseline)
          && facilityBaseline > accountAnalysis.baselineYear
            ? facilityBaseline
            : accountAnalysis.baselineYear;
        if (analysis.facilityId !== facility.guid
          || analysis.analysisCategory !== accountAnalysis.analysisCategory
          || (analysis.analysisCategory === 'energy' && analysis.energyIsSource !== accountAnalysis.energyIsSource)
          || analysis.baselineYear !== expectedBaseline) {
          throw new WorkspaceWriteError('validation-failed', 'The generated facility analysis does not match the account-analysis selection requirements.');
        }

        const existingAnalyses = await transaction.getAllByIndex<IdbAnalysisItem>(
          'analysisItems', 'accountId', command.accountGuid
        );
        if (existingAnalyses.some(item => item.guid === analysis.guid)) {
          throw new WorkspaceWriteError('validation-failed', 'The generated facility analysis identifier is already in use.');
        }

        const existingLinks = new Map(
          (accountAnalysis.facilityAnalysisItems ?? []).map(item => [item.facilityId, item.analysisItemId])
        );
        const updatedAccountAnalysis: IdbAccountAnalysisItem = {
          ...accountAnalysis,
          isAnalysisVisited: false,
          facilityItemsInitialized: true,
          modifiedDate: new Date(),
          facilityAnalysisItems: facilities.map(item => ({
            facilityId: item.guid,
            analysisItemId: item.guid === facility.guid ? analysis.guid : existingLinks.get(item.guid)
          }))
        };
        await transaction.put('accountAnalysisItems', updatedAccountAnalysis);
        const key = await transaction.add('analysisItems', analysis);
        analysis.id = Number(key);
        return { accountAnalysis: updatedAccountAnalysis, analysis };
      }
    );
  }

  async updateAccountAnalysisFields(
    analysisGuid: string,
    changes: AccountAnalysisFieldChanges,
    activeAccountGuid: string
  ): Promise<IdbAccountAnalysisItem> {
    const current = this.requireAccountAnalysis(analysisGuid, activeAccountGuid);
    return this.updateAccountAnalysis({ ...current, ...structuredClone(changes) }, activeAccountGuid);
  }

  async updateAccountFacilityAssignments(
    analysisGuid: string,
    assignments: readonly AccountFacilityAssignment[],
    activeAccountGuid: string,
    changes: AccountAnalysisFieldChanges = {}
  ): Promise<IdbAccountAnalysisItem> {
    const current = this.requireAccountAnalysis(analysisGuid, activeAccountGuid);
    const facilities = this.accountWorkspaceStore.facilities();
    for (const assignment of assignments) {
      if (!facilities.some(item => item.guid === assignment.facilityId && item.accountId === activeAccountGuid)) {
        throw new WorkspaceWriteError('validation-failed', 'An assigned facility no longer exists in this account.');
      }
      if (assignment.analysisItemId && assignment.analysisItemId !== 'skip') {
        // A compound command may have created this analysis before workspace publication.
        const selected = this.accountWorkspaceStore.facilityAnalyses().find(item => item.guid === assignment.analysisItemId)
          ?? await this.analysisDb.getStoredByGuid(assignment.analysisItemId);
        if (!selected || selected.accountId !== activeAccountGuid || selected.facilityId !== assignment.facilityId) {
          throw new WorkspaceWriteError('validation-failed', 'The assigned analysis no longer belongs to this facility.');
        }
      }
    }
    const assignmentByFacility = new Map(assignments.map(item => [item.facilityId, structuredClone(item)]));
    const updatedAssignments = current.facilityAnalysisItems.map(item => assignmentByFacility.get(item.facilityId) ?? item);
    for (const assignment of assignmentByFacility.values()) {
      if (!updatedAssignments.some(item => item.facilityId === assignment.facilityId)) updatedAssignments.push(assignment);
    }
    return this.updateAccountAnalysis({
      ...current,
      isAnalysisVisited: false,
      ...structuredClone(changes),
      facilityAnalysisItems: updatedAssignments
    }, activeAccountGuid);
  }

  async deleteAccountAnalysis(analysis: IdbAccountAnalysisItem, activeAccountGuid: string): Promise<number> {
    this.assertOwnership(analysis.accountId, activeAccountGuid, 'account analysis');
    await firstValueFrom(this.accountAnalysisDb.deleteWithObservable(analysis.id));
    return analysis.id;
  }

  async deleteAccountAnalysisAtomic(command: DeleteAccountAnalysisCommand): Promise<DeleteAccountAnalysisResult> {
    const result = await this.deleteAnalysisTargets(command.accountGuid, [{ ...command, scope: 'account' }]);
    return result.account[0];
  }

  async deleteReviewedAnalysesAtomic(accountGuid: string, reviewed: readonly AnalysisDeletionPreview[]): Promise<void> {
    if (!reviewed.length) {
      throw new WorkspaceWriteError('validation-failed', 'Select at least one analysis to delete.');
    }
    await this.deleteAnalysisTargets(accountGuid, reviewed, reviewed);
  }

  private deleteAnalysisTargets(
    accountGuid: string,
    targets: readonly AnalysisDeletionTarget[],
    reviewed?: readonly AnalysisDeletionPreview[]
  ) {
    const hasFacilityTargets = targets.some(target => target.scope === 'facility');
    const needsFacilities = hasFacilityTargets || !!reviewed;
    return this.transactions.runTransaction(
      ['accountAnalysisItems', 'accountReports', 'accounts',
        ...(needsFacilities ? ['facilities' as const] : []),
        ...(hasFacilityTargets ? ['analysisItems', 'facilityReports'] as const : [])],
      'readwrite',
      async transaction => {
        const [accounts, accountAnalyses, accountReports, facilities, facilityAnalyses, facilityReports] = await Promise.all([
          transaction.getAll<IdbAccount>('accounts'),
          transaction.getAllByIndex<IdbAccountAnalysisItem>('accountAnalysisItems', 'accountId', accountGuid),
          transaction.getAllByIndex<IdbAccountReport>('accountReports', 'accountId', accountGuid),
          needsFacilities ? transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', accountGuid) : [],
          hasFacilityTargets ? transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', accountGuid) : [],
          hasFacilityTargets ? transaction.getAllByIndex<IdbFacilityReport>('facilityReports', 'accountId', accountGuid) : []
        ]);
        const account = accounts.find(item => item.guid === accountGuid);
        if (!account || account.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'The selected account could not be found.');
        }
        const snapshot = { account, facilities, facilityAnalyses, accountAnalyses, facilityReports, accountReports };
        const facilityRemovals = new Map<string, { facilityGuid: string; id: number }>();
        const accountRemovals = new Set<string>();
        const facilityResults: DeleteFacilityAnalysisResult[] = [];
        const accountResults: DeleteAccountAnalysisResult[] = [];

        // Check every target against the original data, including banking consumers also selected for deletion.
        for (const [index, target] of targets.entries()) {
          const preview = analysisDeletionPreview(snapshot, target.scope, target.analysisGuid);
          if (target.scope === 'account' && reviewed && account.isSingleFacilityCompany === true && facilities.length === 1) {
            throw new WorkspaceWriteError('validation-failed', 'Paired account analyses must be deleted through their facility analysis.');
          }
          if (!preview || preview.recordId === undefined || (target.scope === 'facility'
            && (preview.scope !== 'facility' || preview.facilityGuid !== target.facilityGuid))) {
            throw new WorkspaceWriteError('validation-failed', `The ${target.scope} analysis is missing or does not belong to the selected ${target.scope}.`);
          }
          if (preview.blockedReason) {
            throw new WorkspaceWriteError('validation-failed', reviewed ? `${preview.analysisName}: ${preview.blockedReason}` : preview.blockedReason);
          }
          if (reviewed && JSON.stringify(preview) !== JSON.stringify(reviewed[index])) {
            throw new WorkspaceWriteError('stale-workspace', 'The selected analyses changed. Review the deletion again.');
          }

          if (preview.scope === 'account') {
            const analysis = accountAnalyses.find(item => item.guid === preview.analysisGuid);
            if (!analysis || accountRemovals.has(analysis.guid)) {
              throw new WorkspaceWriteError('validation-failed', 'Each account analysis may only be selected once.');
            }
            accountRemovals.add(analysis.guid);
            accountResults.push({ deletedAnalysis: analysis, clearedActiveSelection: preview.clearsActiveSelection });
          } else {
            const analysis = facilityAnalyses.find(item => item.guid === preview.analysisGuid);
            const facility = facilities.find(item => item.guid === preview.facilityGuid);
            if (!facility || facility.id === undefined) {
              throw new WorkspaceWriteError('validation-failed', 'The selected facility could not be found.');
            }
            if (!analysis || facilityRemovals.has(analysis.guid)) {
              throw new WorkspaceWriteError('validation-failed', 'Each facility analysis may only be selected once.');
            }
            facilityRemovals.set(analysis.guid, { facilityGuid: facility.guid, id: preview.recordId });
            preview.pairedAccountAnalysisGuids.forEach(guid => accountRemovals.add(guid));
            facilityResults.push({
              deletedAnalysis: analysis,
              clearedAccountAnalysisCount: preview.linkedAccountAnalyses.length,
              clearedActiveSelection: facility.selectedEnergyAnalysisId === analysis.guid || facility.selectedWaterAnalysisId === analysis.guid,
              deletedAccountAnalysisCount: preview.pairedAccountAnalysisGuids.length
            });
          }
        }

        const now = new Date();
        const removesFacilityAnalysis = (facilityGuid: string, analysisGuid: string | undefined) =>
          analysisGuid !== undefined && facilityRemovals.get(analysisGuid)?.facilityGuid === facilityGuid;
        for (const item of accountAnalyses) {
          if (accountRemovals.has(item.guid)) {
            if (item.id === undefined) {
              throw new WorkspaceWriteError('validation-failed', 'The account analysis is missing its storage key.');
            }
            await transaction.deleteByKey('accountAnalysisItems', item.id);
          } else if (item.facilityAnalysisItems?.some(link => removesFacilityAnalysis(link.facilityId, link.analysisItemId))) {
            const links = item.facilityAnalysisItems.map(link => removesFacilityAnalysis(link.facilityId, link.analysisItemId)
              ? { ...link, analysisItemId: undefined } : link);
            await transaction.put('accountAnalysisItems', { ...item, facilityAnalysisItems: links, modifiedDate: now });
          }
        }
        for (const facility of facilities) {
          const clearEnergy = removesFacilityAnalysis(facility.guid, facility.selectedEnergyAnalysisId);
          const clearWater = removesFacilityAnalysis(facility.guid, facility.selectedWaterAnalysisId);
          if (clearEnergy || clearWater) {
            await transaction.put('facilities', {
              ...facility,
              selectedEnergyAnalysisId: clearEnergy ? undefined : facility.selectedEnergyAnalysisId,
              selectedWaterAnalysisId: clearWater ? undefined : facility.selectedWaterAnalysisId,
              modifiedDate: now
            });
          }
        }
        const clearAccountEnergy = accountRemovals.has(account.selectedEnergyAnalysisId);
        const clearAccountWater = accountRemovals.has(account.selectedWaterAnalysisId);
        if (clearAccountEnergy || clearAccountWater) {
          await transaction.put('accounts', {
            ...account,
            selectedEnergyAnalysisId: clearAccountEnergy ? undefined : account.selectedEnergyAnalysisId,
            selectedWaterAnalysisId: clearAccountWater ? undefined : account.selectedWaterAnalysisId,
            modifiedDate: now
          });
        }
        for (const { id } of facilityRemovals.values()) {
          await transaction.deleteByKey('analysisItems', id);
        }
        return { facility: facilityResults, account: accountResults };
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Predictor-analysis compound operations
  // ---------------------------------------------------------------------------

  /**
   * Adds the given predictor as a variable to every facility-analysis group
   * that belongs to the same facility.
   */
  async addAnalysisPredictor(newPredictor: IdbPredictor): Promise<void> {
    const facilityAnalysisItems = this.accountWorkspaceStore.facilityAnalyses()
      .filter(item => item.facilityId === newPredictor.facilityId);
    for (const analysisItem of facilityAnalysisItems) {
      const newPredictorVar = {
        id: newPredictor.guid,
        name: newPredictor.name,
        production: newPredictor.production,
        productionInAnalysis: newPredictor.productionInAnalysis,
        regressionCoefficient: undefined,
        unit: newPredictor.unit
      };
      const updated = {
        ...analysisItem,
        groups: analysisItem.groups.map(group => ({
          ...group,
          predictorVariables: [...group.predictorVariables, newPredictorVar]
        }))
      };
      await firstValueFrom(this.analysisDb.updateWithObservable(updated));
    }
  }

  async addAnalysisPredictors(newPredictors: IdbPredictor[]): Promise<void> {
    if (!newPredictors || newPredictors.length === 0) {
      return;
    }

    const facilityId = newPredictors[0].facilityId;
    const facilityPredictors = newPredictors.filter(p => p.facilityId === facilityId);

    const facilityAnalysisItems = this.accountWorkspaceStore.facilityAnalyses()
      .filter(item => item.facilityId === facilityId);

    for (const updated of buildFacilityAnalysesWithPredictors(facilityAnalysisItems, facilityPredictors)) {

      await firstValueFrom(this.analysisDb.updateWithObservable(updated));
    }
  }

  async upsertAnalysisPredictors(predictors: readonly IdbPredictor[]): Promise<void> {
    const facilityAnalysisItems = this.buildUpsertedAnalysisPredictors(predictors);
    for (const analysisItem of facilityAnalysisItems) {
      await firstValueFrom(this.analysisDb.updateWithObservable(analysisItem));
    }
  }

  buildUpsertedAnalysisPredictors(predictors: readonly IdbPredictor[]): IdbAnalysisItem[] {
    const predictorsByFacility = new Map<string, readonly IdbPredictor[]>();
    for (const predictor of predictors) {
      const facilityPredictors = predictorsByFacility.get(predictor.facilityId) ?? [];
      predictorsByFacility.set(predictor.facilityId, [...facilityPredictors, predictor]);
    }

    const facilityAnalysisItems = this.accountWorkspaceStore.facilityAnalyses()
      .filter(item => predictorsByFacility.has(item.facilityId));

    return facilityAnalysisItems.map(analysisItem => {
      const facilityPredictors = predictorsByFacility.get(analysisItem.facilityId) ?? [];
      const predictorByGuid = new Map(facilityPredictors.map(predictor => [predictor.guid, predictor]));
      return {
        ...analysisItem,
        groups: analysisItem.groups.map(group => {
          const existingById = new Set(group.predictorVariables.map(variable => variable.id));
          const updatedVariables = group.predictorVariables.map(variable => {
            const predictor = predictorByGuid.get(variable.id);
            return predictor
              ? { ...variable, name: predictor.name, production: predictor.production, unit: predictor.unit }
              : variable;
          });
          const variablesToAdd = facilityPredictors
            .filter(predictor => !existingById.has(predictor.guid))
            .map(predictor => ({
              id: predictor.guid,
              name: predictor.name,
              production: predictor.production,
              productionInAnalysis: predictor.productionInAnalysis,
              regressionCoefficient: undefined,
              unit: predictor.unit
            }));

          return {
            ...group,
            predictorVariables: [...updatedVariables, ...variablesToAdd],
            models: group.models?.map(model => ({
              ...model,
              predictorVariables: model.predictorVariables.map(variable => {
                const predictor = predictorByGuid.get(variable.id);
                return predictor
                  ? { ...variable, name: predictor.name, production: predictor.production, unit: predictor.unit }
                  : variable;
              })
            }))
          };
        })
      };
    });
  }

  /**
   * Propagates a predictor's renamed/updated fields to every analysis group
   * and regression model that references it.
   */
  async updateAnalysisPredictor(predictor: IdbPredictor): Promise<void> {
    const facilityAnalysisItems = this.accountWorkspaceStore.facilityAnalyses()
      .filter(item => item.facilityId === predictor.facilityId);
    for (const updated of buildFacilityAnalysisPredictorUpdates(facilityAnalysisItems, predictor)) {
      await firstValueFrom(this.analysisDb.updateWithObservable(updated));
    }
  }

  /**
   * Removes the deleted predictor from every facility-analysis group variable
   * list. Clears regression models that included the predictor in their
   * selected model; models that did not use it are pruned but selection kept.
   */
  async deleteAnalysisPredictor(predictorToDelete: IdbPredictor): Promise<void> {
    const facilityAnalysisItems = this.accountWorkspaceStore.facilityAnalyses()
      .filter(item => item.facilityId === predictorToDelete.facilityId);
    for (const analysisItem of facilityAnalysisItems) {
      const updated = {
        ...analysisItem,
        groups: analysisItem.groups.map(group => {
          const predictorVariables = group.predictorVariables.filter(
            pVar => pVar.id !== predictorToDelete.guid
          );
          if (group.analysisType !== 'regression' || !group.models) {
            return { ...group, predictorVariables };
          }
          const selectedModel = group.models.find(m => m.modelId === group.selectedModelId);
          if (!selectedModel) {
            return { ...group, predictorVariables };
          }
          const selectedUsesDeleted = selectedModel.predictorVariables.some(
            mv => mv.id === predictorToDelete.guid
          );
          if (selectedUsesDeleted) {
            return {
              ...group, predictorVariables,
              models: undefined, selectedModelId: undefined,
              regressionModelYear: undefined, regressionConstant: undefined,
              dateModelsGenerated: undefined
            };
          }
          return {
            ...group, predictorVariables,
            models: group.models.filter(m =>
              !m.predictorVariables.some(mv => mv.id === predictorToDelete.guid)
            )
          };
        })
      };
      await firstValueFrom(this.analysisDb.updateWithObservable(updated));
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private async reconcileSingleFacilityAnalysisPairsInTransaction(
    transaction: IndexedDbTransactionContext,
    accountGuid: string
  ): Promise<SingleFacilityAnalysisPairSyncResult> {
    const accounts = await transaction.getAll<IdbAccount>('accounts');
    const account = accounts.find(item => item.guid === accountGuid);
    if (!account || account.id === undefined) {
      throw new WorkspaceWriteError('validation-failed', 'The selected account could not be found.');
    }
    const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', accountGuid);
    if (account.isSingleFacilityCompany !== true || facilities.length !== 1) {
      return { accountAnalyses: [] };
    }

    const facility = facilities[0];
    const facilityAnalyses = (await transaction.getAllByIndex<IdbAnalysisItem>(
      'analysisItems', 'accountId', accountGuid
    )).filter(item => item.facilityId === facility.guid);
    const accountAnalyses = await transaction.getAllByIndex<IdbAccountAnalysisItem>(
      'accountAnalysisItems', 'accountId', accountGuid
    );
    const writtenPairs: IdbAccountAnalysisItem[] = [];
    const pairByFacilityAnalysis = new Map<string, IdbAccountAnalysisItem>();

    for (const facilityAnalysis of facilityAnalyses) {
      const candidates = singleFacilityAnalysisPairCandidates(
        accountAnalyses,
        facility.guid,
        facilityAnalysis.guid
      );
      const activePairGuid = facilityAnalysis.analysisCategory === 'water'
        && facility.selectedWaterAnalysisId === facilityAnalysis.guid
          ? account.selectedWaterAnalysisId
          : facilityAnalysis.analysisCategory === 'energy'
            && facility.selectedEnergyAnalysisId === facilityAnalysis.guid
              ? account.selectedEnergyAnalysisId
              : undefined;
      const existing = candidates.find(item => item.guid === activePairGuid) ?? candidates[0];
      if (existing && singleFacilityAnalysisPairIsCurrent(existing, facility, facilityAnalysis)) {
        pairByFacilityAnalysis.set(facilityAnalysis.guid, existing);
        continue;
      }
      const pair = buildSingleFacilityAnalysisPair(account, facility, facilityAnalysis, existing);
      if (existing?.id !== undefined) {
        await transaction.put('accountAnalysisItems', pair);
      } else {
        const key = await transaction.add('accountAnalysisItems', pair);
        pair.id = Number(key);
      }
      writtenPairs.push(pair);
      pairByFacilityAnalysis.set(facilityAnalysis.guid, pair);
    }

    const selectedPairGuid = (analysisGuid: string | undefined, category: 'energy' | 'water') => {
      if (!analysisGuid || facilityAnalyses.find(item => item.guid === analysisGuid)?.analysisCategory !== category) {
        return undefined;
      }
      return pairByFacilityAnalysis.get(analysisGuid)?.guid;
    };
    const selectedEnergyAnalysisId = selectedPairGuid(facility.selectedEnergyAnalysisId, 'energy');
    const selectedWaterAnalysisId = selectedPairGuid(facility.selectedWaterAnalysisId, 'water');
    const accountChanged = account.selectedEnergyAnalysisId !== selectedEnergyAnalysisId
      || account.selectedWaterAnalysisId !== selectedWaterAnalysisId;
    if (!accountChanged) return { accountAnalyses: writtenPairs };

    const updatedAccount: IdbAccount = {
      ...account,
      selectedEnergyAnalysisId,
      selectedWaterAnalysisId,
      modifiedDate: new Date()
    };
    await transaction.put('accounts', updatedAccount);
    return { accountAnalyses: writtenPairs, account: updatedAccount };
  }

  private requireFacilityAnalysis(analysisGuid: string, activeAccountGuid: string): IdbAnalysisItem {
    const current = this.accountWorkspaceStore.facilityAnalyses().find(item => item.guid === analysisGuid);
    if (!current) throw new WorkspaceWriteError('validation-failed', 'The facility analysis no longer exists.');
    this.assertOwnership(current.accountId, activeAccountGuid, 'facility analysis');
    if (!this.accountWorkspaceStore.facilities().some(item => item.guid === current.facilityId && item.accountId === activeAccountGuid)) {
      throw new WorkspaceWriteError('validation-failed', 'The facility analysis owner no longer exists.');
    }
    return current;
  }

  private requireAccountAnalysis(analysisGuid: string, activeAccountGuid: string): IdbAccountAnalysisItem {
    const current = this.accountWorkspaceStore.accountAnalyses().find(item => item.guid === analysisGuid);
    if (!current) throw new WorkspaceWriteError('validation-failed', 'The account analysis no longer exists.');
    this.assertOwnership(current.accountId, activeAccountGuid, 'account analysis');
    return current;
  }

  private assertOwnership(entityAccountGuid: string | undefined, activeAccountGuid: string, label: string): void {
    if (entityAccountGuid && entityAccountGuid !== activeAccountGuid) {
      throw new WorkspaceWriteError(
        'cross-account-entity',
        `${label} belongs to account ${entityAccountGuid}, not the active account ${activeAccountGuid}.`
      );
    }
  }
}

export function buildFacilityAnalysesWithPredictors(
  analyses: readonly IdbAnalysisItem[],
  predictors: readonly IdbPredictor[]
): IdbAnalysisItem[] {
  return analyses.map(analysisItem => ({
    ...structuredClone(analysisItem),
    groups: analysisItem.groups.map(group => {
      const existingById = new Set(group.predictorVariables.map(variable => variable.id));
      const variables = predictors
        .filter(predictor => predictor.facilityId === analysisItem.facilityId && !existingById.has(predictor.guid))
        .map(predictor => ({
          id: predictor.guid,
          name: predictor.name,
          production: predictor.production,
          productionInAnalysis: predictor.productionInAnalysis,
          regressionCoefficient: undefined,
          unit: predictor.unit
        }));
      return { ...group, predictorVariables: [...group.predictorVariables, ...variables] };
    })
  }));
}

export function buildFacilityAnalysisPredictorUpdates(
  analyses: readonly IdbAnalysisItem[],
  predictor: IdbPredictor
): IdbAnalysisItem[] {
  return analyses.map(analysisItem => ({
    ...structuredClone(analysisItem),
    groups: analysisItem.groups.map(group => ({
      ...group,
      predictorVariables: group.predictorVariables.map(variable => variable.id === predictor.guid
        ? { ...variable, name: predictor.name, production: predictor.production, unit: predictor.unit }
        : variable),
      models: group.models?.map(model => ({
        ...model,
        predictorVariables: model.predictorVariables.map(variable => variable.id === predictor.guid
          ? { ...variable, name: predictor.name, production: predictor.production, unit: predictor.unit }
          : variable)
      }))
    }))
  }));
}

export function buildFacilityAnalysesWithoutPredictors(
  analyses: readonly IdbAnalysisItem[],
  predictorGuids: ReadonlySet<string>
): IdbAnalysisItem[] {
  if (predictorGuids.size === 0) return analyses.map(analysis => structuredClone(analysis));
  return analyses.map(analysisItem => ({
    ...structuredClone(analysisItem),
    groups: analysisItem.groups.map(group => {
      const predictorVariables = group.predictorVariables.filter(variable => !predictorGuids.has(variable.id));
      if (group.analysisType !== 'regression' || !group.models) return { ...group, predictorVariables };
      const selectedModel = group.models.find(model => model.modelId === group.selectedModelId);
      const selectedUsesDeleted = selectedModel?.predictorVariables.some(variable => predictorGuids.has(variable.id));
      if (selectedUsesDeleted) {
        return {
          ...group,
          predictorVariables,
          models: undefined,
          selectedModelId: undefined,
          regressionModelYear: undefined,
          regressionConstant: undefined,
          dateModelsGenerated: undefined
        };
      }
      return {
        ...group,
        predictorVariables,
        models: group.models.filter(model =>
          !model.predictorVariables.some(variable => predictorGuids.has(variable.id)))
      };
    })
  }));
}
