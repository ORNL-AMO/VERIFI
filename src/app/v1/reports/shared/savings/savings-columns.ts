import type { FormControl, FormGroup } from '@angular/forms';
import { AnalysisGroupPredictorVariable, AnalysisTableColumns } from '@data/models/analysis';

export type SavingsColumnControls = FormGroup<{ [K in keyof AnalysisTableColumns]: FormControl<AnalysisTableColumns[K]> }>;

export function savingsPredictorSelections(variables: readonly AnalysisGroupPredictorVariable[], columns: AnalysisTableColumns) {
  const previous = new Map(columns.predictors?.map(option => [option.predictor.id, option.display]));
  return variables.map(predictor => ({
    predictor,
    display: previous.get(predictor.id) ?? (!!columns.productionVariables && !!predictor.productionInAnalysis),
    usedInAnalysis: !!predictor.productionInAnalysis
  }));
}
