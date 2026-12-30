import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { AccountAnalysisWorkbenchContext } from '../../account-analysis-workbench-context.service';
import { AccountAnalysisFacilitySelectionService } from '../../select-facility-items/account-analysis-facility-selection.service';
import { AccountAnalysisResultsService } from '../calculation/account-analysis-results.service';
import { AccountAnalysisAnnualComponent } from './account-analysis-annual.component';

describe('AccountAnalysisAnnualComponent', () => {
  it('uses the aggregate annual defaults, sorts by header and leaves chart order chronological', () => {
    TestBed.configureTestingModule({ imports: [AccountAnalysisAnnualComponent], providers: [
      { provide: AccountAnalysisWorkbenchContext, useValue: { analysis: signal({ analysisCategory: 'energy', energyUnit: 'MMBtu' }), hasBlockingErrors: signal(false) } },
      { provide: AccountAnalysisFacilitySelectionService, useValue: { resultsReady: signal(true), selectionItems: signal([{ selectedAnalysis: { hasBanking: true } }]) } },
      { provide: AccountAnalysisResultsService, useValue: { state: signal({ state: 'ready', annual: [{
        year: 2025, energyUse: 100, adjusted: 90, baselineAdjustmentForNormalization: 2,
        baselineAdjustmentForOtherV2: 1, baselineAdjustment: 3, SEnPI: 1.1, savingsBanked: 4,
        savingsUnbanked: 6, savings: 10, totalSavingsPercentImprovement: 10, newSavings: 2,
        annualSavingsPercentImprovement: 3, cummulativeSavings: 12, isBanked: true,
        isIntermediateBanked: false, missingPredictorValue: true
      }, { year: 2026, energyUse: 20, adjusted: 30 }], monthly: [] }) } },
      AnalysisResultsDisplayService,
      { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
    ] });
    const fixture = TestBed.createComponent(AccountAnalysisAnnualComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const headers = () => Array.from(root.querySelectorAll('app-analysis-results-table thead tr:last-child button'), button => button.textContent?.trim());
    const defaultHeaders = ['Year', 'Actual use', 'Adjusted baseline use', 'Total savings % improvement', 'Annual savings % improvement'];
    expect(headers()).toEqual(defaultHeaders);
    expect(root.querySelector('tbody tr')?.classList).toContain('v1-analysis-results__missing');
    const actual = Array.from(root.querySelectorAll<HTMLButtonElement>('app-analysis-results-table thead button'))
      .find(button => button.textContent?.trim() === 'Actual use')!;
    actual.click();
    fixture.detectChanges();
    expect(root.querySelector('app-analysis-results-table tbody th')?.textContent?.trim()).toBe('2026');
    expect(actual.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    actual.click();
    fixture.detectChanges();
    expect(actual.parentElement?.getAttribute('aria-sort')).toBe('descending');
    expect(fixture.componentInstance.useChartRows()[0].values).toEqual({ actual: 100, calculated: 90 });
    expect(root.querySelectorAll('app-meter-results-chart')).toHaveLength(2);

    clickButton('Choose Columns');
    const banked = Array.from(root.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Banked savings')!;
    banked.querySelector('input')!.click();
    clickButton('Apply');
    expect(headers()).toContain('Banked savings');
    clickButton('Choose Columns'); clickButton('Use Defaults'); clickButton('Apply');
    expect(headers()).toEqual(defaultHeaders);

    function clickButton(label: string): void {
      Array.from(root.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!.click();
      fixture.detectChanges();
    }
  });
});
