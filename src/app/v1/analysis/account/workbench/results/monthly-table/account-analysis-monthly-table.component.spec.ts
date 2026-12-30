import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { AccountAnalysisWorkbenchContext } from '../../account-analysis-workbench-context.service';
import { AccountAnalysisFacilitySelectionService } from '../../select-facility-items/account-analysis-facility-selection.service';
import { AccountAnalysisResultsService } from '../calculation/account-analysis-results.service';
import { AccountAnalysisMonthlyTableComponent } from './account-analysis-monthly-table.component';

describe('AccountAnalysisMonthlyTableComponent', () => {
  it('sorts account metrics before paging, offers All, and clamps after a smaller refresh', () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ date: new Date(2024, index, 1), fiscalYear: 2024 + Math.floor(index / 12), energyUse: index === 29 ? -5 : index, missingValueWarning: false }));
    const state = signal({ state: 'ready', annual: [], monthly: rows });
    TestBed.configureTestingModule({ imports: [AccountAnalysisMonthlyTableComponent], providers: [
      { provide: CopyTableService, useValue: { copyTable: vi.fn() } },
      { provide: AccountAnalysisWorkbenchContext, useValue: { account: signal({ fiscalYear: 'calendarYear' }), analysis: signal({ analysisCategory: 'water', waterUnit: 'gal' }), hasBlockingErrors: signal(false) } },
      { provide: AccountAnalysisFacilitySelectionService, useValue: { resultsReady: signal(true), selectionItems: signal([]) } },
      { provide: AccountAnalysisResultsService, useValue: { state } },
      AnalysisResultsDisplayService,
      { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
    ] });
    const fixture = TestBed.createComponent(AccountAnalysisMonthlyTableComponent); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Page 3"]')!.click(); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(6);
    const actual = Array.from(root.querySelectorAll<HTMLButtonElement>('thead button')).find(button => button.textContent?.trim() === 'Actual')!;
    actual.click();
    fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent?.trim()).toBe('Jun 2026');
    expect(actual.parentElement?.getAttribute('aria-sort')).toBe('ascending');
    expect(fixture.componentInstance.paging.currentPage()).toBe(1);
    const size = root.querySelector<HTMLSelectElement>('select')!;
    size.value = Array.from(size.options).find(option => option.textContent?.trim() === 'All')!.value;
    size.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(30);
    expect(root.querySelector('app-pagination')).toBeNull();
    size.value = Array.from(size.options).find(option => option.textContent?.trim() === '24')!.value;
    size.dispatchEvent(new Event('change')); fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(24);
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    state.set({ state: 'ready', annual: [], monthly: rows.slice(0, 2) }); fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelector('app-pagination')).toBeNull();
  });

  it('renders fiscal boundaries, missing-data guidance, and only aggregate account fields', () => {
    TestBed.configureTestingModule({ imports: [AccountAnalysisMonthlyTableComponent], providers: [
      { provide: CopyTableService, useValue: { copyTable: vi.fn() } },
      { provide: AccountAnalysisWorkbenchContext, useValue: { account: signal({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6 }), analysis: signal({ analysisCategory: 'water', waterUnit: 'gal' }), hasBlockingErrors: signal(false) } },
      { provide: AccountAnalysisFacilitySelectionService, useValue: { resultsReady: signal(true), selectionItems: signal([]) } },
      { provide: AccountAnalysisResultsService, useValue: { state: signal({ state: 'ready', annual: [], monthly: [{
        date: new Date(2025, 5, 1), fiscalYear: 2025, energyUse: 100, adjusted: 90,
        baselineAdjustmentForNormalization: 2, baselineAdjustmentForOtherV2: 1, baselineAdjustment: 3,
        savings: 10, rollingSavings: 20, rolling12MonthImprovement: 5, missingValueWarning: true,
        isIntermediateBanked: false
      }, { date: new Date(2025, 6, 1), fiscalYear: 2026 }] }) } },
      AnalysisResultsDisplayService,
      { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
    ] });
    const fixture = TestBed.createComponent(AccountAnalysisMonthlyTableComponent);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    const root = fixture.nativeElement as HTMLElement;
    const headers = Array.from(root.querySelectorAll<HTMLButtonElement>('thead button'));
    expect(headers.map(header => header.textContent?.trim())).toEqual([
      'Month', 'Fiscal Year', 'Actual', 'Adjusted baseline use', 'Savings', 'Rolling 12-month improvement'
    ]);
    expect(text).toContain('Some months contain incomplete data');
    expect(text).not.toContain('Production Variables');
    expect(fixture.nativeElement.querySelector('tbody tr')?.classList).toContain('v1-analysis-results__fiscal-year-end');
    headers[1].click();
    fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent?.trim()).toBe('Jun 2025');
    headers[1].click();
    fixture.detectChanges();
    expect(root.querySelector('tbody th')?.textContent?.trim()).toBe('Jul 2025');
  });
});
