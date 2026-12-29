import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { AnalysisGroup, JStatRegressionModel, SEPValidation } from '@data/models/analysis';
import { FacilityAnalysisRegressionController } from '../facility-analysis-regression.controller';
import { FacilityAnalysisRegressionFacade } from '../facility-analysis-regression.facade';
import { RegressionModelValidationState } from '../regression-model-validation.service';
import { UserDefinedRegressionWorkflowComponent } from './user-defined-regression-workflow.component';

describe('user-defined regression workflow in Chromium', () => {
  it.each([
    ['light', []],
    ['dark', ['v1-theme-dark']],
    ['dark with high contrast', ['v1-theme-dark', 'v1-contrast-strong']]
  ])('uses theme colors for enabled, disabled, and focused fields in %s mode', async (_name, themeClasses) => {
    const { fixture, host } = await setup();
    host.classList.add(...themeClasses);
    fixture.detectChanges();

    const themeText = getComputedStyle(host).color;
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--v1-control-surface)';
    host.append(probe);
    const themeControlSurface = getComputedStyle(probe).backgroundColor;
    const fields = host.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input[type="number"], select, textarea'
    );
    expect(fields).toHaveLength(8);
    fields.forEach(field => {
      expect(getComputedStyle(field).color).toBe(themeText);
      expect(getComputedStyle(field).backgroundColor).toBe(themeControlSurface);
    });
    const excluded = host.querySelector<HTMLInputElement>('#coefficient-excluded')!;
    expect(excluded.disabled).toBe(true);
    expect(excluded.value).toBe('0');
    expect(Number(getComputedStyle(excluded).opacity)).toBeGreaterThan(0);

    const endMonth = host.querySelector<HTMLSelectElement>('#model-end-month')!;
    const endYear = host.querySelector<HTMLSelectElement>('#model-end-year')!;
    expect(endMonth.disabled).toBe(true);
    expect(endYear.disabled).toBe(true);
    host.querySelector<HTMLButtonElement>('.v1-user-regression__range-toggle')!.click();
    fixture.detectChanges();
    expect(endMonth.disabled).toBe(false);
    expect(endYear.disabled).toBe(false);
    expect(getComputedStyle(endMonth).color).toBe(themeText);
    expect(getComputedStyle(endYear).backgroundColor).toBe(themeControlSurface);

    const constant = host.querySelector<HTMLInputElement>('#regression-constant')!;
    constant.focus();
    probe.style.backgroundColor = 'var(--v1-surface)';
    expect(getComputedStyle(constant).color).toBe(themeText);
    expect(getComputedStyle(constant).backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
    expect(getComputedStyle(constant).outlineStyle).toBe('solid');
    expect(constant.value).toBe('2');
    fixture.destroy();
  });

  it('differentiates range advisories from failed checks within a scrollable table at narrow widths', async () => {
    const { fixture, host, validation } = await setup();
    const advisory: SEPValidation = {
      predictorVariable: 'Production', meanReportYear: 25, meanBaselineYear: 15,
      modelMin: 10, modelMinValid: true, modelMax: 20, modelMaxValid: false,
      modelMinus3StdDev: 5, modelMinus3StdDevValid: true, modelPlus3StdDev: 30, modelPlus3StdDevValid: true,
      isValid: true
    };
    const failedCheck = {
      ...advisory, predictorVariable: 'HDD', meanReportYear: 10, meanBaselineYear: 4,
      modelMinValid: false, modelMaxValid: true, modelMinus3StdDevValid: false, isValid: false
    };
    validation.set({
      state: 'ready', source: 'user-defined', monthly: [],
      model: { modelYear: 2024, SEPValidation: [advisory, failedCheck], SEPValidationPass: false } as JStatRegressionModel
    });
    fixture.detectChanges();
    try {
      await page.viewport(1200, 850);
      const region = host.querySelector<HTMLElement>('[aria-label="Predictor range validation"]')!;
      const advisoryNote = [...region.querySelectorAll<HTMLElement>('.v1-regression-validation__limit-note')]
        .find(note => note.textContent?.startsWith('Advisory: Latest complete-year mean'))!;
      const failedNote = region.querySelector<HTMLElement>('.v1-regression-validation__limit-note--review')!;
      expect(region.textContent).toContain('Mean for the model start year (2024)');
      expect(advisoryNote.textContent).toBe('Advisory: Latest complete-year mean exceeds the model maximum.');
      expect(failedNote.textContent).toBe('Failed check: Model start-year mean is below the lower three-standard-deviation limit.');
      expect(getComputedStyle(advisoryNote).color).not.toBe(getComputedStyle(failedNote).color);
      expect([...region.querySelectorAll('tfoot td')].map(cell => cell.textContent?.trim())).toEqual(['Pass', 'Review']);

      await page.viewport(390, 780);
      expect(region.clientWidth).toBeLessThanOrEqual(host.clientWidth);
      expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
      expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
      expect(advisoryNote.getBoundingClientRect().height).toBeGreaterThan(0);
      region.focus();
      expect(document.activeElement).toBe(region);
    } finally {
      fixture.destroy();
    }
  });
});

async function setup() {
  const group = signal({
    isGeneratedModel: false, regressionConstant: 2, regressionModelStartMonth: 0, regressionStartYear: 2024,
    regressionModelEndMonth: 11, regressionEndYear: 2024,
    predictorVariables: [
      { id: 'production', name: 'Production', productionInAnalysis: true, regressionCoefficient: -3 },
      { id: 'excluded', name: 'Excluded', productionInAnalysis: false, regressionCoefficient: 0 }
    ]
  } as AnalysisGroup);
  const validation = signal<RegressionModelValidationState>({ state: 'idle', source: 'user-defined' });
  await TestBed.configureTestingModule({
    imports: [UserDefinedRegressionWorkflowComponent],
    providers: [
      FacilityAnalysisRegressionController,
      { provide: FacilityAnalysisRegressionFacade, useValue: {
        group, analysis: signal({ analysisCategory: 'energy', baselineYear: 2020 }), draftResetVersion: signal(0),
        months: [{ name: 'January', monthNumValue: 0 }, { name: 'December', monthNumValue: 11 }],
        yearOptions: signal([2024]), hasUserDefinedDataIssue: signal(false), generatedModels: signal([]),
        validation: { state: validation, retry: vi.fn() },
        setPredictorSelected: vi.fn(), changeMaxVariables: vi.fn(), setConstant: vi.fn(), setRange: vi.fn(),
        setNotes: vi.fn(), setCoefficient: vi.fn(), changeMethod: vi.fn(), selectModel: vi.fn()
      } }
    ]
  }).compileComponents();
  const fixture = TestBed.createComponent(UserDefinedRegressionWorkflowComponent);
  const host = fixture.nativeElement as HTMLElement;
  host.classList.add('v1-root');
  return { fixture, host, validation };
}
