import { normalizeFacilityFloorArea } from '@data/models/facility-floor-area';
import { IdbSavedVisualization } from '@data/models/idbModels/savedVisualization';
import { savedVisualizationEnvelopeError, savedVisualizationFacilityGuid, savedVisualizationForFacilityExport } from '@data/visualizations/saved-visualization-record';
import { Injectable } from '@angular/core';
import { BackupFile } from '@data/models/backup-file';
import { FutureDataVersionError, InvalidDataVersionError, validateDataVersion } from '@data/indexedDB/data-migrations/data-migration.errors';
import { DATA_MIGRATIONS } from '@data/indexedDB/data-migrations/data-migration.registry';
import { CURRENT_DATA_VERSION, MigrationData } from '@data/indexedDB/data-migrations/data-migration.models';
import { StatusWarningDismissal } from '@data/models/status-warning-dismissal';
import { normalizeVisualizationAnalysisGroup } from './visualization-backup';
import { energyUseBackupReferencesError } from './energy-use-backup-relations';
import { IdbHomeDashboard } from '@data/models/idbModels/homeDashboard';
import { IdbHomeOwner } from '@data/models/idbModels/homeOwner';
import { homeBackupRelationshipsError } from './home-backup';

export type PreparedBackupFile = BackupFile & { dataVersion: typeof CURRENT_DATA_VERSION; savedVisualizations: IdbSavedVisualization[];
  homeDashboards: IdbHomeDashboard[]; homeOwners: IdbHomeOwner[];
  skippedPredictorReadingsByFacility?: ReadonlyMap<string, number> };

export function skippedPredictorReadingsNotice(...backups: PreparedBackupFile[]): string {
  let count = 0;
  for (const backup of backups) {
    for (const skipped of backup.skippedPredictorReadingsByFacility?.values() ?? []) count += skipped;
  }
  if (!count) return '';
  const summary = count === 1
    ? '1 predictor reading cannot be restored because it does not identify a predictor in the backup.'
    : `${count} predictor readings cannot be restored because they do not identify a predictor in the backup.`;
  return summary + ' In older accounts, these may be leftover readings from an earlier version of VERIFI.' +
    ' Skipping them may have no effect on your current work. After importing, check that the predictor data and analyses you rely on are complete.';
}

export class InvalidBackupError extends Error {
  constructor(message = 'Selected file is not a valid VERIFI backup.') {
    super(message);
    this.name = 'InvalidBackupError';
  }
}

export class FutureBackupVersionError extends Error {
  constructor(readonly dataVersion: number) {
    super('This backup was created by a newer version of VERIFI. Update VERIFI before importing it.');
    this.name = 'FutureBackupVersionError';
  }
}

export class BackupMigrationError extends Error {
  constructor(readonly cause: unknown) {
    super('VERIFI could not migrate this backup to the current data version.');
    this.name = 'BackupMigrationError';
  }
}

export class BackupRelationshipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupRelationshipError';
  }
}

const COLLECTION_FIELDS = [
  'facilities', 'meters', 'meterData', 'groups', 'accountReports', 'accountAnalysisItems',
  'facilityAnalysisItems', 'predictorData', 'predictorDataV2', 'predictors',
  'customEmissionsItems', 'customFuels', 'customGWPs', 'facilityReports',
  'facilityEnergyUseGroups', 'facilityEnergyUseEquipment', 'savedVisualizations', 'homeDashboards', 'homeOwners'
] as const;

@Injectable({ providedIn: 'root' })
export class BackupPreparationService {
  prepare(input: unknown): PreparedBackupFile {
    const backup = this.cloneAndValidateEnvelope(input);
    let version: number;
    try {
      version = backup.dataVersion === undefined ? 0 : validateDataVersion(backup.dataVersion);
    } catch (error) {
      if (error instanceof InvalidDataVersionError) {
        throw new InvalidBackupError('This VERIFI backup has an invalid data version.');
      }
      throw error;
    }
    if (version > CURRENT_DATA_VERSION) {
      throw new FutureBackupVersionError(version);
    }

    try {
      let data = backupToMigrationData(backup);
      while (version < CURRENT_DATA_VERSION) {
        const migration = DATA_MIGRATIONS.find(item => item.fromVersion === version);
        if (!migration) { throw new Error(`No migration exists for backup data version ${version}.`); }
        data = migration.migrate(data).data;
        version = migration.toVersion;
      }
      applyMigrationDataToBackup(backup, data);
    } catch (error) {
      if (error instanceof FutureDataVersionError) { throw new FutureBackupVersionError(error.dataVersion); }
      throw new BackupMigrationError(error);
    }

    sanitizeMachineLocalAccountFields(backup);
    // Legacy backups may omit optional links; persisted consumers require an array.
    for (const equipment of backup.facilityEnergyUseEquipment) {
      equipment.utilityMeterGroupIds ??= [];
    }
    backup.dataVersion = CURRENT_DATA_VERSION;
    if (backup.backupFileType === 'Facility') backup.savedVisualizations = (backup.savedVisualizations ?? []).map(record =>
      savedVisualizationFacilityGuid(record, [backup.facility]) === backup.facility.guid ? savedVisualizationForFacilityExport(record, backup.facility.guid) : record);
    const skipped = validateCoreRelationships(backup);
    const prepared = backup as PreparedBackupFile;
    if (skipped.size) prepared.skippedPredictorReadingsByFacility = skipped;
    return prepared;
  }

  extractFacility(backup: PreparedBackupFile, facilityGuid: string): PreparedBackupFile {
    if (backup.backupFileType !== 'Account') {
      throw new InvalidBackupError('Selective facility import requires an account backup.');
    }
    const facility = backup.facilities.find(item => item.guid === facilityGuid);
    if (!facility) { throw new InvalidBackupError('The selected facility is not present in this backup.'); }
    const extracted = this.prepare({
      ...structuredClone(backup),
      backupFileType: 'Facility', account: undefined, facilities: [], facility,
      meters: backup.meters.filter(item => item.facilityId === facilityGuid),
      meterData: backup.meterData.filter(item => item.facilityId === facilityGuid),
      groups: backup.groups.filter(item => item.facilityId === facilityGuid),
      facilityAnalysisItems: backup.facilityAnalysisItems.filter(item => item.facilityId === facilityGuid),
      predictorData: backup.predictorData.filter(item => item.facilityId === facilityGuid),
      predictorDataV2: backup.predictorDataV2.filter(item => item.facilityId === facilityGuid),
      predictors: backup.predictors.filter(item => item.facilityId === facilityGuid),
      facilityReports: backup.facilityReports.filter(item => item.facilityId === facilityGuid),
      facilityEnergyUseGroups: backup.facilityEnergyUseGroups.filter(item => item.facilityId === facilityGuid),
      facilityEnergyUseEquipment: backup.facilityEnergyUseEquipment.filter(item => item.facilityId === facilityGuid),
      savedVisualizations: backup.savedVisualizations.filter(item => savedVisualizationFacilityGuid(item, backup.facilities) === facilityGuid).map(item => savedVisualizationForFacilityExport(item, facilityGuid)),
      homeDashboards: backup.homeDashboards.filter(item => item.facilityId === facilityGuid),
      homeOwners: backup.homeOwners.filter(item => item.facilityId === facilityGuid),
      accountReports: [], accountAnalysisItems: []
    });
    const skipped = backup.skippedPredictorReadingsByFacility?.get(facilityGuid);
    if (skipped) extracted.skippedPredictorReadingsByFacility = new Map([[facilityGuid, skipped]]);
    return extracted;
  }

  private cloneAndValidateEnvelope(input: unknown): BackupFile {
    if (!input || typeof input !== 'object') { throw new InvalidBackupError(); }
    const backup = structuredClone(input) as Record<string, unknown>;
    if (backup.origin !== 'VERIFI' || (backup.backupFileType !== 'Account' && backup.backupFileType !== 'Facility')) {
      throw new InvalidBackupError();
    }
    delete backup['skippedPredictorReadingsByFacility'];
    if (backup.backupFileType === 'Account' && (!backup.account || typeof backup.account !== 'object')) {
      throw new InvalidBackupError('This account backup does not contain an account record.');
    }
    if (backup.backupFileType === 'Account') {
      const account = backup.account as Record<string, unknown>;
      account['statusWarningDismissals'] = normalizeStatusWarningDismissals(account['statusWarningDismissals']);
    }
    if (backup.backupFileType === 'Facility' && (!backup.facility || typeof backup.facility !== 'object')) {
      throw new InvalidBackupError('This facility backup does not contain a facility record.');
    }
    for (const field of COLLECTION_FIELDS) {
      if (backup[field] === undefined) { backup[field] = []; }
      if (!Array.isArray(backup[field])) {
        throw new InvalidBackupError(`The backup collection "${field}" is invalid.`);
      }
    }
    return backup as unknown as BackupFile;
  }
}

function normalizeStatusWarningDismissals(value: unknown): StatusWarningDismissal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const dismissal = item as Record<string, unknown>;
    if (typeof dismissal['findingId'] !== 'string'
      || typeof dismissal['evidenceSignature'] !== 'string'
      || typeof dismissal['discardedAt'] !== 'string') {
      return [];
    }
    return [{
      findingId: dismissal['findingId'],
      evidenceSignature: dismissal['evidenceSignature'],
      discardedAt: dismissal['discardedAt']
    }];
  });
}

export function backupToMigrationData(backup: BackupFile): MigrationData {
  return {
    accounts: backup.backupFileType === 'Account' ? [backup.account] : [],
    facilities: backup.backupFileType === 'Account' ? backup.facilities : [backup.facility],
    meters: backup.meters,
    meterData: backup.meterData,
    meterGroups: backup.groups,
    deprecatedPredictorData: backup.predictorData,
    predictors: backup.predictors,
    predictorData: backup.predictorDataV2,
    facilityAnalyses: backup.facilityAnalysisItems,
    accountAnalyses: backup.accountAnalysisItems,
    accountReports: backup.accountReports,
    facilityReports: backup.facilityReports,
    customEmissions: backup.customEmissionsItems,
    customFuels: backup.customFuels,
    customGWPs: backup.customGWPs,
    energyUseGroups: backup.facilityEnergyUseGroups,
    savedVisualizations: backup.savedVisualizations ?? [],
    homeDashboards: backup.homeDashboards ?? [],
    homeOwners: backup.homeOwners ?? [],
    energyUseEquipment: backup.facilityEnergyUseEquipment
  };
}

function applyMigrationDataToBackup(backup: BackupFile, data: MigrationData): void {
  if (backup.backupFileType === 'Account') {
    backup.account = data.accounts[0];
    backup.facilities = data.facilities.map(normalizeFacilityFloorArea);
  } else {
    backup.facility = normalizeFacilityFloorArea(data.facilities[0]);
  }
  backup.meters = data.meters;
  backup.meterData = data.meterData;
  backup.groups = data.meterGroups;
  backup.predictorData = data.deprecatedPredictorData;
  backup.predictors = data.predictors;
  backup.predictorDataV2 = data.predictorData;
  backup.facilityAnalysisItems = data.facilityAnalyses;
  backup.accountAnalysisItems = data.accountAnalyses;
  backup.accountReports = data.accountReports;
  backup.facilityReports = data.facilityReports;
  backup.customEmissionsItems = data.customEmissions;
  backup.customFuels = data.customFuels;
  backup.customGWPs = data.customGWPs;
  backup.facilityEnergyUseGroups = data.energyUseGroups;
  backup.facilityEnergyUseEquipment = data.energyUseEquipment;
  backup.savedVisualizations = data.savedVisualizations;
  backup.homeDashboards = data.homeDashboards;
  backup.homeOwners = data.homeOwners;
}

function validateCoreRelationships(backup: BackupFile): ReadonlyMap<string, number> {
  const visualizationGuids = new Set<string>();
  for (const [index, record] of (backup.savedVisualizations ?? []).entries()) {
    const error = savedVisualizationEnvelopeError(record);
    if (error) throw new BackupRelationshipError(`Visualization ${index + 1}: ${error}`);
    if (visualizationGuids.has(record.guid)) throw new BackupRelationshipError(`Visualization ${index + 1} has a duplicate identity.`);
    visualizationGuids.add(record.guid);
  }
  const facilities = backup.backupFileType === 'Account' ? backup.facilities : [backup.facility];
  const facilityIds = new Set(facilities.map(item => item.guid));
  const groupIds = new Set(backup.groups.map(item => item.guid));
  const meterIds = new Set(backup.meters.map(item => item.guid));
  const predictorsById = new Map(backup.predictors.map(item => [item.guid, item]));
  const predictorIds = new Set(predictorsById.keys());
  const rootAccountId = backup.backupFileType === 'Account' ? backup.account.guid : backup.facility.accountId;
  const homeError = homeBackupRelationshipsError(rootAccountId, facilities, backup.homeDashboards ?? [], backup.homeOwners ?? [],
    backup.backupFileType === 'Facility' ? backup.facility.guid : undefined);
  if (homeError) throw new BackupRelationshipError(homeError);
  const accountOwned = [
    ...backup.meters, ...backup.meterData, ...backup.groups, ...backup.predictorData,
    ...backup.predictors, ...backup.predictorDataV2, ...backup.facilityAnalysisItems,
    ...backup.accountAnalysisItems, ...backup.accountReports, ...backup.facilityReports,
    ...backup.customEmissionsItems, ...backup.customFuels, ...backup.customGWPs,
    ...backup.facilityEnergyUseGroups, ...backup.facilityEnergyUseEquipment, ...(backup.savedVisualizations ?? []),
    ...(backup.homeDashboards ?? []), ...(backup.homeOwners ?? [])
  ];

  if (backup.backupFileType === 'Account') {
    requireAll(backup.facilities, item => item.accountId === rootAccountId, 'A facility does not belong to the backup account.');
  }
  requireAll(accountOwned, item => item.accountId === rootAccountId, 'A record does not belong to the backup account.');

  const facilityOwned = [
    ...backup.meters, ...backup.meterData, ...backup.groups, ...backup.predictorData, ...backup.predictors,
    ...backup.predictorDataV2, ...backup.facilityAnalysisItems, ...backup.facilityReports,
    ...backup.facilityEnergyUseGroups, ...backup.facilityEnergyUseEquipment
  ];
  if (backup.backupFileType === 'Facility' && (backup.savedVisualizations ?? []).some(item => savedVisualizationFacilityGuid(item, facilities) !== backup.facility.guid)) {
    throw new BackupRelationshipError('A facility backup cannot own account visualizations.');
  }
  requireAll(facilityOwned, item => facilityIds.has(item.facilityId), 'A record references a facility that is not in the backup.');
  requireAll(backup.meters, meter => !meter.groupId || groupIds.has(meter.groupId), 'A meter references a missing meter group.');
  requireAll(backup.meterData, reading => meterIds.has(reading.meterId), 'A meter reading references a missing meter.');
  const skipped = new Map<string, number>();
  backup.predictorDataV2 = backup.predictorDataV2.filter(reading => {
    const predictor = typeof reading.predictorId === 'string' && reading.predictorId.trim()
      ? predictorsById.get(reading.predictorId) : undefined;
    if (predictor) {
      if (predictor.facilityId !== reading.facilityId) {
        throw new BackupRelationshipError('A predictor reading references a predictor in another facility.');
      }
      return true;
    }
    skipped.set(reading.facilityId, (skipped.get(reading.facilityId) ?? 0) + 1);
    return false;
  });
  for (const equipment of backup.facilityEnergyUseEquipment) {
    const error = energyUseBackupReferencesError(equipment, backup.facilityEnergyUseGroups, backup.groups);
    if (error) throw new BackupRelationshipError(error);
  }

  for (const analysis of backup.facilityAnalysisItems) {
    const facility = facilities.find(item => item.guid === analysis.facilityId);
    analysis.groups = (analysis.groups ?? []).map(group => {
      if (group.idbGroupId && !groupIds.has(group.idbGroupId)) {
        throw new BackupRelationshipError('An analysis references a missing meter group.');
      }
      return normalizeVisualizationAnalysisGroup(group, analysis.guid, predictorIds, facility, analysis.baselineYear, backup.savedVisualizations ?? []);
    });
  }
  return skipped;
}

function requireAll<T>(items: Array<T>, predicate: (item: T) => boolean, message: string): void {
  if (!items.every(predicate)) { throw new BackupRelationshipError(message); }
}

function sanitizeMachineLocalAccountFields(backup: BackupFile): void {
  if (backup.backupFileType !== 'Account') {
    return;
  }
  delete backup.account.dataBackupFilePath;
  delete backup.account.dataBackupId;
  delete backup.account.lastBackup;
}
