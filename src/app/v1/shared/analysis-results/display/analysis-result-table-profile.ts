import { AnalysisGroupPredictorVariable } from '@data/models/analysis';
import { AnalysisResultColumnId } from '../columns/analysis-result-columns';
import { AnalysisResultTablePeriod, AnalysisResultTableProfile } from './analysis-results-display.service';

const aggregateMetrics = {
  annual: ['actualEnergy', 'adjusted', 'totalSavingsPercentImprovement', 'annualSavingsPercentImprovement'],
  monthly: ['actualEnergy', 'adjusted', 'savings', 'rolling12MonthImprovement']
} as const satisfies Record<AnalysisResultTablePeriod, readonly AnalysisResultColumnId[]>;

export function analysisResultTableProfile(scope: 'group' | 'facility' | 'account', period: AnalysisResultTablePeriod,
  predictorScopeId = '', predictors: readonly AnalysisGroupPredictorVariable[] = [],
  defaultPredictors: ReadonlySet<string> = new Set()): AnalysisResultTableProfile {
  const metrics = aggregateMetrics[period];
  return {
    id: `${scope}:${period}`,
    period,
    defaultMetrics: scope === 'group' ? [...metrics, period === 'annual' ? 'savings' : 'modeledEnergy'] : metrics,
    legacySource: scope === 'account' ? 'account' : undefined,
    predictorScopeId,
    predictors,
    defaultPredictors
  };
}
