import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { getSelectedRegressionModel } from '@shared/shared-analysis/calculations/regression-model-recovery';

export function facilitySavingsPredictors(analysis: IdbAnalysisItem | undefined) {
  const included = (analysis?.groups ?? []).filter(group => !['skip', 'skipAnalysis'].includes(group.analysisType));
  const variables = included.flatMap(group => [...(group.predictorVariables ?? []), ...(getSelectedRegressionModel(group)?.predictorVariables ?? [])]);
  const byGuid = new Map<string, typeof variables[number]>();
  for (const variable of variables) {
    const current = byGuid.get(variable.id);
    if (!current || (!current.productionInAnalysis && variable.productionInAnalysis)) byGuid.set(variable.id, variable);
  }
  return [...byGuid.values()];
}
