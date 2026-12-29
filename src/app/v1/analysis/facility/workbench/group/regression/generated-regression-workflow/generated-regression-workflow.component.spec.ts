import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AnalysisGroup, JStatRegressionModel } from '@data/models/analysis';
import { FacilityAnalysisRegressionController } from '../facility-analysis-regression.controller';
import { FacilityAnalysisRegressionFacade } from '../facility-analysis-regression.facade';
import { GeneratedRegressionWorkflowComponent } from './generated-regression-workflow.component';

describe('GeneratedRegressionWorkflowComponent', () => {
  const baseGroup = {
    isGeneratedModel: true, maxModelVariables: 1,
    predictorVariables: [
      { id: 'production', name: 'Production', productionInAnalysis: true },
      { id: 'weather', name: 'Weather', productionInAnalysis: false }
    ]
  } as AnalysisGroup;
  let group: ReturnType<typeof signal<AnalysisGroup | undefined>>;
  let models: ReturnType<typeof signal<readonly JStatRegressionModel[]>>;
  let facade: Record<string, any>;

  beforeEach(async () => {
    group = signal<AnalysisGroup | undefined>(structuredClone(baseGroup));
    models = signal<readonly JStatRegressionModel[]>([]);
    facade = {
      group, analysis: signal({ analysisCategory: 'energy' }), draftResetVersion: signal(0), generatedModels: models, generating: signal(false), generationError: signal(undefined),
      configurationExpanded: signal(true), generatedThisSession: signal(false), maxVariableOptions: signal([1]),
      setPredictorSelected: vi.fn(), changeMaxVariables: vi.fn(), setConstant: vi.fn(), setRange: vi.fn(),
      setNotes: vi.fn(), setCoefficient: vi.fn(), changeMethod: vi.fn(), inspectModel: vi.fn(), clearReview: vi.fn(),
      selectModel: vi.fn(), generateModels: vi.fn()
    };
    await TestBed.configureTestingModule({
      imports: [GeneratedRegressionWorkflowComponent],
      providers: [{ provide: FacilityAnalysisRegressionFacade, useValue: facade }, FacilityAnalysisRegressionController]
    }).compileComponents();
  });

  function create(): ComponentFixture<GeneratedRegressionWorkflowComponent> {
    const fixture = TestBed.createComponent(GeneratedRegressionWorkflowComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('shows only predictor and maximum-variable generation settings', () => {
    const element = create().nativeElement as HTMLElement;
    expect(element.querySelector('#maximum-model-variables')).not.toBeNull();
    expect(element.querySelector('#model-start-month')).toBeNull();
    expect(button(element, 'Generate models').disabled).toBe(false);
    expect(facade.setPredictorSelected).not.toHaveBeenCalled();
    expect(facade.changeMaxVariables).not.toHaveBeenCalled();
  });

  it('sends one typed predictor change after hydration', () => {
    const fixture = create();
    const predictors = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('.v1-generated-regression__predictor-list input');
    predictors[1].click();
    fixture.detectChanges();
    expect(facade.setPredictorSelected).toHaveBeenCalledOnce();
    expect(facade.setPredictorSelected).toHaveBeenCalledWith('weather', true);
  });

  it('collapses generation settings into a summary above generated models', () => {
    group.set({ ...baseGroup, selectedModelId: 'model-a', models: [model(2024)] });
    models.set([model(2024)]);
    facade.configurationExpanded.set(false);
    const element = create().nativeElement as HTMLElement;
    expect(element.textContent).toContain('Production · maximum 1 variable');
    expect(button(element, 'Edit settings')).toBeTruthy();
    expect(element.querySelector('table')).not.toBeNull();
    expect(element.textContent).toContain('1 + (2 × Production)');
  });

  it('filters generated models by model year', () => {
    models.set([model(2023), model(2024)]);
    const fixture = create();
    const select = fixture.nativeElement.querySelector('#model-year-filter') as HTMLSelectElement;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).querySelector('tbody')?.textContent ?? '';
    expect(text).toContain(select.selectedOptions[0].textContent);
  });

  it('includes models with issues through reactive filter controls', () => {
    models.set([{ ...model(2024), isValid: false, SEPValidationPass: false,
      modelValidationNotes: ['Critical issue'], dataValidationNotes: ['Validation issue'] }]);
    const fixture = create();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('tbody')).toBeNull();
    [...element.querySelectorAll<HTMLInputElement>('.v1-generated-regression__issue-filters input')].forEach(filter => filter.click());
    fixture.detectChanges();
    expect(element.textContent).toContain('Critical issue');
    expect([...element.querySelectorAll('label')].some(label => label.textContent?.includes('Show moderate warnings'))).toBe(true);
    expect(element.querySelector('ul[aria-label="Moderate warnings"]')?.textContent).toContain('Validation issue');
    expect(element.querySelector('tbody .v1-chip--warning')?.textContent?.trim()).toBe('Review required');
  });

  it('uses the analysis category in the modeled equation heading', () => {
    facade.analysis.set({ analysisCategory: 'water' });
    models.set([model(2024)]);

    const heading = (create().nativeElement as HTMLElement).querySelector('thead th:has(br)')!;
    expect(heading.firstChild?.textContent?.trim()).toBe('Predictors and');
    expect(heading.querySelector('br')?.nextSibling?.textContent?.trim()).toBe('Modeled Water Equation');
  });

  it('formats model statistics and sorts by their underlying values when visible p-values match', () => {
    const selected = {
      ...model(2025), R2: 0.825, adjust_R2: 0.8, modelPValue: 0.1004, isValid: false,
      modelValidationNotes: ['Model p-Value > .1']
    };
    group.set({ ...baseGroup, selectedModelId: selected.modelId });
    models.set([
      { ...model(2024), modelPValue: 0.1 },
      { ...model(2022), modelPValue: 0.009999 },
      selected,
      { ...model(2023), modelPValue: 0.01 },
      { ...model(2021), modelPValue: 0.002 },
      { ...model(2020), modelPValue: Number.NaN }
    ]);
    const fixture = create();
    const element = fixture.nativeElement as HTMLElement;
    const renderedRows = () => [...element.querySelectorAll<HTMLTableRowElement>('tbody tr')];
    const valuesInColumn = (index: number) => renderedRows().map(row => row.cells[index].textContent?.trim());
    const activeSort = () => element.querySelector('thead [aria-sort]');
    const pValueSort = button(element, 'Model p-value');

    expect(activeSort()?.textContent?.trim()).toBe('Adjusted R²');
    pValueSort.click();
    fixture.detectChanges();
    expect(activeSort()?.getAttribute('aria-sort')).toBe('descending');
    expect(element.querySelectorAll('thead [aria-sort]')).toHaveLength(1);
    expect(valuesInColumn(1)).toEqual(['2025', '2024', '2023', '2022', '2021', '2020']);
    expect(valuesInColumn(3)).toEqual(['0.800', '—', '—', '—', '—', '—']);
    expect(valuesInColumn(4)).toEqual(['0.825', '—', '—', '—', '—', '—']);
    const decimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const cutoff = decimal.format(0.01);
    const nearCritical = decimal.format(0.1);
    expect(valuesInColumn(5)).toEqual([nearCritical, nearCritical, cutoff, `<${cutoff}`, `<${cutoff}`, '—']);
    expect(renderedRows()[0].textContent).toContain('Review required');

    pValueSort.click();
    fixture.detectChanges();
    expect(activeSort()?.getAttribute('aria-sort')).toBe('ascending');
    expect(valuesInColumn(1)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025']);
  });

  it('shows minor warnings independently of issue filters, even when the model passes validation', () => {
    const note = 'HDD Generated (60F) coef < 0';
    models.set([{ ...model(2024), modelNotes: [note, ' ', 'No production variable in model'] }]);
    const fixture = create();
    const element = fixture.nativeElement as HTMLElement;

    for (const [showCriticalIssues, showValidationIssues] of [[false, false], [true, false], [false, true], [true, true]]) {
      const controller = fixture.componentInstance.controller;
      controller.showInvalid.setValue(showCriticalIssues);
      controller.showFailedValidation.setValue(showValidationIssues);
      fixture.detectChanges();

      const headers = [...element.querySelectorAll('thead th')];
      const notesIndex = headers.findIndex(header => header.textContent?.trim() === 'Model notes');
      expect(notesIndex).toBeGreaterThanOrEqual(0);
      const row = element.querySelector('tbody tr')!;
      const notes = row.children[notesIndex];
      expect([...notes.querySelectorAll('li')].map(item => item.textContent?.trim()))
        .toEqual([note, 'No production variable in model']);
      expect(row.querySelector('.v1-chip--warning')?.textContent?.trim()).toBe('Model has warnings');
    }
  });

  it.each([{ modelNotes: undefined }, { modelNotes: [] }, { modelNotes: [' ', ''] }])('shows an empty model-notes placeholder for %j', ({ modelNotes }) => {
    models.set([{ ...model(2024), modelNotes }]);
    const element = create().nativeElement as HTMLElement;
    expect(element.querySelector('[aria-label="No model notes"]')?.textContent?.trim()).toBe('—');
    expect(element.querySelector('tbody .v1-chip--success')?.textContent?.trim()).toBe('Valid model');
  });

  function model(year: number): JStatRegressionModel {
    return {
      modelId: `model-${year}`, modelYear: year, coef: [1, 2], predictorVariables: [baseGroup.predictorVariables[0]],
      isValid: true, SEPValidationPass: true, modelNotes: [], dataValidationNotes: [], modelValidationNotes: []
    } as JStatRegressionModel;
  }
});

function button(element: HTMLElement, text: string): HTMLButtonElement {
  return [...element.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.includes(text))!;
}
