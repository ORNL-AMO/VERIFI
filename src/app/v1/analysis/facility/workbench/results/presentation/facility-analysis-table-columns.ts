import { AnalysisGroup, AnalysisGroupPredictorVariable, AnalysisTableColumns } from '@data/models/analysis';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { getSelectedRegressionModel } from '@shared/shared-analysis/calculations/regression-model-recovery';

export function visibleTablePredictors(columns: AnalysisTableColumns): AnalysisGroupPredictorVariable[] {
  return columns.predictors.filter(item => item.display).map(item => item.predictor);
}

export function productionVariablesInUse(predictors: readonly AnalysisGroupPredictorVariable[]): Set<string> {
  return new Set(predictors.filter(predictor => predictor.productionInAnalysis).map(predictor => predictor.id));
}

export function monthlyModelPredictors(group: AnalysisGroup | undefined): readonly string[] {
  if (group?.analysisType === 'regression' && group.isGeneratedModel) {
    return (getSelectedRegressionModel(group)?.predictorVariables ?? []).map(predictor => predictor.id);
  }
  switch (group?.analysisType) {
    case 'regression':
    case 'energyIntensity':
    case 'modifiedEnergyIntensity':
      return [...productionVariablesInUse(group.predictorVariables ?? [])];
    default:
      return [];
  }
}

export function facilityPredictorOptions(predictors: readonly IdbPredictor[]): AnalysisGroupPredictorVariable[] {
  return predictors.map(predictor => ({
    id: predictor.guid,
    name: predictor.name,
    unit: predictor.unit,
    production: predictor.production,
    productionInAnalysis: false,
    regressionCoefficient: predictor.regressionCoefficient
  }));
}
