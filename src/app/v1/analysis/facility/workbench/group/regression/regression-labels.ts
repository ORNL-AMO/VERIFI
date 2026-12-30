import type { AnalysisCategory, JStatRegressionModel } from '@data/models/analysis';

export function modeledQuantityLabel(category: AnalysisCategory | undefined): string {
  return category === 'water' ? 'Modeled Water' : 'Modeled Energy';
}

export function regressionModelReviewStatus(model: JStatRegressionModel, hasWarnings: boolean) {
  if (!model.isValid || !model.SEPValidationPass) return { label: 'Review required', tone: 'warning' } as const;
  if (hasWarnings) return { label: 'Model has warnings', tone: 'warning' } as const;
  return { label: 'Valid model', tone: 'success' } as const;
}
