import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { BackupFile } from '@data/models/backup-file';
import { getSelectedRegressionModel } from '@shared/shared-analysis/calculations/regression-model-recovery';
import { prepareProductionReports } from './production-backup-reports';

// The web and desktop release before the v1 rollout uses backup data version 1.
export const PRODUCTION_BACKUP_RELEASE = '0.16.4-beta';

export type ProductionAccountBackup = Omit<BackupFile,
  'dataVersion' | 'backupFileType' | 'homeDashboards' | 'homeOwners' | 'savedVisualizations'> & {
  dataVersion: 1;
  backupFileType: 'Account';
};

export interface PreparedProductionAccountBackup {
  readonly backup: ProductionAccountBackup;
  readonly warnings: readonly string[];
}

export class ProductionBackupError extends Error {}

/** Validate the original inputs before the full backup builder can repair stale model links. */
export function validateProductionAnalysisPredictors(snapshot: Pick<AccountWorkspaceSnapshot, 'facilityAnalyses' | 'facilities' | 'predictors'>): void {
  const facilityNames = new Map(snapshot.facilities.map(facility => [facility.guid, facility.name]));
  const predictors = new Map(snapshot.predictors.map(predictor => [predictor.guid, predictor]));
  for (const analysis of snapshot.facilityAnalyses) {
    for (const group of analysis.groups ?? []) {
      const model = getSelectedRegressionModel(group);
      const variables = [...(group.predictorVariables ?? []), ...(model?.predictorVariables ?? [])];
      const missing = variables.find(variable => variable.id && predictors.get(variable.id)?.facilityId !== analysis.facilityId);
      if (missing) {
        const facility = facilityNames.get(analysis.facilityId) ?? analysis.facilityId;
        throw new ProductionBackupError(`Analysis “${analysis.name}” in ${facility} needs predictor “${missing.name || missing.id}” in the same facility. Restore the predictor or update the analysis before exporting.`);
      }
    }
  }
}

/** Project the detached snapshot into the contract of the released importer. */
export function prepareProductionAccountBackup(source: BackupFile): PreparedProductionAccountBackup {
  if (source.backupFileType !== 'Account') {
    throw new ProductionBackupError('Open Account Settings to export an entire account for production.');
  }
  validateProductionRelationships(source);

  const warnings: string[] = [];
  if (source.homeDashboards?.length || source.homeOwners?.length) {
    warnings.push('Home dashboards and their settings stay in the full v1 backup.');
  }
  if (source.savedVisualizations?.length) {
    warnings.push('Saved visualizations stay in the full v1 backup.');
  }
  if (source.account.isSingleFacilityCompany || source.account.portfolioFacilityOrder?.length) {
    warnings.push('The v1 single-facility workspace preference and portfolio ordering stay in the full v1 backup.');
  }
  if (source.account.statusWarningDismissals?.length || source.account.expectedRangeSettings?.enabled === false
    || source.account.weatherGapSettings || source.facilities.some(facility => facility.weatherGapSettings
      || facility.expectedRangeSettings?.useAccountSettings === false)
    || source.predictorDataV2.some(reading => reading.weatherSourceEvidence)) {
    warnings.push('V1 status warning dismissals, custom expected-range and weather-gap settings, and weather-gap evidence stay in the full v1 backup.');
  }
  if (source.meters.some(meter => meter.displayEnergyUnit !== undefined || meter.displayEnergyIsSource !== undefined)) {
    warnings.push('Custom meter display units and site/source display settings stay in the full v1 backup. Meter readings retain their recorded units and values.');
  }
  if (source.accountAnalysisItems.some(analysis => analysis.dataCheckReviews?.length)
    || source.facilityAnalysisItems.some(analysis => analysis.dataCheckReviews?.length)) {
    warnings.push('V1 analysis data-check reviews stay in the full v1 backup.');
  }
  if (source.facilityAnalysisItems.some(analysis => analysis.hasBanking && analysis.bankedAnalysisItemId)) {
    warnings.push('To keep links between banked analyses, import the entire account. Production does not restore these links when importing selected facilities.');
  }
  if (new Set(source.facilities.map(facility => facility.name)).size < source.facilities.length) {
    warnings.push('This account has facilities with the same name. Restore the entire account, or give each facility a unique name in v1 and export again before using selective restore.');
  }
  const reports = prepareProductionReports(source, warnings);
  const {
    isSingleFacilityCompany, portfolioFacilityOrder, statusWarningDismissals,
    expectedRangeSettings, weatherGapSettings, ...account
  } = source.account;
  return {
    warnings,
    backup: {
      dataVersion: 1,
      origin: 'VERIFI',
      backupFileType: 'Account',
      timeStamp: source.timeStamp,
      dataBackupId: source.dataBackupId,
      account,
      facility: undefined,
      facilities: source.facilities.map(({ expectedRangeSettings, weatherGapSettings, floorAreaUnit, ...facility }) => facility),
      meters: source.meters.map(({ displayEnergyUnit, displayEnergyIsSource, ...meter }) => meter),
      meterData: source.meterData,
      groups: source.groups,
      predictors: source.predictors,
      predictorData: source.predictorData,
      predictorDataV2: source.predictorDataV2.map(({ weatherSourceEvidence, ...reading }) => reading),
      accountAnalysisItems: source.accountAnalysisItems.map(({ dataCheckReviews, ...analysis }) => analysis),
      facilityAnalysisItems: source.facilityAnalysisItems.map(({ dataCheckReviews, ...analysis }) => analysis),
      accountReports: reports.accountReports,
      facilityReports: reports.facilityReports,
      customEmissionsItems: source.customEmissionsItems,
      customFuels: source.customFuels,
      customGWPs: source.customGWPs,
      facilityEnergyUseGroups: source.facilityEnergyUseGroups,
      facilityEnergyUseEquipment: source.facilityEnergyUseEquipment.map(equipment => ({
        ...equipment,
        utilityMeterGroupIds: equipment.utilityMeterGroupIds ?? []
      }))
    }
  };
}

interface OwnedRecord {
  guid: string;
  accountId: string;
  facilityId?: string;
  name?: string;
}

function validateProductionRelationships(source: BackupFile): void {
  const facilities = indexRecords(source.facilities, 'facility', source.account.guid);
  const location = (item: OwnedRecord): string => {
    const facility = facilities.get(item.facilityId);
    return facility ? ` in ${facility.name}` : '';
  };
  const facilityRecords = <T extends OwnedRecord>(items: readonly T[], label: string): Map<string, T> => {
    const indexed = indexRecords(items, label, source.account.guid);
    for (const item of items) {
      if (!facilities.has(item.facilityId)) {
        throw new ProductionBackupError(`The ${label} “${item.name || item.guid}” refers to a missing facility. Restore its facility before exporting.`);
      }
    }
    return indexed;
  };
  const requireLink = (item: OwnedRecord, label: string, target: OwnedRecord | undefined, targetLabel: string): void => {
    if (!target || target.facilityId !== item.facilityId) {
      throw new ProductionBackupError(`The ${label} “${item.name || item.guid}”${location(item)} needs a valid ${targetLabel} in the same facility. Restore or correct that link before exporting.`);
    }
  };
  const requireSerializableReading = (reading: OwnedRecord, label: string, values: object = reading): void => {
    const invalidField = Object.entries(values).find(([, value]) => typeof value === 'number' && !Number.isFinite(value))?.[0];
    if (invalidField) {
      throw new ProductionBackupError(`The ${label} “${reading.guid}”${location(reading)} has an invalid numeric value (${invalidField}). Correct the reading before exporting.`);
    }
  };

  const meters = facilityRecords(source.meters, 'meter');
  const groups = facilityRecords(source.groups, 'meter group');
  const predictors = facilityRecords(source.predictors, 'predictor');
  const equipmentGroups = facilityRecords(source.facilityEnergyUseGroups, 'energy-use group');
  const analyses = facilityRecords(source.facilityAnalysisItems, 'analysis');
  indexRecords(source.accountAnalysisItems, 'account analysis', source.account.guid);
  facilityRecords(source.meterData, 'meter reading');
  facilityRecords(source.predictorDataV2, 'predictor reading');
  facilityRecords(source.facilityEnergyUseEquipment, 'equipment record');
  for (const meter of source.meters) {
    if (meter.groupId) requireLink(meter, 'meter', groups.get(meter.groupId), 'meter group');
  }
  for (const reading of source.meterData) {
    const label = `meter reading for ${reading.month}/${reading.day}/${reading.year}`;
    const meter = meters.get(reading.meterId);
    requireLink(reading, label, meter, 'meter');
    requireSerializableReading(reading, label);
    if (reading.charges != null && !Array.isArray(reading.charges)) {
      throw new ProductionBackupError(`The ${label} “${reading.guid}”${location(reading)} has invalid detailed charges. Correct the bill before exporting.`);
    }
    reading.charges?.forEach((charge, index) => {
      const chargeLabel = `${label}, bill charge ${index + 1}`;
      const chargeGuid = charge?.chargeGuid;
      const definitions = Array.isArray(meter.charges) ? meter.charges.filter(definition => definition?.guid === chargeGuid) : [];
      if (typeof chargeGuid !== 'string' || !chargeGuid.trim() || definitions.length !== 1) {
        throw new ProductionBackupError(`The ${chargeLabel} “${reading.guid}” for meter “${meter.name || meter.guid}”${location(reading)} needs one matching meter charge definition. Correct the meter charges or update the bill before exporting.`);
      }
      requireSerializableReading(reading, chargeLabel, charge);
    });
  }
  for (const reading of source.predictorDataV2) {
    const label = `predictor reading for ${reading.month}/${reading.year}`;
    requireLink(reading, label, predictors.get(reading.predictorId), 'predictor');
    requireSerializableReading(reading, label);
  }
  for (const equipment of source.facilityEnergyUseEquipment) {
    requireLink(equipment, 'equipment record', equipmentGroups.get(equipment.energyUseGroupId), 'energy-use group');
    for (const groupId of equipment.utilityMeterGroupIds ?? []) {
      requireLink(equipment, 'equipment record', groups.get(groupId), 'meter group');
    }
  }
  for (const analysis of source.facilityAnalysisItems) {
    if (analysis.hasBanking && analysis.bankedAnalysisItemId) {
      requireLink(analysis, 'analysis', analyses.get(analysis.bankedAnalysisItemId), 'banked analysis');
    }
    for (const group of analysis.groups) {
      if (group.idbGroupId) requireLink(analysis, 'analysis', groups.get(group.idbGroupId), 'meter group');
      for (const predictor of group.predictorVariables) {
        if (predictor.id) requireLink(analysis, 'analysis', predictors.get(predictor.id), 'predictor');
      }
      for (const model of group.models ?? []) {
        for (const predictor of model.predictorVariables) {
          if (predictor.id) requireLink(analysis, 'model', predictors.get(predictor.id), 'predictor');
        }
      }
    }
  }
  for (const analysis of source.accountAnalysisItems) {
    for (const link of analysis.facilityAnalysisItems) {
      const facility = facilities.get(link.facilityId);
      if (!facility) {
        throw new ProductionBackupError(`The account analysis “${analysis.name}” refers to a missing facility. Update its facility selection before exporting.`);
      }
      if (link.analysisItemId && link.analysisItemId !== 'skip' && analyses.get(link.analysisItemId)?.facilityId !== facility.guid) {
        throw new ProductionBackupError(`The account analysis “${analysis.name}” needs a valid analysis for ${facility.name}. Update its analysis selection before exporting.`);
      }
    }
  }
  // Selective restore can retain the same GUID under distinct local keys. Production
  // copies these account-owned records without remapping their GUIDs.
  for (const records of [source.customEmissionsItems, source.customFuels, source.customGWPs]) {
    for (const item of records) requireAccountOwner(item, 'custom data record', source.account.guid);
  }
}

function indexRecords<T extends OwnedRecord>(items: readonly T[], label: string, accountId: string): Map<string, T> {
  const records = new Map<string, T>();
  for (const item of items) {
    requireAccountOwner(item, label, accountId);
    if (typeof item.guid !== 'string' || !item.guid.trim() || records.has(item.guid)) {
      throw new ProductionBackupError(`The ${label} “${item.name || item.guid}” has a missing or duplicate identifier. Restore the record with a unique identifier before exporting.`);
    }
    records.set(item.guid, item);
  }
  return records;
}

function requireAccountOwner(item: OwnedRecord, label: string, accountId: string): void {
  if (item.accountId !== accountId) {
    throw new ProductionBackupError(`The ${label} “${item.name || item.guid}” belongs to a different account. Correct its ownership before exporting.`);
  }
}
