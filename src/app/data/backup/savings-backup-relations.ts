import type { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import type { GuidPair } from './status-warning-dismissal-remap';

export function remapSavingsBackupPredictors(report: IdbFacilityReport, predictors: readonly GuidPair[]): void {
  const columns = report.savingsReportSettings?.analysisTableColumns;
  if (report.facilityReportType !== 'savings' || !Array.isArray(columns?.predictors)) return;
  const remapped = new Map(predictors.map(pair => [pair.oldId, pair.newId]));
  for (const selection of columns.predictors) {
    const id = remapped.get(selection?.predictor?.id);
    if (id) selection.predictor.id = id;
  }
}
