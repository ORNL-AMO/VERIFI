import { AnalysisTableColumns } from '@data/models/analysis';
import { validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/sharedSavingsReport';
import { AnalysisReportSettings, DataQualityReportSettings, ModelingReportSettings, EmissionFactorsReportSettings, SavingsFacilityReportSettings,
  getAnalysisReportSettings, getDataQualityReportSettings, getModelingReportSettings, getSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { validEmissionFactorYear } from '@domain/reports/emission-factors/emission-factors-period';
import { WorkspaceWriteError } from './workspace-commands.models';

/** Omitted fields survive concurrent edits; null explicitly clears a selection. */
export interface FacilityReportSetupChanges {
  readonly name?: string;
  readonly analysisItemId?: string | null;
  readonly analysisReportSettings?: Partial<Omit<AnalysisReportSettings, 'analysisTableColumns' | 'reportYear'>> & {
    readonly reportYear?: number | null;
    readonly analysisTableColumns?: Partial<AnalysisTableColumns>;
  };
  readonly dataQualityReportSettings?: DataQualityReportSetupChanges;
  readonly modelingReportSettings?: Partial<Omit<ModelingReportSettings, 'reportYear'>> & { readonly reportYear?: number | null };
  readonly savingsReportSettings?: Partial<Omit<SavingsFacilityReportSettings, 'endMonth' | 'endYear' | 'analysisTableColumns'>> & {
    readonly endMonth?: number | null;
    readonly endYear?: number | null;
    readonly analysisTableColumns?: Partial<AnalysisTableColumns>;
  };
  readonly emissionFactorsReportSettings?: { readonly startYear?: number | null; readonly endYear?: number | null };
}

export function mergeFacilitySavingsSettings(saved: SavingsFacilityReportSettings | undefined,
  changes: NonNullable<FacilityReportSetupChanges['savingsReportSettings']>): SavingsFacilityReportSettings {
  const defaults = getSavingsReportSettings();
  const settings = { ...defaults, ...saved };
  const invalidSetting = () => { throw new WorkspaceWriteError('validation-failed', 'A Savings report setting is invalid.'); };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (key === 'endMonth' || key === 'endYear') {
      const valid = key === 'endMonth' ? validSavingsEndMonth : validSavingsEndYear;
      if (value !== null && !valid(value)) invalidSetting();
      settings[key] = value === null ? undefined : value as number;
    } else if (key === 'analysisTableColumns') {
      settings.analysisTableColumns = mergeResultColumns(defaults.analysisTableColumns, saved?.analysisTableColumns, value, invalidSetting);
    } else {
      if (!Object.hasOwn(defaults, key) || typeof value !== 'boolean') invalidSetting();
      Object.assign(settings, { [key]: value });
    }
  }
  return settings;
}

export function mergeFacilityModelingSettings(saved: ModelingReportSettings,
  changes: FacilityReportSetupChanges['modelingReportSettings']): ModelingReportSettings {
  const defaults = getModelingReportSettings();
  const settings = { ...defaults, ...saved };
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (value === undefined) continue;
    const invalidSetting = () => { throw new WorkspaceWriteError('validation-failed', 'A Modeling report setting is invalid.'); };
    if (key === 'reportYear') {
      if (value !== null && (!Number.isInteger(value) || Number(value) < 1800 || Number(value) > 9999)) invalidSetting();
      settings.reportYear = value === null ? undefined : value as number;
    } else {
      if (!Object.hasOwn(defaults, key) || typeof value !== 'boolean') invalidSetting();
      Object.assign(settings, { [key]: value });
    }
  }
  return settings;
}

export function mergeFacilityEmissionFactorsSettings(saved: EmissionFactorsReportSettings,
  changes: FacilityReportSetupChanges['emissionFactorsReportSettings']): EmissionFactorsReportSettings {
  const settings = { ...saved };
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (value === undefined) continue;
    if (!['startYear', 'endYear'].includes(key) || (value !== null && !validEmissionFactorYear(value))) {
      throw new WorkspaceWriteError('validation-failed', 'An Emission Factors report year is invalid.');
    }
    settings[key] = value === null ? undefined : value;
  }
  return settings;
}

export type DataQualityReportSetupChanges = Partial<Omit<DataQualityReportSettings,
  'missingSelection' | 'selectedAnalysisItemId' | 'selectedMeterIds' | 'selectedPredictorIds'>> & {
  readonly selectedAnalysisItemId?: string | null;
  readonly selectedMeterIds?: readonly string[];
  readonly selectedPredictorIds?: readonly string[];
};

export function mergeFacilityDataQualitySettings(saved: DataQualityReportSettings,
  changes: DataQualityReportSetupChanges): DataQualityReportSettings {
  const settings = structuredClone(saved ?? getDataQualityReportSettings());
  const defaults = getDataQualityReportSettings();
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (value === undefined) continue;
    const invalidSetting = () => { throw new WorkspaceWriteError('validation-failed', 'A Data Quality report setting is invalid.'); };
    if (key === 'selectedAnalysisItemId') {
      if (value !== null && (typeof value !== 'string' || !value.trim())) invalidSetting();
      settings.selectedAnalysisItemId = value === null ? undefined : value as string;
    } else if (key === 'selectedMeterIds' || key === 'selectedPredictorIds') {
      if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id.trim())) invalidSetting();
      settings[key] = [...new Set(value as string[])];
    } else if (key === 'selectedMode') {
      if (value !== 'analysis' && value !== 'manual') invalidSetting();
      settings.selectedMode = value as DataQualityReportSettings['selectedMode'];
    } else {
      if (!Object.hasOwn(defaults, key) || key === 'missingSelection' || typeof value !== 'boolean') invalidSetting();
      Object.assign(settings, { [key]: value });
    }
  }
  return settings;
}

export function mergeFacilityAnalysisSettings(saved: AnalysisReportSettings, changes: FacilityReportSetupChanges['analysisReportSettings']): AnalysisReportSettings {
  const defaults = getAnalysisReportSettings();
  const settings = { ...defaults, ...saved, analysisTableColumns: { ...defaults.analysisTableColumns, ...saved?.analysisTableColumns } };
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (value === undefined) continue;
    if (key === 'reportYear') {
      if (value !== null && (!Number.isInteger(value) || Number(value) < 1800 || Number(value) > 9999)) invalid();
      settings.reportYear = value === null ? undefined : value as number;
    } else if (key === 'analysisTableColumns') {
      settings.analysisTableColumns = mergeResultColumns(defaults.analysisTableColumns, saved?.analysisTableColumns, value, invalid);
    } else {
      if (!Object.hasOwn(defaults, key) || typeof value !== 'boolean') invalid();
      settings[key] = value;
    }
  }
  return settings;
}

function mergeResultColumns(defaults: AnalysisTableColumns, saved: AnalysisTableColumns | undefined, changes: unknown,
  invalidSetting: () => never): AnalysisTableColumns {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) invalidSetting();
  const settings = { ...defaults, ...saved };
  for (const [column, selected] of Object.entries(changes)) {
    if (selected === undefined) continue;
    if (!Object.hasOwn(defaults, column)) invalidSetting();
    if (column === 'predictors') {
      if (!Array.isArray(selected) || selected.some(item => !item?.predictor || typeof item.predictor.id !== 'string'
        || typeof item.display !== 'boolean' || typeof item.usedInAnalysis !== 'boolean')) invalidSetting();
    } else if (column === 'predictorGroupId') {
      if (selected !== null && typeof selected !== 'string') invalidSetting();
    } else if (typeof selected !== 'boolean') invalidSetting();
    settings[column] = selected === null ? undefined : structuredClone(selected);
  }
  return settings;
}

function invalid(): never { throw new WorkspaceWriteError('validation-failed', 'A facility analysis report setting is invalid.'); }
