import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { getSelectedRegressionModel } from '@shared/shared-analysis/calculations/regression-model-recovery';

export function savingsPredictors(analysis: Pick<IdbAnalysisItem, 'groups'> | undefined) {
  const variables = (analysis?.groups ?? []).flatMap(group => {
    const configured = group.predictorVariables ?? [];
    const usesPredictors = !['absoluteEnergyConsumption', 'skip', 'skipAnalysis'].includes(group.analysisType);
    const predictors = usesPredictors ? configured : configured.map(variable => ({ ...variable, productionInAnalysis: false }));
    const modelOptions = getSelectedRegressionModel(group)?.predictorVariables ?? [];
    return [...predictors, ...modelOptions.map(variable => ({ ...variable, productionInAnalysis: false }))];
  });
  const byGuid = new Map<string, typeof variables[number]>();
  for (const variable of variables) {
    const current = byGuid.get(variable.id);
    if (!current || (!current.productionInAnalysis && variable.productionInAnalysis)) byGuid.set(variable.id, variable);
  }
  return [...byGuid.values()];
}
