/**
 * Handler for facility-report, account-report, and report group/facility cascade commands.
 */
import { Injectable } from '@angular/core';
import { analysisReportCompatible } from '../analysis-usage.models';
import { firstValueFrom } from 'rxjs';
import { AccountReportDbService } from '@data/indexedDB/account-report-db.service';
import { FacilityReportsDbService } from '@data/indexedDB/facility-reports-db.service';
import { AccountWorkspaceStore } from '../account-workspace.store';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { IndexedDbTransactionContext, IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { WorkspaceWriteError } from '../workspace-commands.models';
import { AccountReportSetupChanges, AccountReportSetupResult, accountReportAnalysisGuid, accountReportAnalysisIsEligible, accountReportAnalysisSetupKey } from '../account-report-setup.models';
import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { buildSingleFacilityAnalysisPair, singleFacilityAnalysisPairCandidates, singleFacilityAnalysisPairIsCurrent } from '../single-facility-analysis-pairs';
import { FacilityReportSetupChanges, mergeFacilityAnalysisSettings, mergeFacilityDataQualitySettings, mergeFacilityModelingSettings, mergeFacilityEmissionFactorsSettings } from '../facility-report-setup.models';
import { IdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { resolveDataQualitySelection } from '@domain/reports/data-quality-report-selection';
import { validEmissionFactorYear } from '@domain/reports/emission-factors/emission-factors-period';

@Injectable({ providedIn: 'root' })
export class ReportCommandHandler {
  constructor(
    private readonly facilityReportDb: FacilityReportsDbService,
    private readonly accountReportDb: AccountReportDbService,
    private readonly accountWorkspaceStore: AccountWorkspaceStore,
    private readonly transactions: IndexedDbTransactionService
  ) { }

  // ---------------------------------------------------------------------------
  // Facility reports
  // ---------------------------------------------------------------------------

  async addFacilityReport(report: IdbFacilityReport, activeAccountGuid: string): Promise<IdbFacilityReport> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'facility report');
    return firstValueFrom(this.facilityReportDb.addWithObservable({ ...report }));
  }

  async updateFacilityReport(report: IdbFacilityReport, activeAccountGuid: string): Promise<IdbFacilityReport> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'facility report');
    return firstValueFrom(this.facilityReportDb.updateWithObservable({ ...report }));
  }

  async updateFacilityReportSetup(facilityGuid: string, reportGuid: string, changes: FacilityReportSetupChanges,
    accountGuid: string): Promise<IdbFacilityReport> {
    return this.transactions.runTransaction(['accounts', 'facilities', 'facilityReports', 'analysisItems', 'utilityMeter', 'predictor'], 'readwrite',
      tx => this.applyFacilityReportSetup(tx, facilityGuid, reportGuid, changes, accountGuid));
  }

  /** Transaction-bound adapter for atomic creation with an initial analysis selection. */
  async applyFacilityReportSetup(tx: IndexedDbTransactionContext, facilityGuid: string, reportGuid: string,
    changes: FacilityReportSetupChanges, accountGuid: string): Promise<IdbFacilityReport> {
      const account = (await tx.getAll<IdbAccount>('accounts')).find(item => item.guid === accountGuid);
      const facility = (await tx.getAllByIndex<IdbFacility>('facilities', 'accountId', accountGuid)).find(item => item.guid === facilityGuid);
      const report = (await tx.getAllByIndex<IdbFacilityReport>('facilityReports', 'accountId', accountGuid))
        .find(item => item.guid === reportGuid && item.facilityId === facilityGuid);
      if (!account || !facility || !report || report.id === undefined) {
        throw new WorkspaceWriteError('validation-failed', 'The report or its facility is no longer available.');
      }
      if (!account.displayEmissions && report.facilityReportType === 'emissionFactors') {
        throw new WorkspaceWriteError('validation-failed', 'Enable Other Impacts to access this report.');
      }
      if (changes.name !== undefined && !changes.name.trim()) throw new WorkspaceWriteError('validation-failed', 'Enter a nonblank report name.');
      if (changes.dataQualityReportSettings !== undefined && report.facilityReportType !== 'dataQuality') {
        throw new WorkspaceWriteError('validation-failed', 'These settings belong to a Data Quality report.');
      }
      let updated = { ...report, ...(changes.name !== undefined ? { name: changes.name.trim() } : {}) };
      if (changes.emissionFactorsReportSettings !== undefined) {
        if (report.facilityReportType !== 'emissionFactors') {
          throw new WorkspaceWriteError('validation-failed', 'These settings belong to an Emission Factors report.');
        }
        updated = { ...updated, emissionFactorsReportSettings:
          mergeFacilityEmissionFactorsSettings(report.emissionFactorsReportSettings, changes.emissionFactorsReportSettings) };
      }
      if (changes.analysisReportSettings !== undefined && report.facilityReportType !== 'analysis') {
        throw new WorkspaceWriteError('validation-failed', 'These settings belong to a facility Analysis report.');
      }
      if (changes.modelingReportSettings !== undefined && report.facilityReportType !== 'modeling') {
        throw new WorkspaceWriteError('validation-failed', 'These settings belong to a facility Modeling report.');
      }
      if (changes.analysisItemId !== undefined || changes.analysisReportSettings !== undefined || changes.modelingReportSettings !== undefined) {
        if (!['analysis', 'modeling', 'savings', 'costSavings'].includes(report.facilityReportType)) throw new WorkspaceWriteError('validation-failed', 'This report does not use an analysis selection.');
        if (changes.analysisItemId !== undefined) {
          if (changes.analysisItemId !== null) {
            const analysis = (await tx.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', accountGuid))
              .find(item => item.guid === changes.analysisItemId && item.facilityId === facilityGuid && ['energy', 'water'].includes(item.analysisCategory));
            if (!analysis) throw new WorkspaceWriteError('validation-failed', 'Choose an available analysis belonging to this facility.');
            if (!analysisReportCompatible('facility', report.facilityReportType, analysis)) throw new WorkspaceWriteError('validation-failed', 'Choose a compatible analysis belonging to this facility.');
          }
          updated = { ...updated, analysisItemId: changes.analysisItemId ?? undefined };
        }
        if (changes.analysisReportSettings) updated = { ...updated,
          analysisReportSettings: mergeFacilityAnalysisSettings(report.analysisReportSettings, changes.analysisReportSettings) };
        if (changes.modelingReportSettings) updated = { ...updated,
          modelingReportSettings: mergeFacilityModelingSettings(report.modelingReportSettings, changes.modelingReportSettings) };
      }
      if (report.facilityReportType === 'dataQuality') {
        const patch = changes.dataQualityReportSettings ?? {};
        const settings = mergeFacilityDataQualitySettings(report.dataQualityReportSettings, patch);
        const analyses = await tx.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', accountGuid);
        const meters = await tx.getAllByIndex<IdbUtilityMeter>('utilityMeter', 'accountId', accountGuid);
        const predictors = await tx.getAllByIndex<IdbPredictor>('predictor', 'accountId', accountGuid);
        const owned = (item: { accountId: string; facilityId: string; guid: string }, id: string) =>
          item.guid === id && item.accountId === accountGuid && item.facilityId === facilityGuid;
        if ((patch.selectedAnalysisItemId && !analyses.some(item => owned(item, patch.selectedAnalysisItemId!) && ['energy', 'water'].includes(item.analysisCategory)))
          || patch.selectedMeterIds?.some(id => !meters.some(item => owned(item, id)))
          || patch.selectedPredictorIds?.some(id => !predictors.some(item => owned(item, id)))) {
          throw new WorkspaceWriteError('validation-failed', 'Choose available source items belonging to this facility.');
        }
        const selection = resolveDataQualitySelection({ accountGuid, facilityGuid, settings, facilityAnalyses: analyses, meters, predictors });
        settings.missingSelection = !selection.valid;
        const selectionChanged = patch.selectedMode !== undefined || patch.selectedAnalysisItemId !== undefined
          || patch.selectedMeterIds !== undefined || patch.selectedPredictorIds !== undefined;
        updated = { ...updated, dataQualityReportSettings: settings,
          ...(selectionChanged ? { analysisItemId: settings.selectedMode === 'analysis' ? settings.selectedAnalysisItemId : undefined } : {}) };
      }
      if (JSON.stringify(updated) !== JSON.stringify(report)) {
        updated = { ...updated, modifiedDate: new Date() };
        await tx.put('facilityReports', updated);
      }
      return updated;
  }

  async deleteFacilityReport(report: IdbFacilityReport, activeAccountGuid: string): Promise<number> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'facility report');
    await firstValueFrom(this.facilityReportDb.deleteWithObservable(report.id));
    return report.id;
  }

  async bulkDeleteFacilityReports(reports: readonly IdbFacilityReport[], activeAccountGuid: string): Promise<number> {
    reports.forEach(report => this.assertOwnership(report.accountId, activeAccountGuid, 'facility report'));
    return this.transactions.runTransaction(['facilityReports'], 'readwrite', async transaction => {
      let deleted = 0;
      for (const report of reports) {
        if (report.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'Facility report is missing its IndexedDB id.');
        }
        await transaction.deleteByKey('facilityReports', report.id);
        deleted++;
      }
      return deleted;
    });
  }

  // ---------------------------------------------------------------------------
  // Account reports
  // ---------------------------------------------------------------------------

  async addAccountReport(report: IdbAccountReport, activeAccountGuid: string): Promise<IdbAccountReport> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'account report');
    return firstValueFrom(this.accountReportDb.addWithObservable({ ...report }));
  }

  async updateAccountReport(report: IdbAccountReport, activeAccountGuid: string): Promise<IdbAccountReport> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'account report');
    return firstValueFrom(this.accountReportDb.updateWithObservable({ ...report }));
  }

  /** Read the latest records and commit a report edit and its optional hidden pair together. */
  async updateAccountReportSetup(reportGuid: string, changes: AccountReportSetupChanges, accountGuid: string): Promise<AccountReportSetupResult> {
    return this.transactions.runTransaction(['accounts', 'facilities', 'accountReports', 'accountAnalysisItems', 'analysisItems'], 'readwrite',
      transaction => this.applyAccountReportSetup(transaction, reportGuid, changes, accountGuid));
  }

  /** Runs only inside the caller's declared native transaction. */
  async applyAccountReportSetup(transaction: IndexedDbTransactionContext, reportGuid: string,
    changes: AccountReportSetupChanges, accountGuid: string): Promise<AccountReportSetupResult> {
      const account = (await transaction.getAll<IdbAccount>('accounts')).find(item => item.guid === accountGuid);
      const reports = await transaction.getAllByIndex<IdbAccountReport>('accountReports', 'accountId', accountGuid);
      const report = reports.find(item => item.guid === reportGuid);
      if (!account || account.id === undefined || !report || report.id === undefined) {
        throw new WorkspaceWriteError('validation-failed', 'The report or its account is no longer available.');
      }
      if (!account.displayEmissions && ['betterClimate', 'accountEmissionFactors'].includes(report.reportType)) {
        throw new WorkspaceWriteError('validation-failed', 'Enable Other Impacts in Account Goals to access this report type.');
      }
      if (changes.name !== undefined && !changes.name.trim()) throw new WorkspaceWriteError('validation-failed', 'Enter a nonblank report name.');
      let updated = { ...report, ...(changes.name !== undefined ? { name: changes.name.trim() } : {}) };
      if (changes.startYear !== undefined || changes.endYear !== undefined) {
        if (report.reportType !== 'accountEmissionFactors') throw new WorkspaceWriteError('validation-failed', 'These year settings belong to an account Emission Factors report.');
        for (const field of ['startYear', 'endYear'] as const) {
          const year = changes[field];
          if (year === undefined) continue;
          if (year !== null && !validEmissionFactorYear(year)) throw new WorkspaceWriteError('validation-failed', 'Enter a valid emission-factor year.');
          updated = { ...updated, [field]: year ?? undefined };
        }
      }
      if (changes.reportYear !== undefined || changes.betterPlants !== undefined) {
        if (!['betterPlants', 'analysis', 'performance'].includes(report.reportType) || (changes.betterPlants !== undefined && report.reportType !== 'betterPlants')) {
          throw new WorkspaceWriteError('validation-failed', 'These settings do not belong to this report type.');
        }
        if (changes.reportYear !== undefined) {
          if (changes.reportYear !== null && (!Number.isInteger(changes.reportYear) || changes.reportYear < 1800 || changes.reportYear > 9999)) {
            throw new WorkspaceWriteError('validation-failed', 'Enter a valid report year.');
          }
          updated = { ...updated, reportYear: changes.reportYear ?? undefined };
        }
        if (changes.betterPlants) {
          const options = { ...report.betterPlantsReportSetup };
          for (const [key, value] of Object.entries(changes.betterPlants)) {
            if (value === undefined) continue;
            const booleans = ['includeFacilityNames', 'includeAllYears', 'includePerformanceTable'];
            const metrics = ['baselineYearWaterPilotGoal', 'reportYearWaterPilotGoal'];
            const notes = ['baselineAdjustmentNotes', 'modificationNotes', 'methodologyNotes'];
            const valid = booleans.includes(key) ? typeof value === 'boolean'
              : metrics.includes(key) ? value === null || (typeof value === 'number' && Number.isFinite(value))
              : notes.includes(key) ? value === null || typeof value === 'string' : false;
            if (!valid) throw new WorkspaceWriteError('validation-failed', 'A Better Plants setting is invalid.');
            options[key] = value ?? undefined;
          }
          updated = { ...updated, betterPlantsReportSetup: options };
        }
      }
      if (changes.performance !== undefined) {
        if (report.reportType !== 'performance') throw new WorkspaceWriteError('validation-failed', 'These settings belong to a Performance report.');
        const options = { ...updated.performanceReportSetup };
        const inheritedSavingsCharts = options.includeSavings ?? true;
        const inheritedContributionCharts = options.includeContribution ?? true;
        const inheritedFacilityGraphs = (options.includeFacilitySavingsChart ?? inheritedSavingsCharts)
          || (options.includeFacilityContributionChart ?? inheritedContributionCharts);
        const inheritedGroupGraphs = (options.includeGroupSavingsChart ?? inheritedSavingsCharts)
          || (options.includeGroupContributionChart ?? inheritedContributionCharts);
        const booleans = ['includeOverview', 'includeFacilityPerformanceDetails', 'includeUtilityPerformanceDetails', 'includeGroupPerformanceDetails',
          'includeOverviewMetrics', 'includeOverviewContributions', 'includeOverviewWaterfall', 'includeOverviewRankedChart',
          'includeUtilityTable', 'includeUtilitySavingsChart', 'includeUtilityContributionChart',
          'includeFacilityTable', 'includeFacilitySavingsChart', 'includeFacilityContributionChart', 'includeFacilityRankings',
          'includeGroupTable', 'includeGroupSavingsChart', 'includeGroupContributionChart', 'includeGroupRankings',
          'includeFacilityHeatmap', 'includeFacilityFocusedTrend', 'includeGroupBreakdown', 'includeGroupRankedChart',
          'includeUtilityActualTable', 'includeUtilityAdjustedTable', 'includeUtilitySavingsTable', 'includeUtilityContributionTable',
          'includeFacilityActualTable', 'includeFacilityAdjustedTable', 'includeFacilitySavingsHeatmap', 'includeFacilityContributionHeatmap',
          'includeGroupActualTable', 'includeGroupAdjustedTable', 'includeGroupSavingsTable', 'includeGroupContributionTable',
          'groupPerformanceByYear', 'includeActual', 'includeAdjusted', 'includeContribution', 'includeSavings', 'includeTopPerformersTable'];
        for (const [key, value] of Object.entries(changes.performance)) {
          if (value === undefined) continue;
          const valid = key === 'numberOfTopPerformers' ? Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10
            : booleans.includes(key) && typeof value === 'boolean';
          if (!valid) throw new WorkspaceWriteError('validation-failed', 'A Performance setting is invalid.');
          options[key] = value;
        }
        // Keep the formerly coupled views unchanged when a legacy trend/metric choice is edited.
        for (const [scope, keys, inherited] of [
          ['Facility', ['includeFacilityHeatmap', 'includeFacilityFocusedTrend'], inheritedFacilityGraphs],
          ['Group', ['includeGroupBreakdown', 'includeGroupRankedChart'], inheritedGroupGraphs]
        ] as const) {
          if (['includeSavings', 'includeContribution', `include${scope}SavingsChart`, `include${scope}ContributionChart`]
            .some(key => changes.performance[key] !== undefined)) {
            for (const key of keys) if (options[key] === undefined) options[key] = inherited;
          }
        }
        // Older reports used metric switches for charts too. Once those table-column switches
        // are edited, retain the previous chart choices unless the command edits them explicitly.
        if (changes.performance.includeSavings !== undefined) {
          for (const key of ['includeUtilitySavingsChart', 'includeFacilitySavingsChart', 'includeGroupSavingsChart']) {
            if (options[key] === undefined) options[key] = inheritedSavingsCharts;
          }
        }
        if (changes.performance.includeContribution !== undefined) {
          for (const key of ['includeUtilityContributionChart', 'includeFacilityContributionChart', 'includeGroupContributionChart']) {
            if (options[key] === undefined) options[key] = inheritedContributionCharts;
          }
        }
        updated = { ...updated, performanceReportSetup: options };
      }
      if (changes.modeling !== undefined) {
        if (report.reportType !== 'analysis') throw new WorkspaceWriteError('validation-failed', 'These settings belong to a Modeling report.');
        const options = { ...updated.analysisReportSetup };
        for (const [key, value] of Object.entries(changes.modeling)) {
          if (value === undefined) continue;
          if (!['includeProblemsInformation', 'includeExecutiveSummary', 'includeDataValidationTables'].includes(key) || typeof value !== 'boolean') {
            throw new WorkspaceWriteError('validation-failed', 'A Modeling setting is invalid.');
          }
          options[key] = value;
        }
        updated = { ...updated, analysisReportSetup: options };
      }
      const selectedAnalyses: IdbAccountAnalysisItem[] = [];
      if (changes.analysis !== undefined) {
        const key = accountReportAnalysisSetupKey(report.reportType);
        if (!key) throw new WorkspaceWriteError('validation-failed', 'This report does not use an analysis selection.');
        let selected: IdbAccountAnalysisItem | undefined;
        if (changes.analysis) {
          const choice = changes.analysis;
          const accountAnalyses = await transaction.getAllByIndex<IdbAccountAnalysisItem>('accountAnalysisItems', 'accountId', accountGuid);
          const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'accountId', accountGuid);
          const singleFacility = account.isSingleFacilityCompany === true && facilities.length === 1;
          if (choice.scope === 'account') {
            if (singleFacility) throw new WorkspaceWriteError('validation-failed', 'Choose a facility analysis for this single-facility account.');
            selected = accountAnalyses.find(item => item.guid === choice.analysisGuid);
          } else {
            const facility = facilities.find(item => item.guid === choice.facilityGuid);
            const analysis = (await transaction.getAllByIndex<IdbAnalysisItem>('analysisItems', 'accountId', accountGuid))
              .find(item => item.guid === choice.analysisGuid && item.facilityId === choice.facilityGuid);
            if (!singleFacility || !facility || !analysis || !accountReportAnalysisIsEligible(analysis)) {
              throw new WorkspaceWriteError('validation-failed', 'The selected facility analysis is no longer available for this report.');
            }
            const candidates = singleFacilityAnalysisPairCandidates(accountAnalyses, facility.guid, analysis.guid);
            const currentGuid = accountReportAnalysisGuid(report);
            const activeGuid = analysis.analysisCategory === 'water' ? account.selectedWaterAnalysisId : account.selectedEnergyAnalysisId;
            const existing = candidates.find(item => item.guid === currentGuid) ?? candidates.find(item => item.guid === activeGuid) ?? candidates[0];
            selected = existing;
            if (!existing || !singleFacilityAnalysisPairIsCurrent(existing, facility, analysis)) {
              selected = buildSingleFacilityAnalysisPair(account, facility, analysis, existing);
              if (existing?.id !== undefined) await transaction.put('accountAnalysisItems', selected);
              else selected.id = Number(await transaction.add('accountAnalysisItems', selected));
            }
          }
          if (!selected || !accountReportAnalysisIsEligible(selected)) throw new WorkspaceWriteError('validation-failed', 'Choose an available source-energy or water analysis.');
          // A reused record may be newer than this window's workspace snapshot.
          selectedAnalyses.push(selected);
        }
        updated = { ...updated, [key]: { ...updated[key], analysisItemId: selected?.guid },
          ...(selected && report.reportType !== 'accountSavings' ? { baselineYear: selected.baselineYear } : {}) };
      }
      if (JSON.stringify(updated) !== JSON.stringify(report)) {
        updated = { ...updated, modifiedDate: new Date() };
        await transaction.put('accountReports', updated);
      }
      return { report: updated, accountAnalyses: selectedAnalyses };
  }

  async deleteAccountReport(report: IdbAccountReport, activeAccountGuid: string): Promise<number> {
    this.assertOwnership(report.accountId, activeAccountGuid, 'account report');
    await firstValueFrom(this.accountReportDb.deleteWithObservable(report.id));
    return report.id;
  }

  async bulkDeleteAccountReports(reports: readonly IdbAccountReport[], activeAccountGuid: string): Promise<number> {
    reports.forEach(report => this.assertOwnership(report.accountId, activeAccountGuid, 'account report'));
    return this.transactions.runTransaction(['accountReports'], 'readwrite', async transaction => {
      let deleted = 0;
      for (const report of reports) {
        if (report.id === undefined) {
          throw new WorkspaceWriteError('validation-failed', 'Account report is missing its IndexedDB id.');
        }
        await transaction.deleteByKey('accountReports', report.id);
        deleted++;
      }
      return deleted;
    });
  }

  // ---------------------------------------------------------------------------
  // Report cascade operations
  // ---------------------------------------------------------------------------

  /**
   * Strips the given group from all account reports that reference it
   * (betterClimate and dataOverview report types).
   */
  async updateReportsRemoveGroup(groupId: string): Promise<void> {
    for (const report of this.accountWorkspaceStore.accountReports()) {
      let changed = false;
      let updated: IdbAccountReport = { ...report };
      if (report.reportType === 'betterClimate' && report.betterClimateReportSetup?.includedFacilityGroups) {
        const updatedGroups = report.betterClimateReportSetup.includedFacilityGroups.map(fg => {
          const filtered = fg.groups.filter(g => g.groupId !== groupId);
          if (filtered.length !== fg.groups.length) { changed = true; }
          return { ...fg, groups: filtered };
        });
        updated = {
          ...updated,
          betterClimateReportSetup: { ...report.betterClimateReportSetup, includedFacilityGroups: updatedGroups }
        };
      }
      if (report.reportType === 'dataOverview' && report.dataOverviewReportSetup?.includedFacilities) {
        const updatedFacilities = report.dataOverviewReportSetup.includedFacilities.map(fg => {
          const filtered = fg.includedGroups.filter(g => g.groupId !== groupId);
          if (filtered.length !== fg.includedGroups.length) { changed = true; }
          return { ...fg, includedGroups: filtered };
        });
        updated = {
          ...updated,
          dataOverviewReportSetup: { ...report.dataOverviewReportSetup, includedFacilities: updatedFacilities }
        };
      }
      if (changed) {
        await firstValueFrom(this.accountReportDb.updateWithObservable(updated));
      }
    }
  }

  /**
   * Strips the given facility from all account reports that reference it
   * (dataOverview and betterClimate included-facility lists).
   */
  async updateReportsRemoveFacility(facilityId: string): Promise<void> {
    for (const report of this.accountWorkspaceStore.accountReports()) {
      const doFacilities = report.dataOverviewReportSetup?.includedFacilities ?? [];
      const filteredDo = doFacilities.filter(f => f.facilityId !== facilityId);
      const bcGroups = report.betterClimateReportSetup?.includedFacilityGroups ?? [];
      const filteredBc = bcGroups.filter(f => f.facilityId !== facilityId);
      const doChanged = filteredDo.length !== doFacilities.length;
      const bcChanged = filteredBc.length !== bcGroups.length;
      if (!doChanged && !bcChanged) { continue; }
      const updated: IdbAccountReport = {
        ...report,
        dataOverviewReportSetup: { ...report.dataOverviewReportSetup, includedFacilities: filteredDo },
        betterClimateReportSetup: report.betterClimateReportSetup
          ? { ...report.betterClimateReportSetup, includedFacilityGroups: filteredBc }
          : report.betterClimateReportSetup
      };
      await firstValueFrom(this.accountReportDb.updateWithObservable(updated));
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private assertOwnership(entityAccountGuid: string | undefined, activeAccountGuid: string, label: string): void {
    if (entityAccountGuid && entityAccountGuid !== activeAccountGuid) {
      throw new WorkspaceWriteError(
        'cross-account-entity',
        `${label} belongs to account ${entityAccountGuid}, not the active account ${activeAccountGuid}.`
      );
    }
  }
}
