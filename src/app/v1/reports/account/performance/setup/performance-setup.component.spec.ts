import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { accountReportSnapshot } from '../../testing/account-report-test-fixtures';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';

describe('Performance setup baseline comparison', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function setup(category: 'energy' | 'water', analysisYear: number | undefined, corporateYear: number | undefined,
    enabled = true, selected = true) {
    const snapshot = accountReportSnapshot();
    snapshot.accountReports[0].reportType = 'performance';
    snapshot.accountReports[0].performanceReportSetup.analysisItemId = selected ? 'account-analysis' : undefined;
    snapshot.accountAnalyses[0].analysisCategory = category;
    snapshot.accountAnalyses[0].baselineYear = analysisYear!;
    Object.assign(snapshot.account.sustainabilityQuestions, {
      energyReductionGoal: enabled, waterReductionGoal: enabled,
      energyReductionBaselineYear: category === 'energy' ? corporateYear : 1990,
      waterReductionBaselineYear: category === 'water' ? corporateYear : 1990
    });
    const view = await setupAccountReportWorkbench(snapshot, [
      { provide: WorkspaceCalendarizationService, useValue: {
        calendarizeBase: () => of({ state: 'ready', meters: [] }), project: () => ({ state: 'ready', meters: [] })
      } }
    ]);
    await view.open(); view.harness.detectChanges();
    const warnings = () => [...(view.harness.fixture.nativeElement as HTMLElement)
      .querySelectorAll('app-performance-setup .v1-alert--warning')].filter(item => /baseline/i.test(item.textContent ?? ''));
    return { ...view, warnings };
  }

  for (const category of ['energy', 'water'] as const) {
    it.each([
      ['no selected analysis', 2022, 2020, true, false],
      ['missing analysis baseline', undefined, 2020, true, true],
      ['missing corporate baseline', 2022, undefined, true, true],
      ['invalid analysis baseline', NaN, 2020, true, true],
      ['invalid corporate baseline', 2022, Infinity, true, true],
      ['placeholder corporate baseline', 2022, 0, true, true],
      ['fractional corporate baseline', 2022, 2020.5, true, true],
      ['matching baselines', 2022, 2022, true, true],
      ['disabled goal', 2022, 2020, false, true]
    ] as const)(`does not warn for ${category} with %s`, async (_case, analysisYear, corporateYear, enabled, selected) => {
      const view = await setup(category, analysisYear, corporateYear, enabled, selected);
      expect(view.warnings()).toHaveLength(0);
      expect(view.updateSetup).not.toHaveBeenCalled();
    });

    it(`shows both ${category} baseline years and clears the warning when they match`, async () => {
      const view = await setup(category, 2022, 2020);
      expect(view.warnings()).toHaveLength(1);
      expect(view.warnings()[0].textContent).toContain('Analysis baseline year (2022)');
      expect(view.warnings()[0].textContent).toContain(`corporate ${category} goal baseline year (2020)`);
      const account = view.store.account()!;
      view.store.publish({ ...view.store.snapshot()!, account: { ...account, sustainabilityQuestions: {
        ...account.sustainabilityQuestions, [category === 'water' ? 'waterReductionBaselineYear' : 'energyReductionBaselineYear']: 2022
      } } });
      view.harness.detectChanges();
      expect(view.warnings()).toHaveLength(0);
      expect(view.updateSetup).not.toHaveBeenCalled();
    });
  }
});
