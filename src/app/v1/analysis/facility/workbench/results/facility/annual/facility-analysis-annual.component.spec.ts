import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FacilityAnalysisWorkbenchContext } from '../../../facility-analysis-workbench-context.service';
import { FacilityAnalysisResultsService } from '../../calculation/facility-analysis-results.service';
import { LocalStorageService } from 'ngx-webstorage';
import { AnalysisResultsDisplayService } from '@app/v1/shared/analysis-results/display/analysis-results-display.service';
import { FacilityAnalysisAnnualComponent } from './facility-analysis-annual.component';

describe('FacilityAnalysisAnnualComponent', () => {
  it('aggregates group markers and suppresses facility transition-derived values', () => {
    const transitionGroupRow = {
      year: 2024, isBanked: true, isIntermediateBanked: true, savingsBanked: 4
    };
    TestBed.configureTestingModule({
      imports: [FacilityAnalysisAnnualComponent],
      providers: [
        {
          provide: FacilityAnalysisWorkbenchContext,
          useValue: {
            analysis: signal({ analysisCategory: 'energy', energyUnit: 'MMBtu', hasBanking: true }),
            analysisGuid: signal('analysis-a'),
            hasBlockingErrors: signal(false),
            workspace: { facilityPredictors: signal([]) }
          }
        },
        {
          provide: FacilityAnalysisResultsService,
          useValue: {
            state: signal({
              state: 'ready',
              annual: [{
                year: 2024, energyUse: 200, adjusted: 99999, predictorUsage: [],
                totalSavingsPercentImprovement: 6
              }],
              groups: [{ annualAnalysisSummaryData: [transitionGroupRow] }]
            })
          }
        },
        AnalysisResultsDisplayService,
        { provide: LocalStorageService, useValue: { retrieve: vi.fn(), store: vi.fn() } }
      ]
    });
    const fixture = TestBed.createComponent(FacilityAnalysisAnnualComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent.replace(/\s+/g, ' ');
    expect(Array.from(fixture.nativeElement.querySelectorAll('app-analysis-results-table thead tr:last-child th') as NodeListOf<HTMLElement>)
      .map(header => header.textContent?.trim())).toEqual([
      'Year', 'Actual use', 'Adjusted baseline use', 'Total savings % improvement', 'Annual savings % improvement'
    ]);
    expect(text).toContain('Transition period');
    expect(text).toContain('Banked savings added');
    expect(text).not.toContain('99,999');
    expect(text).not.toContain('Model period');
    expect(fixture.componentInstance.charts().useRows[0].values['calculated']).toBeNull();
    expect(fixture.componentInstance.charts().improvementRows[0].values['annualImprovement']).toBeNull();
  });
});
