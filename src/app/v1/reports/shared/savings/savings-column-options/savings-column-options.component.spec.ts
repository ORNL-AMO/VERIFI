import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { AnalysisTableColumns, AnalysisGroupPredictorVariable } from '@data/models/analysis';
import { getSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { SavingsReportSharedModule } from '../savings-report-shared.module';
import { SavingsColumnOptionsComponent } from './savings-column-options.component';

describe('Savings column editing across report scopes', () => {
  const variable: AnalysisGroupPredictorVariable = {
    id: 'production', name: 'Production', unit: 'units', production: true, productionInAnalysis: true, regressionCoefficient: 1
  };

  function setup(showProductionVariables: boolean) {
    const defaults = getSavingsReportSettings().analysisTableColumns;
    const saved: AnalysisTableColumns = { ...defaults, actualEnergy: false, modeledEnergy: false, bankedSavings: true,
      productionVariables: true, predictorGroupId: 'retained-group',
      predictors: [{ predictor: variable, display: false, usedInAnalysis: true }] };
    const controls = Object.fromEntries(Object.entries(saved).map(([key, value]) =>
      [key, new FormControl(value, { nonNullable: true })])) as { [K in keyof AnalysisTableColumns]: FormControl<AnalysisTableColumns[K]> };
    const columns = new FormGroup(controls);
    TestBed.configureTestingModule({ imports: [SavingsReportSharedModule] });
    const fixture = TestBed.createComponent(SavingsColumnOptionsComponent);
    fixture.componentRef.setInput('columns', columns);
    fixture.componentRef.setInput('draft', saved);
    fixture.componentRef.setInput('defaults', defaults);
    fixture.componentRef.setInput('variables', [variable]);
    fixture.componentRef.setInput('canEdit', true);
    fixture.componentRef.setInput('showProductionVariables', showProductionVariables);
    if (!showProductionVariables) fixture.componentRef.setInput('defaultsLabel', 'Reset Columns');
    fixture.detectChanges();
    const button = (label: string) => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find(candidate => candidate.textContent?.trim() === label)!;
    return { fixture, columns, defaults, saved, button };
  }

  it('limits account visibility and reset actions to editable columns while preserving hidden saved predictor choices', () => {
    const { fixture, columns, defaults, saved, button } = setup(false);
    expect(fixture.nativeElement.querySelector('#column-options-predictors')).toBeNull();
    expect(button('Reset Columns')).toBeDefined();
    button('Hide All').click(); fixture.detectChanges();
    expect(columns.getRawValue()).toMatchObject({ actualEnergy: false, adjusted: false, savings: false,
      predictors: saved.predictors, productionVariables: true, predictorGroupId: 'retained-group', modeledEnergy: false });
    button('Show All').click(); fixture.detectChanges();
    expect(columns.getRawValue()).toMatchObject({ actualEnergy: true, adjusted: true, savings: true,
      predictors: saved.predictors, productionVariables: true, predictorGroupId: 'retained-group', modeledEnergy: false });
    button('Reset Columns').click(); fixture.detectChanges();
    expect(columns.getRawValue()).toMatchObject({ actualEnergy: defaults.actualEnergy, bankedSavings: defaults.bankedSavings,
      predictors: saved.predictors, productionVariables: true, predictorGroupId: 'retained-group' });
  });

  it('retains facility predictor controls and their existing default-selection behavior', () => {
    const { fixture, columns, button } = setup(true);
    expect(fixture.nativeElement.querySelector('#column-options-predictors')).not.toBeNull();
    button('Use Default Columns').click(); fixture.detectChanges();
    expect(columns.getRawValue()).toMatchObject({ productionVariables: true,
      predictors: [{ predictor: variable, display: true, usedInAnalysis: true }] });
  });

  it('disables column actions when editing is unavailable', () => {
    const { fixture, columns } = setup(false), saved = columns.getRawValue();
    fixture.componentRef.setInput('canEdit', false); fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    expect(buttons.every(button => button.disabled)).toBe(true);
    for (const button of buttons) button.click();
    expect(columns.getRawValue()).toEqual(saved);
  });
});
