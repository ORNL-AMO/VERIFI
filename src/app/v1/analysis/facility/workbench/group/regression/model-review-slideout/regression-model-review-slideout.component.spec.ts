import { TestBed } from '@angular/core/testing';
import { AnalysisGroup, JStatRegressionModel } from '@data/models/analysis';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { RegressionModelReviewSlideoutComponent } from './regression-model-review-slideout.component';

describe('RegressionModelReviewSlideoutComponent', () => {
  it('shows candidate details and supports selection from the shared slideout', async () => {
    await TestBed.configureTestingModule({ imports: [RegressionModelReviewSlideoutComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RegressionModelReviewSlideoutComponent);
    const model = {
      modelId: 'candidate', modelYear: 2024, coef: [1.234567, 2.345678], R2: .9123456, adjust_R2: .88123456, modelPValue: .01234567,
      predictorVariables: [{ id: 'production', name: 'Production' }], t: { p: [0, .02] },
      isValid: true, SEPValidationPass: true, modelNotes: [], dataValidationNotes: [], modelValidationNotes: []
    } as JStatRegressionModel;
    fixture.componentRef.setInput('model', model);
    fixture.componentRef.setInput('group', {
      selectedModelId: 'current', predictorVariables: [{ id: 'production', name: 'Production' }]
    } as AnalysisGroup);
    fixture.componentRef.setInput('currentModel', { ...model, modelId: 'current', modelYear: 2023, R2: 0.8, modelPValue: 0.1000000123456789 });
    fixture.componentRef.setInput('analysis', { analysisCategory: 'water', waterUnit: 'gal' } as IdbAnalysisItem);
    fixture.componentRef.setInput('validationState', { state: 'loading', source: 'generated' });
    fixture.detectChanges();

    const selected = vi.fn();
    fixture.componentInstance.selected.subscribe(selected);
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-workspace-slideout')).not.toBeNull();
    expect(element.textContent).toContain('Modeled Water');
    expect(element.querySelector('app-model-equation figure')?.getAttribute('aria-label')).toBe('Modeled Water equation');
    const equationNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
    expect(element.textContent).toContain(`${equationNumber.format(1.2346)} + (${equationNumber.format(2.3457)} × Production)`);
    expect(element.textContent).toContain('0.912');
    expect(element.textContent).toContain('0.800');
    const pValueDisplay = new Intl.NumberFormat(undefined, { maximumFractionDigits: 20 });
    expect(element.textContent).toContain(pValueDisplay.format(0.01234567));
    expect(element.textContent).toContain(pValueDisplay.format(0.1000000123456789));
    expect(element.textContent).toContain('Candidate model');
    expect(element.querySelector('.v1-regression-review__stats')).toBeNull();
    expect(element.querySelector('.v1-regression-review__comparison')?.textContent).toContain('Model year');
    expect(element.querySelector('.v1-regression-review__comparison')?.textContent).toContain('2023');
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent?.includes('Select this model'))?.click();
    expect(selected).toHaveBeenCalledWith(model);
  });

  it.each([
    { isValid: true, SEPValidationPass: true, label: 'Model has warnings', severities: ['Minor'] },
    { isValid: false, SEPValidationPass: false, label: 'Review required', severities: ['Critical', 'Moderate', 'Minor'] }
  ])('shows $label and lists each model warning once', async ({ isValid, SEPValidationPass, label, severities }) => {
    await TestBed.configureTestingModule({ imports: [RegressionModelReviewSlideoutComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RegressionModelReviewSlideoutComponent);
    const model = {
      modelId: 'selected', modelYear: 2022, coef: [2], predictorVariables: [], R2: 0.8, adjust_R2: 0.75, modelPValue: 1.23e-12,
      isValid, SEPValidationPass, modelNotes: ['HDD coef < 0', 'HDD coef < 0'],
      modelValidationNotes: isValid ? [] : ['Model p-value exceeds threshold'],
      dataValidationNotes: SEPValidationPass ? [] : ['Production is outside the model range'],
      SEPValidation: [{
        predictorVariable: 'Production', meanReportYear: 25, meanBaselineYear: 20,
        modelMin: 10, modelMinValid: true, modelMax: 30, modelMaxValid: SEPValidationPass,
        modelPlus3StdDev: 28, modelPlus3StdDevValid: true, modelMinus3StdDev: 12, modelMinus3StdDevValid: true,
        isValid: SEPValidationPass
      }]
    } as JStatRegressionModel;
    fixture.componentRef.setInput('model', model);
    fixture.componentRef.setInput('group', { selectedModelId: 'selected', predictorVariables: [] } as unknown as AnalysisGroup);
    fixture.componentRef.setInput('analysis', { analysisCategory: 'energy', energyUnit: 'MMBtu' } as IdbAnalysisItem);
    fixture.componentRef.setInput('validationState', { state: 'ready', source: 'generated', model, monthly: [] });
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const reviewedPValue = new Intl.NumberFormat(undefined, { maximumFractionDigits: 20 }).format(1.23e-12);
    expect([...element.querySelectorAll('.v1-regression-review__stats dd')].map(value => value.textContent?.trim()))
      .toEqual(['0.750', '0.800', reviewedPValue, '2022']);
    expect(element.querySelector('.v1-regression-review__status .v1-chip--warning')?.textContent?.trim()).toBe(label);
    const warnings = element.querySelector('section[aria-labelledby="model-warnings-heading"]')!;
    expect([...warnings.querySelectorAll('strong')].map(chip => chip.textContent?.trim())).toEqual(severities);
    for (const note of new Set([...model.modelNotes, ...model.modelValidationNotes, ...model.dataValidationNotes])) {
      expect(element.textContent?.split(note)).toHaveLength(2);
    }
    const validation = element.querySelector('app-regression-model-validation')!;
    expect(validation.textContent).toContain('Predictor range validation');
    expect(validation.querySelector('[aria-label="Model validation findings"]')).toBeNull();
    expect(validation.textContent).not.toContain('Validation passed');
    expect(validation.querySelector('tfoot')?.textContent).toContain(SEPValidationPass ? 'Pass' : 'Review');
    expect(element.textContent).not.toContain('Valid model');
  });
});
