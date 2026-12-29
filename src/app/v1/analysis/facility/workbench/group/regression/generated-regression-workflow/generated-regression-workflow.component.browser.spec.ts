import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { AnalysisGroup, JStatRegressionModel } from '@data/models/analysis';
import { FacilityAnalysisRegressionController } from '../facility-analysis-regression.controller';
import { FacilityAnalysisRegressionFacade } from '../facility-analysis-regression.facade';
import { GeneratedRegressionWorkflowComponent } from './generated-regression-workflow.component';

describe('Generated regression models in Chromium', () => {
  it('wraps the heading and keeps the active keyboard sort visible within the table at desktop and narrow widths', async () => {
    const predictor = { id: 'p', name: 'PlantProductionMonthEndTotalBeforeAdjustment', productionInAnalysis: true };
    const group = signal({ isGeneratedModel: true, maxModelVariables: 1, predictorVariables: [predictor] } as AnalysisGroup);
    const model = {
      modelId: 'a', modelYear: 2024, predictorVariables: [predictor], coef: [1, 2],
      isValid: true, SEPValidationPass: true, adjust_R2: 0.8, R2: 0.9, modelPValue: 0.009
    } as JStatRegressionModel;
    await TestBed.configureTestingModule({
      imports: [GeneratedRegressionWorkflowComponent],
      providers: [FacilityAnalysisRegressionController, {
        provide: FacilityAnalysisRegressionFacade,
        useValue: {
          group, analysis: signal({ analysisCategory: 'energy' }), draftResetVersion: signal(0),
          generatedModels: signal([model, { ...model, modelId: 'b', modelYear: 2025, modelPValue: 0.003 }]),
          generating: signal(false), generationError: signal(undefined), configurationExpanded: signal(false),
          generatedThisSession: signal(true), maxVariableOptions: signal([1])
        }
      }]
    }).compileComponents();
    const fixture = TestBed.createComponent(GeneratedRegressionWorkflowComponent);
    const host = fixture.nativeElement as HTMLElement;
    host.classList.add('v1-root');
    fixture.detectChanges();
    try {
      const region = host.querySelector<HTMLElement>('[aria-label="Generated regression models"]')!;
      const heading = region.querySelector('th:has(br)')!;
      const firstLine = document.createRange();
      const secondLine = document.createRange();
      firstLine.selectNode(heading.firstChild!);
      secondLine.selectNode(heading.querySelector('br')!.nextSibling!);
      const sortButton = [...region.querySelectorAll<HTMLButtonElement>('thead button')]
        .find(button => button.textContent?.trim() === 'Model p-value')!;

      await page.viewport(1200, 850);
      expect(secondLine.getBoundingClientRect().top).toBeGreaterThan(firstLine.getBoundingClientRect().top);
      const inactiveWeight = Number(getComputedStyle(sortButton).fontWeight);
      sortButton.focus();
      await userEvent.keyboard('{Enter}');
      fixture.detectChanges();
      const sortHeader = sortButton.closest('th')!;
      expect(sortHeader.getAttribute('aria-sort')).toBe('descending');
      expect(Number(getComputedStyle(sortButton).fontWeight)).toBeGreaterThan(inactiveWeight);
      expect(region.querySelectorAll('thead app-ui-icon')).toHaveLength(1);

      await page.viewport(390, 780);
      expect(region.clientWidth).toBeLessThanOrEqual(host.clientWidth);
      expect(region.scrollWidth).toBeGreaterThan(region.clientWidth);
      expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
      expect(secondLine.getBoundingClientRect().top).toBeGreaterThan(firstLine.getBoundingClientRect().top);
      sortButton.focus();
      await userEvent.keyboard('{Space}');
      fixture.detectChanges();
      expect(sortHeader.getAttribute('aria-sort')).toBe('ascending');
      expect(region.querySelector('tbody tr td:nth-child(2)')?.textContent?.trim()).toBe('2025');
      expect(document.activeElement).toBe(sortButton);
    } finally {
      fixture.destroy();
    }
  });
});
