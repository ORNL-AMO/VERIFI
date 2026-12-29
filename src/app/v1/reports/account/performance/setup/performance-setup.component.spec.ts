import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { accountReportSnapshot } from '../../testing/account-report-test-fixtures';
import { setupAccountReportWorkbench } from '../../testing/account-report-workbench-test-setup';
import { PerformanceEditor } from '../editing/performance-editor.service';
import { reportAnalysisToken } from '../../workbench/account-report-workbench.models';

describe('Performance setup reporting years', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the selected analysis period and restores the saved period after discarding an analysis change', async () => {
    const original = analysisReportFixture();
    const skipped = { ...original.facilities[0], id: 90, guid: 'skipped-facility' };
    const skippedMeter = { ...original.meters[0], id: 91, guid: 'skipped-meter', facilityId: skipped.guid };
    const analysis = original.accountAnalyses[0];
    const skippedAnalysis = { ...original.facilityAnalyses[0], id: 92, guid: 'skipped-analysis', facilityId: skipped.guid };
    const expanded = { ...analysis, id: 93, guid: 'expanded-analysis', name: 'Both plants', baselineYear: 2023,
      facilityAnalysisItems: [...analysis.facilityAnalysisItems, { facilityId: skipped.guid, analysisItemId: skippedAnalysis.guid }] };
    analysis.facilityAnalysisItems.push({ facilityId: skipped.guid, analysisItemId: 'skip' });
    const snapshot = {
      ...original,
      facilities: [...original.facilities, skipped],
      facilityAnalyses: [...original.facilityAnalyses, skippedAnalysis],
      accountAnalyses: [analysis, expanded],
      meters: [...original.meters, skippedMeter],
      meterData: [
        ...original.meterData.filter(reading => reading.year <= 2023),
        ...original.meterData.filter(reading => reading.year === 2023).map(reading => ({
          ...reading, id: reading.id! + 100, guid: `skipped-${reading.guid}`, facilityId: skipped.guid, meterId: skippedMeter.guid, year: 2025
        }))
      ],
      accountReports: [{ ...original.accountReports[0], reportType: 'performance' as const, reportYear: 2025,
        performanceReportSetup: { ...original.accountReports[0].performanceReportSetup, analysisItemId: 'account-analysis' } }]
    };
    const meters = getCalanderizedMeterData(snapshot.meters, snapshot.meterData, snapshot.account, false,
      { energyIsSource: true, neededUnits: 'MMBtu' }, [], [], snapshot.facilities, snapshot.account.assessmentReportVersion, []);
    const view = await setupAccountReportWorkbench(snapshot, [
      { provide: WorkspaceCalendarizationService, useValue: {
        calendarizeBase: () => of({ state: 'ready', meters }), project: () => ({ state: 'ready', meters })
      } }
    ]);
    const workbench = await view.open('report');
    const editor = workbench.workbench.session()!.injector.get(PerformanceEditor);
    const root = view.harness.fixture.nativeElement as HTMLElement;
    const year = root.querySelector<HTMLSelectElement>('#performance-report-year')!;
    const offeredYears = () => [...year.options].map(option => option.textContent?.trim());
    const savedAnalysisYears = ['Not selected', '2025 — saved year unavailable', '2022', '2023'];
    expect(offeredYears()).toEqual(savedAnalysisYears);
    expect(year.selectedOptions[0].textContent?.trim()).toBe('2025 — saved year unavailable');
    expect(workbench.workbench.canContinue()).toBe(false);
    expect(view.updateSetup).not.toHaveBeenCalled();

    editor.name.setValue('');
    editor.form.controls.analysis.setValue(reportAnalysisToken({ scope: 'account', analysisGuid: expanded.guid }));
    view.harness.detectChanges();
    expect(offeredYears()).toEqual(['Not selected', '2023', '2025']);
    editor.discard();
    view.harness.detectChanges();
    expect(offeredYears()).toEqual(savedAnalysisYears);
    expect(workbench.workbench.canContinue()).toBe(false);
    expect(view.updateSetup).not.toHaveBeenCalled();

    year.value = [...year.options].find(option => option.textContent?.trim() === '2023')!.value;
    year.dispatchEvent(new Event('change'));
    expect(await editor.flush()).toBe(true);
    expect(view.updateSetup).toHaveBeenCalledExactlyOnceWith('report', { reportYear: 2023 });
    expect(workbench.workbench.canContinue()).toBe(true);
  });
});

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

describe('Performance setup performer count', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function setup(count: number, selected = true) {
    const snapshot = accountReportSnapshot(), facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    snapshot.facilities = Array.from({ length: count }, (_, index) => ({ ...facility, id: 100 + index, guid: `facility-${index}` }));
    snapshot.facilityAnalyses = snapshot.facilities.map((item, index) => ({ ...analysis, id: 200 + index,
      guid: `analysis-${index}`, facilityId: item.guid }));
    snapshot.accountAnalyses[0].facilityAnalysisItems = snapshot.facilityAnalyses.map(item => ({ facilityId: item.facilityId, analysisItemId: item.guid }));
    snapshot.accountReports[0].reportType = 'performance';
    snapshot.accountReports[0].performanceReportSetup.analysisItemId = selected ? snapshot.accountAnalyses[0].guid : undefined;
    snapshot.accountReports[0].performanceReportSetup.numberOfTopPerformers = 5;
    const view = await setupAccountReportWorkbench(snapshot, [{ provide: WorkspaceCalendarizationService, useValue: {
      calendarizeBase: () => of({ state: 'ready', meters: [] }), project: () => ({ state: 'ready', meters: [] })
    } }]);
    const workbench = await view.open(); view.harness.detectChanges();
    const editor = workbench.workbench.session()!.injector.get(PerformanceEditor);
    const select = view.harness.fixture.nativeElement.querySelector('#performance-count') as HTMLSelectElement;
    const options = () => [...select.options].map(option => Number(option.textContent));
    const current = () => Number(select.selectedOptions[0]?.textContent);
    const choose = (value: number) => {
      select.value = [...select.options].find(option => Number(option.textContent) === value)!.value;
      select.dispatchEvent(new Event('change', { bubbles: true })); view.harness.detectChanges();
    };
    return { ...view, editor, select, options, current, choose };
  }

  it.each([1, 3, 10, 18])('offers only available counts for %s facilities without saving its effective default', async count => {
    const view = await setup(count);
    expect(view.options()).toEqual(Array.from({ length: Math.min(10, count) + 1 }, (_, index) => index));
    expect(view.current()).toBe(Math.min(5, count));
    expect(view.select.disabled).toBe(false);
    expect(view.editor.form.controls.performance.controls.numberOfTopPerformers.value).toBe(5);
    expect(view.updateSetup).not.toHaveBeenCalled();
  });

  it('preserves the preference through unrelated saves and inclusion changes, and persists explicit count choices', async () => {
    const view = await setup(3);
    view.editor.name.setValue('Renamed'); await view.editor.flush(); view.harness.detectChanges();
    expect(view.updateSetup).toHaveBeenCalledExactlyOnceWith('account-report', { name: 'Renamed' });
    expect(view.current()).toBe(3);
    const analysis = view.store.accountAnalyses()[0];
    const reduced = { ...analysis, facilityAnalysisItems: analysis.facilityAnalysisItems.slice(0, 1) };
    view.store.publishCommittedPatch({ collections: [{ collection: 'accountAnalyses', upsert: [reduced] }] }); view.harness.detectChanges();
    expect(view.options()).toEqual([0, 1]); expect(view.current()).toBe(1);
    view.store.publishCommittedPatch({ collections: [{ collection: 'accountAnalyses', upsert: [analysis] }] }); view.harness.detectChanges();
    expect(view.current()).toBe(3); expect(view.updateSetup).toHaveBeenCalledTimes(1);
    view.choose(2); await view.editor.flush(); view.harness.detectChanges();
    expect(view.updateSetup).toHaveBeenLastCalledWith('account-report', { performance: { numberOfTopPerformers: 2 } });
    expect(view.store.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(2);
    await view.open('account-report', 'setup'); view.harness.detectChanges(); expect(view.current()).toBe(2);
    view.choose(0); await view.editor.flush(); view.harness.detectChanges();
    expect(view.current()).toBe(0); expect(view.store.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(0);
  });

  it('restores the larger saved preference when switching back to an analysis with more facilities', async () => {
    const view = await setup(8), original = view.store.accountAnalyses()[0];
    const smaller = { ...original, id: 400, guid: 'smaller-analysis', name: 'Smaller analysis',
      facilityAnalysisItems: original.facilityAnalysisItems.slice(0, 3) };
    view.store.publishCommittedPatch({ collections: [{ collection: 'accountAnalyses', upsert: [smaller] }] }); view.harness.detectChanges();
    view.editor.form.controls.analysis.setValue(reportAnalysisToken({ scope: 'account', analysisGuid: smaller.guid }));
    await view.editor.flush(); view.harness.detectChanges(); expect(view.current()).toBe(3);
    expect(view.updateSetup).toHaveBeenLastCalledWith('account-report', { analysis: { scope: 'account', analysisGuid: smaller.guid } });
    view.editor.form.controls.analysis.setValue(reportAnalysisToken({ scope: 'account', analysisGuid: original.guid }));
    await view.editor.flush(); view.harness.detectChanges(); expect(view.current()).toBe(5);
    expect(view.store.accountReports()[0].performanceReportSetup.numberOfTopPerformers).toBe(5);
  });

  it.each([[0, true], [3, false]] as const)('disables the picker with %s facilities and selected analysis=%s', async (count, selected) => {
    const view = await setup(count, selected);
    expect(view.select.disabled).toBe(true); expect(view.options()).toEqual([0]);
    expect(view.updateSetup).not.toHaveBeenCalled();
    expect(view.editor.form.controls.performance.controls.numberOfTopPerformers.value).toBe(5);
  });
});
