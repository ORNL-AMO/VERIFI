import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { FacilityAnalysisWorkbenchContext } from '../../../facility-analysis-workbench-context.service';
import { FacilityAnalysisResultsService } from '../../calculation/facility-analysis-results.service';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { FacilityAnalysisMonthlyTableComponent } from './facility-analysis-monthly-table.component';

describe('FacilityAnalysisMonthlyTableComponent', () => {
  let fixture: ComponentFixture<FacilityAnalysisMonthlyTableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FacilityAnalysisMonthlyTableComponent],
      providers: [
        { provide: CopyTableService, useValue: { copyTable: vi.fn() } },
        {
          provide: FacilityAnalysisWorkbenchContext,
          useValue: {
            analysis: signal({ analysisCategory: 'energy', energyUnit: 'MMBtu', hasBanking: false }),
            facility: signal({ fiscalYear: 'calendarYear', fiscalYearMonth: 0 }),
            analysisGuid: signal('analysis-a'),
            hasBlockingErrors: signal(false),
            workspace: { facilityPredictors: signal([]) }
          }
        },
        {
          provide: FacilityAnalysisResultsService,
          useValue: { state: signal({ state: 'ready', monthly: monthlyRows(30) }) }
        },
        AnalysisResultsDisplayService,
        { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(FacilityAnalysisMonthlyTableComponent);
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('navigates rendered rows and clamps when refreshed results have fewer months', () => {
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Page 3"]')!.click(); fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(3);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(6);
    (TestBed.inject(FacilityAnalysisResultsService) as any).state.set({ state: 'ready', monthly: monthlyRows(2) });
    fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelector('app-pagination')).toBeNull();
  });

  it('shows Fiscal Year for a non-calendar year and keeps fiscal cells aligned when sorting all months', () => {
    const root = fixture.nativeElement as HTMLElement;
    const headers = () => Array.from(root.querySelectorAll('thead tr:last-child th'), header => header.textContent?.trim());
    expect(headers()).not.toContain('Fiscal Year');
    const context = TestBed.inject(FacilityAnalysisWorkbenchContext) as any;
    context.facility.set({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 6 });
    const rows = monthlyRows(30).map((row, index) => ({ ...row, fiscalYear: 2024 + Math.floor((index + 6) / 12) }));
    (TestBed.inject(FacilityAnalysisResultsService) as any).state.set({ state: 'ready', monthly: rows });
    fixture.detectChanges();

    expect(headers().slice(0, 3)).toEqual(['Month', 'Fiscal Year', 'Actual']);
    expect(Array.from(root.querySelectorAll('thead button'), button => button.textContent?.trim())).toEqual(headers());
    root.querySelector<HTMLButtonElement>('th[aria-sort] button')!.click();
    selectPageSize(root, 'All');
    fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(30);
    expect(root.querySelector('tbody tr th')?.textContent?.trim()).toBe('Jun 2026');
    expect(root.querySelector('tbody tr td')?.textContent?.trim()).toBe('2026');
    expect(root.querySelector('app-pagination')).toBeNull();
    const yearDivider = root.querySelector('tbody tr.v1-analysis-results__fiscal-year-end');
    expect(yearDivider?.querySelector('th')?.textContent?.trim()).toBe('Jul 2025');
    expect(yearDivider?.nextElementSibling?.querySelector('th')?.textContent?.trim()).toBe('Jun 2025');
    context.facility.set({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 0 });
    fixture.detectChanges();
    expect(headers()).not.toContain('Fiscal Year');
    expect(root.querySelector('tbody tr td')?.textContent?.trim()).toBe('29');

    context.facility.set({ fiscalYear: 'nonCalendarYear', fiscalYearMonth: 0, fiscalYearCalendarEnd: true });
    (TestBed.inject(FacilityAnalysisResultsService) as any).state.set({
      state: 'ready', monthly: rows.map(row => ({ ...row, fiscalYear: row.date.getFullYear() + 1 }))
    });
    fixture.detectChanges();
    expect(headers()).toContain('Fiscal Year');
    expect(root.querySelector('tbody tr td')?.textContent?.trim()).toBe('2027');
  });

  it('shows each predictor used by the included groups once and omits unavailable Modeled values', () => {
    const context = TestBed.inject(FacilityAnalysisWorkbenchContext) as any;
    context.workspace.facilityPredictors.set(['Production', 'Weather', 'Volume', 'Work orders', 'Unused'].map(name => ({ guid: name, name })));
    const groupResults = [
      { analysisType: 'regression', isGeneratedModel: true, selectedModelId: 'selected',
        models: [{ modelId: 'selected', predictorVariables: [{ id: 'Production' }] }] },
      { analysisType: 'regression', isGeneratedModel: false,
        predictorVariables: [{ id: 'Production', productionInAnalysis: true }, { id: 'Weather', productionInAnalysis: true }] },
      { analysisType: 'energyIntensity',
        predictorVariables: [{ id: 'Volume', productionInAnalysis: true }, { id: 'Unused', productionInAnalysis: false }] },
      { analysisType: 'modifiedEnergyIntensity',
        predictorVariables: [{ id: 'Work orders', productionInAnalysis: true }] },
      { analysisType: 'skipAnalysis', predictorVariables: [{ id: 'Unused', productionInAnalysis: true }] }
    ].map(group => ({ group, monthlyAnalysisSummaryData: [] }));
    (TestBed.inject(FacilityAnalysisResultsService) as any).state.set({ state: 'ready', monthly: monthlyRows(2), groups: groupResults });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(Array.from(root.querySelectorAll('thead tr:last-child th'), header => header.textContent?.trim())).toEqual([
      'Month', 'Actual', 'Adjusted baseline use', 'Production', 'Weather', 'Volume', 'Work orders', 'Savings', 'Rolling 12-month improvement'
    ]);
  });

  it('opens the chooser only when the facility result and predictor defaults are available', () => {
    const results = TestBed.inject(FacilityAnalysisResultsService) as any;
    const root = fixture.nativeElement as HTMLElement;
    const context = TestBed.inject(FacilityAnalysisWorkbenchContext) as any;
    context.workspace.facilityPredictors.set([{ guid: 'production', name: 'Production' }]);
    results.state.set({ state: 'loading' });
    fixture.detectChanges();
    expect(root.querySelector('app-analysis-result-column-chooser')).toBeNull();

    results.state.set({ state: 'ready', monthly: monthlyRows(2), groups: [{
      group: { analysisType: 'energyIntensity', predictorVariables: [{ id: 'production', productionInAnalysis: true }] },
      monthlyAnalysisSummaryData: []
    }] });
    fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('app-analysis-result-column-chooser button')!.click();
    fixture.detectChanges();
    const section = root.querySelector('section[aria-labelledby="column-options-predictors"]');
    expect(section?.querySelector('input')?.checked).toBe(true);

    results.state.set({ state: 'loading' });
    fixture.detectChanges();
    expect(root.querySelector('app-analysis-result-column-chooser')).toBeNull();
    expect(vi.mocked(TestBed.inject(LocalStorageService).store)).not.toHaveBeenCalled();
  });

  it('aggregates banking markers from group results and suppresses facility transition-derived values', () => {
    const context = TestBed.inject(FacilityAnalysisWorkbenchContext) as any;
    context.analysis.set({ analysisCategory: 'energy', energyUnit: 'MMBtu', hasBanking: true });
    const date = new Date(2024, 0, 1);
    (TestBed.inject(FacilityAnalysisResultsService) as any).state.set({
      state: 'ready',
      monthly: [{
        date, fiscalYear: 2024, energyUse: 10, adjusted: 98765, predictorUsage: [],
        rollingSavings: 3, rolling12MonthImprovement: 3, missingValueWarning: false
      }],
      groups: [{
        monthlyAnalysisSummaryData: [{
          date, fiscalYear: 2024, isBanked: true, isIntermediateBanked: true, savingsBanked: 4
        }]
      }]
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('Banked savings added');
    expect(text).toContain('Transition period');
    expect(text).toContain('—');
    expect(text).not.toContain('98,765');
  });

  it('copies the rendered shared table without losing the current page', async () => {
    fixture.componentInstance.paging.currentPage.set(2);
    fixture.detectChanges();
    const table = fixture.nativeElement.querySelector('table');
    expect(table.querySelector('caption')).toBeNull();
    expect(table.getAttribute('aria-label')).toBe('Facility monthly analysis results');
    const copyButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Copy Table'))!;
    copyButton.click();
    await vi.waitFor(() => expect(TestBed.inject(CopyTableService).copyTable).toHaveBeenCalledWith(expect.objectContaining({ nativeElement: table })));
    expect(fixture.componentInstance.paging.currentPage()).toBe(2);
  });
});

function selectPageSize(host: HTMLElement, value: number | 'All'): void {
  const select = host.querySelector('select');
  const option = Array.from(select?.options ?? []).find(item => item.textContent?.trim() === String(value));
  expect(select).not.toBeNull();
  expect(option).toBeDefined();
  select!.value = option!.value;
  select!.dispatchEvent(new Event('change'));
}

function monthlyRows(count: number): any[] {
  return Array.from({ length: count }, (_, index) => ({
    date: new Date(2024, index, 1), fiscalYear: 2024 + Math.floor(index / 12),
    energyUse: index, predictorUsage: [], missingValueWarning: false
  }));
}
