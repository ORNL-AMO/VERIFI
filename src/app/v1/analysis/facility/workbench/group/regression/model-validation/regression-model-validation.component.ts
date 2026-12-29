import { Component, computed, input, output } from '@angular/core';
import { AnalysisGroup, SEPValidation } from '@data/models/analysis';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { AnalysisChartsModule } from '@app/v1/shared/analysis-results/chart/analysis-charts.module';
import { AnalysisModelComparisonData } from '@app/v1/shared/analysis-results/model-comparison-chart/analysis-model-comparison-chart.view';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { RegressionModelValidationState } from '../regression-model-validation.service';
import { formatRegressionNumber } from '@app/v1/analysis/facility/regression-number-format';

interface PredictorRangeLimit {
  readonly flag: 'modelMinValid' | 'modelMaxValid' | 'modelMinus3StdDevValid' | 'modelPlus3StdDevValid';
  readonly direction: 'lower' | 'upper';
  readonly name: string;
  readonly affectsResult?: true;
}

const PREDICTOR_RANGE_MEASURES: readonly {
  label: string;
  field: 'meanReportYear' | 'meanBaselineYear' | 'modelMin' | 'modelMax' | 'modelMinus3StdDev' | 'modelPlus3StdDev';
  limit?: PredictorRangeLimit;
}[] = [
  { label: 'Mean for the latest complete year', field: 'meanReportYear' },
  { label: 'Mean for the baseline year', field: 'meanBaselineYear' },
  { label: 'Model minimum', field: 'modelMin', limit: { flag: 'modelMinValid', direction: 'lower', name: 'the model minimum' } },
  { label: 'Model maximum', field: 'modelMax', limit: { flag: 'modelMaxValid', direction: 'upper', name: 'the model maximum' } },
  {
    label: 'Model average − 3 standard deviations', field: 'modelMinus3StdDev',
    limit: { flag: 'modelMinus3StdDevValid', direction: 'lower', name: 'the lower three-standard-deviation limit', affectsResult: true }
  },
  {
    label: 'Model average + 3 standard deviations', field: 'modelPlus3StdDev',
    limit: { flag: 'modelPlus3StdDevValid', direction: 'upper', name: 'the upper three-standard-deviation limit', affectsResult: true }
  }
];

@Component({
  selector: 'app-regression-model-validation',
  standalone: true,
  imports: [AnalysisChartsModule, IconComponent],
  templateUrl: './regression-model-validation.component.html',
  styleUrls: ['./regression-model-validation.component.css']
})
export class RegressionModelValidationComponent {
  readonly state = input.required<RegressionModelValidationState>();
  readonly analysis = input.required<IdbAnalysisItem>();
  readonly group = input.required<AnalysisGroup>();
  readonly detailsOnly = input(false);
  readonly retryRequested = output<void>();

  readonly predictorChecks = computed(() => {
    const state = this.state();
    return state.state === 'ready' ? state.model.SEPValidation ?? [] : [];
  });
  readonly referenceYear = computed(() => {
    if (this.state().source !== 'user-defined') return { label: 'baseline year', mean: 'Baseline-year mean' };
    const year = this.group().regressionStartYear;
    return {
      label: Number.isInteger(year) && year > 0 ? `model start year (${year})` : 'model start year',
      mean: 'Model start-year mean'
    };
  });
  readonly rangeMeasures = computed(() => {
    const predictors = this.predictorChecks();
    const referenceYear = this.referenceYear();
    return PREDICTOR_RANGE_MEASURES.map(({ label, field, limit }) => ({
      label: field === 'meanBaselineYear' ? `Mean for the ${referenceYear.label}` : label,
      cells: predictors.map(predictor => {
        const value = predictor[field];
        const note = limit && predictor[limit.flag] === false ? rangeLimitNote(predictor, value, limit, referenceYear.mean) : undefined;
        return { display: formatRegressionNumber(value, '—'), note, needsReview: limit?.affectsResult === true && !predictor.isValid };
      })
    }));
  });
  readonly passed = computed(() => {
    const state = this.state();
    return state.state === 'ready' && state.model.SEPValidationPass === true;
  });
  readonly comparisonData = computed<AnalysisModelComparisonData | undefined>(() => {
    const state = this.state();
    if (state.state !== 'ready') return undefined;
    const analysis = this.analysis();
    return { source: state.source, modelYear: state.model.modelYear, group: this.group(), category: analysis.analysisCategory,
      unit: analysis.analysisCategory === 'water' ? analysis.waterUnit : analysis.energyUnit, monthly: state.monthly, comparison: state.comparison };
  });
}

function rangeLimitNote(predictor: SEPValidation, value: number, limit: PredictorRangeLimit, referenceMean: string): string {
  const lower = limit.direction === 'lower';
  const outside = (mean: number) => Number.isFinite(value) && Number.isFinite(mean) && (lower ? mean < value : mean > value);
  const latestOutside = outside(predictor.meanReportYear);
  const baselineOutside = outside(predictor.meanBaselineYear);
  if (!latestOutside && !baselineOutside) return 'A range flag was recorded for this limit.';
  if (latestOutside && baselineOutside) {
    return `Both year means ${lower ? 'are below' : 'exceed'} ${limit.name}.`;
  }
  const mean = latestOutside ? 'Latest complete-year mean' : referenceMean;
  return `${mean} ${lower ? 'is below' : 'exceeds'} ${limit.name}.`;
}
