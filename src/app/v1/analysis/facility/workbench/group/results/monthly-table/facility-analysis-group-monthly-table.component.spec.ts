import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { FacilityAnalysisGroupContext } from '../../facility-analysis-group-context.service';
import { FacilityAnalysisGroupResultsService } from '../calculation/facility-analysis-group-results.service';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { FacilityAnalysisGroupMonthlyTableComponent } from './facility-analysis-group-monthly-table.component';

describe('FacilityAnalysisGroupMonthlyTableComponent', () => {
  let fixture: ComponentFixture<FacilityAnalysisGroupMonthlyTableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FacilityAnalysisGroupMonthlyTableComponent],
      providers: [
        { provide: CopyTableService, useValue: { copyTable: vi.fn() } },
        {
          provide: FacilityAnalysisGroupContext,
          useValue: {
            group: signal({ idbGroupId: 'group-a', predictorVariables: [] }),
            workbench: { facility: signal({ fiscalYear: 'calendarYear', fiscalYearMonth: 0 }) },
            autosave: { draft: signal({ analysisCategory: 'energy', energyUnit: 'MMBtu', hasBanking: false }) }
          }
        },
        {
          provide: FacilityAnalysisGroupResultsService,
          useValue: {
            state: signal({ state: 'ready', monthly: monthlyRows(30) }),
            hasBlockingErrors: signal(false)
          }
        },
        AnalysisResultsDisplayService,
        { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
      ]
    }).compileComponents();
    fixture = TestBed.createComponent(FacilityAnalysisGroupMonthlyTableComponent);
    fixture.detectChanges();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('navigates rendered rows and clamps when refreshed results have fewer months', () => {
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Page 3"]')!.click(); fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(3);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(6);
    (TestBed.inject(FacilityAnalysisGroupResultsService) as any).state.set({ state: 'ready', monthly: monthlyRows(2) });
    fixture.detectChanges();
    expect(fixture.componentInstance.paging.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelector('app-pagination')).toBeNull();
  });

  it('sorts the full history before paging and shows the entire history with All', () => {
    const root = fixture.nativeElement as HTMLElement;
    const month = root.querySelector<HTMLButtonElement>('th[aria-sort] button')!;
    const firstMonth = () => root.querySelector('tbody tr th')?.textContent?.trim();
    expect(Array.from(root.querySelectorAll('select option'), option => option.textContent?.trim())).toEqual(['12', '24', '36', 'All']);
    expect(month.textContent?.trim()).toBe('Month');
    expect(firstMonth()).toBe('Jan 2024');
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Next page"]')!.click();
    fixture.detectChanges();
    expect(firstMonth()).toBe('Jan 2025');
    month.click();
    fixture.detectChanges();
    expect(month.parentElement?.getAttribute('aria-sort')).toBe('descending');
    expect(firstMonth()).toBe('Jun 2026');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(12);
    const yearDivider = root.querySelector('tbody tr.v1-analysis-results__fiscal-year-end');
    expect(yearDivider?.querySelector('th')?.textContent?.trim()).toBe('Jan 2026');
    expect(yearDivider?.nextElementSibling?.querySelector('th')?.textContent?.trim()).toBe('Dec 2025');

    selectPageSize(root, 'All');
    fixture.detectChanges();
    expect(root.querySelectorAll('tbody tr')).toHaveLength(30);
    expect(root.querySelector('app-pagination')).toBeNull();
    month.click();
    selectPageSize(root, 24);
    fixture.detectChanges();
    expect(firstMonth()).toBe('Jan 2024');
    expect(root.querySelectorAll('tbody tr')).toHaveLength(24);
  });

  it('shows only selected model predictors by default and keeps unused candidates selectable', () => {
    const context = TestBed.inject(FacilityAnalysisGroupContext) as any;
    const predictors = ['Production', 'Heating', 'Cooling'].map(name => ({ id: name, name, productionInAnalysis: true }));
    context.group.set({
      idbGroupId: 'group-a', analysisType: 'regression', isGeneratedModel: true,
      predictorVariables: predictors, selectedModelId: 'chosen',
      models: [{ modelId: 'alternative', predictorVariables: [predictors[2]] },
        { modelId: 'chosen', predictorVariables: predictors.slice(0, 2) }]
    });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const headers = () => Array.from(root.querySelectorAll('thead tr:last-child th'), header => header.textContent?.trim());
    const defaultHeaders = ['Month', 'Actual', 'Modeled', 'Adjusted baseline use', 'Production', 'Heating', 'Savings', 'Rolling 12-month improvement'];
    expect(headers()).toEqual(defaultHeaders);
    clickButton('Choose Columns');
    const cooling = Array.from(root.querySelectorAll('label')).find(label => label.textContent?.trim() === 'Cooling')!;
    expect(cooling.querySelector('input')?.checked).toBe(false);
    cooling.querySelector('input')!.click();
    clickButton('Apply');
    expect(headers()).toContain('Cooling');
    clickButton('Choose Columns');
    clickButton('Use Defaults');
    clickButton('Apply');
    expect(headers()).toEqual(defaultHeaders);

    function clickButton(label: string): void {
      Array.from(root.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!.click();
      fixture.detectChanges();
    }
  });

  it('renders banked, savings, transition, and model markers and suppresses transition-derived values', () => {
    const context = TestBed.inject(FacilityAnalysisGroupContext) as any;
    context.group.set({
      idbGroupId: 'group-a', analysisType: 'regression', isGeneratedModel: true,
      regressionModelYear: 2024, predictorVariables: []
    });
    context.autosave.draft.set({ analysisCategory: 'energy', energyUnit: 'MMBtu', hasBanking: true });
    const rows = [
      {
        date: new Date(2024, 0, 1), fiscalYear: 2024, energyUse: 10, modeledEnergy: 11, adjusted: 11,
        predictorUsage: [], isBanked: true, isIntermediateBanked: false, savingsBanked: 2,
        rollingSavings: 2, rolling12MonthImprovement: 2, missingValueWarning: false
      },
      {
        date: new Date(2024, 1, 1), fiscalYear: 2024, energyUse: 12, modeledEnergy: 98765, adjusted: 98765,
        predictorUsage: [], isBanked: true, isIntermediateBanked: true, savingsBanked: 0,
        rollingSavings: 3, rolling12MonthImprovement: 3, missingValueWarning: false
      }
    ];
    (TestBed.inject(FacilityAnalysisGroupResultsService) as any).state.set({ state: 'ready', monthly: rows });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('Banked source period');
    expect(text).toContain('Banked savings added');
    expect(text).toContain('Transition period');
    expect(text).toContain('Model period');
    expect(text).toContain('—');
    expect(text).not.toContain('98,765');
  });
});

function selectPageSize(host: HTMLElement, value: number | 'All'): void {
  const select = host.querySelector('select');
  const option = Array.from(select?.options ?? []).find(item => item.textContent?.trim() === String(value));
  expect(select).not.toBeNull();
  expect(option, `Rows options: ${Array.from(select?.options ?? [], item => item.textContent?.trim()).join(', ')}`).toBeDefined();
  select!.value = option!.value;
  select!.dispatchEvent(new Event('change'));
}

function monthlyRows(count: number): any[] {
  return Array.from({ length: count }, (_, index) => ({
    date: new Date(2024, index, 1), fiscalYear: 2024 + Math.floor(index / 12),
    energyUse: index, predictorUsage: [], missingValueWarning: false
  }));
}
