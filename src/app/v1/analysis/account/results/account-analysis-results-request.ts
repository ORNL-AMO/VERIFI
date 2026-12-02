import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbPredictorData } from '@data/models/idbModels/predictorData';
import { IdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { AccountAnalysisResultsWorkerRequest } from '@platform/web-workers/account-analysis-results-worker.contract';
import { analysisDependencyClosure } from '@app/v1/analysis/facility/workbench/results/calculation/facility-analysis-results-request';

export function buildAccountAnalysisResultsRequest(
  analysis: IdbAccountAnalysisItem,
  snapshot: AccountWorkspaceSnapshot,
  reportYear?: number
): AccountAnalysisResultsWorkerRequest {
  return structuredClone(projectAccountAnalysisResultsInputs(analysis, snapshot, reportYear));
}

/** Project readonly inputs for immediate calculation or posting to a Worker. */
export function projectAccountAnalysisResultsInputs(
  analysis: IdbAccountAnalysisItem,
  snapshot: AccountWorkspaceSnapshot,
  reportYear?: number
): AccountAnalysisResultsWorkerRequest {
  const selected = (analysis.facilityAnalysisItems ?? []).flatMap(link => {
    if (!link.analysisItemId || link.analysisItemId === 'skip') return [];
    const item = snapshot.facilityAnalyses.find(candidate => candidate.guid === link.analysisItemId && candidate.facilityId === link.facilityId);
    return item ? [item] : [];
  });
  const dependencyByGuid = new Map<string, IdbAnalysisItem>();
  selected.forEach(item => analysisDependencyClosure(item, snapshot.facilityAnalyses).forEach(dependency => dependencyByGuid.set(dependency.guid, dependency)));
  const facilityGuids = new Set(selected.map(item => item.facilityId));
  const groupGuids = new Set([...dependencyByGuid.values()].flatMap(item => item.groups ?? []).map(group => group.idbGroupId));
  const predictorGuids = new Set([...dependencyByGuid.values()]
    .flatMap(item => item.groups ?? [])
    .flatMap(group => [
      ...(group.predictorVariables ?? []),
      ...(group.models?.find(model => model.modelId === group.selectedModelId)?.predictorVariables ?? [])
    ]).map(predictor => predictor.id));
  const meters = snapshot.meters.filter(meter => facilityGuids.has(meter.facilityId) && groupGuids.has(meter.groupId));
  const meterGuids = new Set(meters.map(meter => meter.guid));
  return {
    accountAnalysisItem: analysis,
    account: snapshot.account,
    accountFacilities: snapshot.facilities.filter(facility => facilityGuids.has(facility.guid)),
    accountPredictorEntries: snapshot.predictorData.filter(entry => facilityGuids.has(entry.facilityId) && predictorGuids.has(entry.predictorId)),
    allAccountAnalysisItems: [...dependencyByGuid.values()],
    calculateAllMonthlyData: true,
    meters,
    meterData: snapshot.meterData.filter(entry => meterGuids.has(entry.meterId)),
    accountPredictors: snapshot.predictors.filter(predictor => facilityGuids.has(predictor.facilityId) && predictorGuids.has(predictor.guid)),
    reportYear
  };
}

export type AccountAnalysisReadingJsonCache = WeakMap<Readonly<IdbPredictorData | IdbUtilityMeterData>, string>;

/** Reuse reading JSON only for readonly records from the workspace snapshot. */
export function accountAnalysisResultsFingerprint(
  request: AccountAnalysisResultsWorkerRequest,
  readingJsonCache?: AccountAnalysisReadingJsonCache
): string {
  const setupJson = stableCalculationObjectJson({
    accountAnalysis: request.accountAnalysisItem,
    account: request.account,
    facilities: request.accountFacilities,
    facilityAnalyses: request.allAccountAnalysisItems,
    predictors: request.accountPredictors,
    meters: request.meters,
    calculateAllMonthlyData: request.calculateAllMonthlyData,
    reportYear: request.reportYear
  });
  const predictorDataJson = calculationReadingsJson(request.accountPredictorEntries, readingJsonCache);
  const meterDataJson = calculationReadingsJson(request.meterData, readingJsonCache);
  const serialized = `[${setupJson},${predictorDataJson},${meterDataJson}]`;
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index++) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${request.accountAnalysisItem.guid}:${(hash >>> 0).toString(16)}:${serialized.length}`;
}

const DISPLAY_ONLY_KEYS = new Set(['name', 'createdDate', 'modifiedDate', 'checked', 'isAnalysisVisited', 'dataCheckReviews']);

function calculationReadingsJson(
  readings: readonly Readonly<IdbPredictorData | IdbUtilityMeterData>[],
  cache: AccountAnalysisReadingJsonCache | undefined
): string {
  return `[${readings.map(reading => {
    const cached = cache?.get(reading);
    if (cached !== undefined) return cached;
    const serialized = stableCalculationObjectJson(reading);
    cache?.set(reading, serialized);
    return serialized;
  }).sort().join(',')}]`;
}

function stableCalculationJson(value: unknown): string | undefined {
  if (Array.isArray(value)) return `[${value.map(item => stableCalculationJson(item) ?? 'null').sort().join(',')}]`;
  if (value && typeof value === 'object') {
    return stableCalculationObjectJson(value);
  }
  return JSON.stringify(value);
}

function stableCalculationObjectJson(value: object): string {
  const record = value as Record<string, unknown>;
  const fields: string[] = [];
  for (const key of Object.keys(record).sort()) {
    const nested = record[key];
    if (nested === undefined || DISPLAY_ONLY_KEYS.has(key) || (key === 'id' && typeof nested === 'number')) continue;
    const serialized = stableCalculationJson(nested);
    if (serialized !== undefined) fields.push(`${JSON.stringify(key)}:${serialized}`);
  }
  return `{${fields.join(',')}}`;
}
