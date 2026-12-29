import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AnalysisModelComparisonChartComponent } from '@app/v1/shared/analysis-results/model-comparison-chart/analysis-model-comparison-chart.component';
import { AnalysisGroup, JStatRegressionModel, MonthlyAnalysisSummaryData, SEPValidation } from '@data/models/analysis';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { RegressionModelValidationComponent } from './regression-model-validation.component';

describe('RegressionModelValidationComponent', () => {
  it('shows candidate and selected model series while comparing models', async () => {
    await TestBed.configureTestingModule({ imports: [RegressionModelValidationComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RegressionModelValidationComponent);
    const date = new Date(2024, 0, 1);
    fixture.componentRef.setInput('analysis', { analysisCategory: 'energy', energyUnit: 'MMBtu' } as IdbAnalysisItem);
    fixture.componentRef.setInput('group', {
      regressionStartYear: 2024, regressionModelStartMonth: 0,
      regressionEndYear: 2024, regressionModelEndMonth: 11
    } as AnalysisGroup);
    fixture.componentRef.setInput('state', {
      state: 'ready', source: 'generated',
      model: { modelId: 'candidate', modelYear: 2024, SEPValidation: [] } as unknown as JStatRegressionModel,
      monthly: [{ date, fiscalYear: 2024, energyUse: 14, modeledEnergy: 10 } as MonthlyAnalysisSummaryData],
      comparison: {
        model: { modelId: 'selected' } as JStatRegressionModel,
        monthly: [{ date, fiscalYear: 2024, energyUse: 14, modeledEnergy: 12 } as MonthlyAnalysisSummaryData]
      }
    });

    fixture.detectChanges();
    const chart = fixture.debugElement.query(By.directive(AnalysisModelComparisonChartComponent)).componentInstance as AnalysisModelComparisonChartComponent;
    const series = (chart.option() as any).series;
    expect(series.map((item: any) => item.name)).toEqual([
      'Actual energy', 'Candidate modeled energy', 'Selected modeled energy'
    ]);
    expect(series[2].data).toEqual([12]);
    expect(series[1].markArea.data).toEqual([[
      { xAxis: 0 },
      { xAxis: 0 }
    ]]);
  });

  it('explains the specific limit and year while preserving pass and review results', async () => {
    const observedLimit: SEPValidation = {
      predictorVariable: 'Production', meanReportYear: 25, meanBaselineYear: 15,
      modelMin: 10, modelMinValid: true, modelMax: 20, modelMaxValid: false,
      modelMinus3StdDev: 5, modelMinus3StdDevValid: true, modelPlus3StdDev: 30, modelPlus3StdDevValid: true,
      isValid: true
    };
    const failedCheck: SEPValidation = {
      ...observedLimit, predictorVariable: 'HDD', meanReportYear: 15, meanBaselineYear: 4,
      modelMinValid: false, modelMaxValid: true, modelMinus3StdDevValid: false,
      isValid: false
    };
    await TestBed.configureTestingModule({ imports: [RegressionModelValidationComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RegressionModelValidationComponent);
    fixture.componentRef.setInput('analysis', { analysisCategory: 'energy', energyUnit: 'MMBtu', baselineYear: 2020 } as IdbAnalysisItem);
    fixture.componentRef.setInput('group', { regressionStartYear: 2024 } as AnalysisGroup);
    fixture.componentRef.setInput('state', {
      state: 'ready', source: 'generated',
      model: { SEPValidation: [observedLimit], SEPValidationPass: true },
      monthly: []
    });
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Mean for the latest complete year');
    expect(host.textContent).toContain('Mean for the baseline year');
    expect(host.textContent).toContain('Compare the model range with predictor values from the baseline year and the latest complete year.');
    const checkRow = (label: string) => [...host.querySelectorAll<HTMLTableRowElement>('tbody tr')]
      .find(row => row.cells[0].textContent?.trim() === label)!;
    const advisory = checkRow('Model maximum').cells[1].querySelector('.v1-regression-validation__limit-note');
    expect(advisory?.textContent).toBe('Advisory: Latest complete-year mean exceeds the model maximum.');
    expect(advisory?.classList.contains('v1-regression-validation__limit-note--review')).toBe(false);
    expect(host.textContent).toContain('Validation passed');

    fixture.componentRef.setInput('state', {
      state: 'ready', source: 'user-defined',
      model: { SEPValidation: [observedLimit, failedCheck], SEPValidationPass: false },
      monthly: []
    });
    fixture.detectChanges();

    expect(host.textContent).toContain('Review validation');
    expect(host.textContent).toContain('Mean for the model start year (2024)');
    expect(host.textContent).not.toContain('Mean for the baseline year');
    const observedMinimumNote = checkRow('Model minimum').cells[2].querySelector('.v1-regression-validation__limit-note')!;
    expect(observedMinimumNote.textContent).toBe('Advisory: Model start-year mean is below the model minimum.');
    expect(observedMinimumNote.classList.contains('v1-regression-validation__limit-note--review')).toBe(false);
    const failedNote = checkRow('Model average − 3 standard deviations').cells[2]
      .querySelector('.v1-regression-validation__limit-note--review');
    expect(failedNote?.textContent).toBe('Failed check: Model start-year mean is below the lower three-standard-deviation limit.');
    expect([...host.querySelectorAll('tfoot td')].map(cell => cell.textContent?.trim())).toEqual(['Pass', 'Review']);
  });
});
