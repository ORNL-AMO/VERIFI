import type { EnergyUsesImportPreview, EnergyUsesWorkbook } from './energy-uses/energy-uses-excel-import.service';
import { WorkBook } from "xlsx"
import { IdbFacility } from "@data/models/idbModels/facility"
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter"
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData"
import { IdbUtilityMeterGroup } from "@data/models/idbModels/utilityMeterGroup"
import { IdbPredictor } from "@data/models/idbModels/predictor"
import { IdbPredictorData } from "@data/models/idbModels/predictorData"
import { IdbFacilityEnergyUseGroup } from "@data/models/idbModels/facilityEnergyUseGroups"
import { IdbFacilityEnergyUseEquipment } from "@data/models/idbModels/facilityEnergyUseEquipment"

export interface FileReference {
  name: string,
  // type: '.csv' | '.xlsx',
  file: File,
  dataSubmitted: boolean,
  id: string,
  workbook: WorkBook,
  isTemplate: boolean,
  isTreasureHuntTemplate: boolean,
  selectedWorksheetName: string,
  selectedWorksheetData: Array<Array<string>>,
  columnGroups: Array<ColumnGroup>,
  meterFacilityGroups: Array<FacilityGroup>,
  predictorFacilityGroups: Array<FacilityGroup>,
  headerMap: Array<any>,
  importFacilities: Array<IdbFacility>,
  meters: Array<IdbUtilityMeter>,
  meterData: Array<IdbUtilityMeterData>,
  // predictorEntries: Array<IdbPredictorEntry>,
  predictors: Array<IdbPredictor>,
  predictorData: Array<IdbPredictorData>,
  skipExistingReadingsMeterIds: Array<string>
  skipExistingPredictorFacilityIds: Array<string>,
  newMeterGroups: Array<IdbUtilityMeterGroup>,
  selectedFacilityId: string,
  isFootprintToolTemplate?: boolean,
  facilityEnergyUseGroups: Array<IdbFacilityEnergyUseGroup>,
  facilityEnergyUseEquipment: Array<IdbFacilityEnergyUseEquipment>
}

export function getEmptyFileReference(): FileReference {
  return {
    name: '',
    file: undefined,
    dataSubmitted: false,
    id: undefined,
    workbook: undefined,
    isTemplate: false,
    isTreasureHuntTemplate: false,
    selectedWorksheetName: '',
    selectedWorksheetData: [],
    columnGroups: [],
    headerMap: [],
    meterFacilityGroups: [],
    predictorFacilityGroups: [],
    importFacilities: [],
    meters: [],
    meterData: [],
    predictors: [],
    predictorData: [],
    skipExistingReadingsMeterIds: [],
    skipExistingPredictorFacilityIds: [],
    newMeterGroups: [],
    selectedFacilityId: undefined,
    facilityEnergyUseGroups: [],
    facilityEnergyUseEquipment: []
  };
}

export interface ColumnGroup {
  groupLabel: string,
  groupItems: Array<ColumnItem>,
  id: string,
  dragDropClass?: string
}

export type ColumnTarget = 'Worksheet Columns' | 'Meters' | 'Predictors' | 'Date';

export interface FacilityGroup {
  facilityId: string,
  groupItems: Array<ColumnItem>,
  facilityName: string,
  color: string
}

export interface ColumnItem {
  index: number,
  value: string,
  id: string,
  sourceColumn?: string,
  duplicateHeader?: boolean,
  isProductionPredictor?: boolean,
  isExisting?: boolean
  // fileName?: string
}


export interface ParsedTemplate {
  importFacilities: Array<IdbFacility>,
  importMeters: Array<IdbUtilityMeter>,
  predictors: Array<IdbPredictor>,
  predictorData: Array<IdbPredictorData>,
  meterData: Array<IdbUtilityMeterData>,
  newGroups: Array<IdbUtilityMeterGroup>,
  energyUseGroups: Array<IdbFacilityEnergyUseGroup>,
  energyUseEquipment: Array<IdbFacilityEnergyUseEquipment>
}

export type TemplateVersion = "V1" | "V2" | "V3" | "ETH" | "Non-template" | "Footprint-tool";

export type ImportFileKind = 'verifi-v1' | 'verifi-v2' | 'verifi-v3' |
  'energy-treasure-hunt' | 'general-workbook' | 'footprint-tool' | 'energy-uses-template';

export type ImportWorkflowKind = 'template' | 'general-workbook' | 'footprint' | 'energy-uses';

export type ImportFileStatus = 'queued' | 'ready' | 'invalid' | 'importing' | 'completed';

export type ImportFindingSeverity = 'error' | 'warning' | 'info';

export interface ImportValidationFinding {
  severity: ImportFindingSeverity;
  message: string;
  action?: string;
  sheet?: string;
  row?: number;
  field?: string;
}

export interface ImportOriginContext {
  returnUrl?: string;
}

interface ImportFileDraftBase extends FileReference {
  status: ImportFileStatus;
  findings: ImportValidationFinding[];
  completedSteps: string[];
  invalidMeterReadingsAcknowledged: boolean;
  excludedMeterReadingIds: Array<number | string>;
  skipExistingPredictorIds: string[];
  invalidPredictorReadingsAcknowledged: boolean;
  excludedPredictorReadingIds: Array<number | string>;
}

export interface TemplateImportFileDraft extends ImportFileDraftBase {
  kind: 'verifi-v1' | 'verifi-v2' | 'verifi-v3' | 'energy-treasure-hunt';
}

export interface GeneralWorkbookImportFileDraft extends ImportFileDraftBase {
  kind: 'general-workbook';
  meterSourceColumns?: Map<string, ColumnItem>;
  predictorSourceColumns?: Map<string, ColumnItem>;
}

export interface FootprintImportFileDraft extends ImportFileDraftBase {
  kind: 'footprint-tool';
}

export interface EnergyUsesTemplateImportFileDraft extends ImportFileDraftBase {
  kind: 'energy-uses-template';
  energyUses: {
    workbook: EnergyUsesWorkbook;
    year: number | null;
    skippedRows: number[];
    preview?: EnergyUsesImportPreview;
    recoverySummary?: ImportCommitSummary;
    requiresWorkspaceRefresh?: boolean;
  };
}

export type ImportFileDraft = TemplateImportFileDraft | GeneralWorkbookImportFileDraft | FootprintImportFileDraft | EnergyUsesTemplateImportFileDraft;

export interface ImportCommitRequest {
  accountGuid: string;
  draftId: string;
  kind: ImportFileKind;
  facilities: IdbFacility[];
  meterGroups: IdbUtilityMeterGroup[];
  meters: IdbUtilityMeter[];
  meterReadings: IdbUtilityMeterData[];
  predictors: IdbPredictor[];
  predictorReadings: IdbPredictorData[];
  energyUseGroups: IdbFacilityEnergyUseGroup[];
  energyUseEquipment: IdbFacilityEnergyUseEquipment[];
  skipExistingReadingsMeterIds: string[];
  skipExistingPredictorIds: string[];
  excludedMeterReadingIds: Array<number | string>;
  invalidMeterReadingsAcknowledged: boolean;
  excludedPredictorReadingIds: Array<number | string>;
  invalidPredictorReadingsAcknowledged: boolean;
}

export interface ImportCommitSummary {
  affectedFacilityGuids: string[];
  added: ImportEntityCounts;
  updated: ImportEntityCounts;
  skippedMeterReadings: number;
  excludedInvalidMeterReadings: number;
  skippedPredictorReadings: number;
  excludedInvalidPredictorReadings: number;
}

export interface ImportEntityCounts {
  facilities: number;
  meterGroups: number;
  meters: number;
  meterReadings: number;
  predictors: number;
  predictorReadings: number;
  energyUseGroups: number;
  energyUseEquipment: number;
}
