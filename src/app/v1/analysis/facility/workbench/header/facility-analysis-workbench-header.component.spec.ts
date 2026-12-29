import { analysisDependencyMessage as facilityAnalysisDependencyMessage } from '@app/v1/shared/analysis-results/analysis-dependency-message';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { makeFinding, StatusItem } from '@app/v1/status/status.models';
import { presentFinding } from '@app/v1/status/status.catalog';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { FacilityAnalysisAutosaveService } from '../editing/facility-analysis-autosave.service';
import { FacilityAnalysisWorkbenchContext } from '../facility-analysis-workbench-context.service';
import { FacilityAnalysisWorkbenchNavigationService } from '../navigation/facility-analysis-workbench-navigation.service';
import { FacilityAnalysisResultsService } from '../results/calculation/facility-analysis-results.service';
import { AccountAnalysisReturnService } from '../navigation/account-analysis-return.service';
import { ReportAnalysisReturnService } from '@app/v1/reports/shared/analysis-inspection/report-analysis-return.service';
import {
  FacilityAnalysisWorkbenchHeaderComponent,
  facilityAnalysisResultOutcome
} from './facility-analysis-workbench-header.component';

describe('facility analysis workbench header', () => {
  it('projects the report-year savings improvement into the header facts', () => {
    expect(facilityAnalysisResultOutcome({
      state: 'ready', analysisGuid: 'analysis-a', fingerprint: 'fingerprint-a', reportYear: 2025,
      annual: [
        { year: 2024, totalSavingsPercentImprovement: 4.2 },
        { year: 2025, totalSavingsPercentImprovement: 8.75 }
      ] as any,
      monthly: [{ date: new Date(2026, 0, 1), rolling12MonthImprovement: 7.5 } as any], groups: []
    }, 'saved', false, { fiscalYear: 'calendarYear' } as any)).toEqual({
      state: 'ready',
      summary: {
        annual: { periodLabel: '2025', value: 8.75 },
        monthly: { periodLabel: 'Jan 2026', value: 7.5 }
      }
    });
  });

  it.each([
    [{ state: 'loading', analysisGuid: 'analysis-a', fingerprint: 'fingerprint-b' }, 'saved', false, 'Calculating…'],
    [{ state: 'waiting', analysisGuid: 'analysis-a', reason: 'calendarization' }, 'saved', false, 'Preparing data…'],
    [{ state: 'waiting', analysisGuid: 'analysis-a', reason: 'autosave' }, 'saving', false, 'Waiting for save…'],
    [{ state: 'waiting', analysisGuid: 'analysis-a', reason: 'autosave' }, 'invalid', false, 'Setup incomplete'],
    [{ state: 'waiting', analysisGuid: 'analysis-a', reason: 'blocked' }, 'saved', false, 'Setup incomplete'],
    [{ state: 'waiting', analysisGuid: 'analysis-a', reason: 'status' }, 'saved', true, 'Setup incomplete'],
    [{ state: 'error', analysisGuid: 'analysis-a', fingerprint: 'fingerprint-b', message: 'failed' }, 'saved', false, 'Calculation failed']
  ] as const)('reports the result fact state without implying blocked work is calculating', (state, autosaveState, hasBlockingErrors, message) => {
    expect(facilityAnalysisResultOutcome(state, autosaveState, hasBlockingErrors)).toEqual({
      state: message === 'Setup incomplete' ? 'blocked' : message === 'Calculation failed' ? 'error' : 'loading',
      message
    });
  });

  it('summarizes downstream dependency counts with natural singular and plural labels', () => {
    expect(facilityAnalysisDependencyMessage(0, 0, 0)).toBeUndefined();
    expect(facilityAnalysisDependencyMessage(1, 0, 0)).toBe('Changes can affect 1 account analysis.');
    expect(facilityAnalysisDependencyMessage(2, 1, 3)).toBe(
      'Changes can affect 2 account analyses, 1 report, and 3 banking consumers.'
    );
  });

  it('renders outcomes and group equations inside the shared collapsible facts region', async () => {
    const analysis = {
      guid: 'analysis-a', facilityId: 'facility-a', name: 'Energy analysis', analysisCategory: 'energy',
      baselineYear: 2022, energyIsSource: false, energyUnit: 'MMBtu', groups: [{
        idbGroupId: 'group-a', analysisType: 'absoluteEnergyConsumption', predictorVariables: []
      }]
    } as any;
    const findings = signal<StatusItem[]>([{
      id: 'group-warning', code: 'analysis-group.model.invalid', severity: 'warning', category: 'readiness',
      entity: { name: 'Analysis A', kind: 'analysis-group', guid: 'analysis-a:group-a', accountGuid: 'account-a', facilityGuid: 'facility-a' },
      evidence: {}, title: 'Review regression model', description: 'Model needs review.', todo: true,
      destination: { kind: 'facility-analysis', facilityGuid: 'facility-a', analysisGuid: 'analysis-a', scope: 'group', groupGuid: 'group-a', tab: 'regression' }
    }]);
    const factsExpanded = signal(true);
    const hasBlockingErrors = signal(false);
    const navigationBlocked = signal(false);
    const electricityWarning = { groupGuid: 'group-a', label: 'Electricity', route: ['/group-a', 'regression'] };
    const modelWarningGroups = signal([electricityWarning]);
    const openModelWarning = vi.fn();
    const isActiveForReporting = signal(false);
    const singleSite = signal(false);
    const returnOrigin = signal({ accountGuid: 'account-a', accountAnalysisGuid: 'account-analysis-a', facilityGuid: 'facility-a' });
    const returnToAccountAnalysis = vi.fn();
    const reportOrigin = signal<{ accountGuid: string; reportGuid: string } | undefined>(undefined);
    const returnToReport = vi.fn().mockResolvedValue(true);
    const flush = vi.fn().mockResolvedValue(false);
    await TestBed.configureTestingModule({
      imports: [FacilityAnalysisWorkbenchHeaderComponent],
      providers: [
        provideRouter([]),
        { provide: ReportAnalysisReturnService, useValue: { origin: reportOrigin, returnToReport } },
        {
          provide: FacilityAnalysisWorkbenchContext,
          useValue: {
            account: signal({ guid: 'account-a', name: 'Account A' }),
            facility: signal({ guid: 'facility-a', name: 'Facility A', fiscalYear: 'nonCalendarYear' }),
            analysis: signal(analysis), analyses: signal([analysis]),
            meterGroups: signal([{ guid: 'group-a', name: 'Electricity' }]),
            stages: signal([
              { kind: 'group', groupGuid: 'group-a', label: 'Electricity' },
              { kind: 'group', groupGuid: 'group-b', label: 'Natural Gas' }
            ]),
            hasBlockingErrors, findings, isActiveForReporting, status: { state: signal('ready') },
            workspace: { accountAnalyses: signal([]), selectedFacilityReports: signal([]) },
          }
        },
        {
          provide: FacilityAnalysisAutosaveService,
          useValue: {
            draft: signal(analysis), state: signal('saved'), error: signal(undefined),
            retry: vi.fn(), discard: vi.fn(), flush
          }
        },
        {
          provide: FacilityAnalysisResultsService,
          useValue: { state: signal({
            state: 'ready', analysisGuid: 'analysis-a', fingerprint: 'fingerprint-a', reportYear: 2025,
            annual: [{ year: 2025, totalSavingsPercentImprovement: 8.75 }],
            monthly: [{ date: new Date(2026, 8, 1), rolling12MonthImprovement: 7.9 }],
            groups: []
          }) }
        },
        {
          provide: FacilityAnalysisWorkbenchNavigationService,
          useValue: { modelWarningGroups, modelWarningRoute: () => modelWarningGroups()[0]?.route,
            currentStage: signal({ groupGuid: 'group-a' }),
            navigationBlocked, openModelWarning }
        },
        {
          provide: AccountAnalysisReturnService,
          useValue: { origin: returnOrigin, returnToAccountAnalysis }
        },
        {
          provide: WorkspaceNavigationService,
          useValue: {
            accountAnalysisRoute: (accountGuid: string) => ['/account', accountGuid, 'analysis', 'dashboard'],
            isSingleSiteWorkspace: singleSite,
            facilityInventoryLink: (guid: string) => singleSite() ? { route: ['/facility', guid, 'analyses'] }
              : { route: ['/account', 'account-a', 'analysis', 'dashboard'], queryParams: { facility: guid } },

            facilityAnalysisWorkbenchRoute: (facilityGuid: string, analysisGuid: string) => [
              '/facility', facilityGuid, 'analysis', analysisGuid
            ]
          }
        },
        {
          provide: WorkbenchLayoutService,
          useValue: {
            factsExpanded: factsExpanded.asReadonly(),
            toggleFacts: () => factsExpanded.update(expanded => !expanded)
          }
        }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(FacilityAnalysisWorkbenchHeaderComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const breadcrumbs = Array.from<HTMLAnchorElement>(host.querySelectorAll('app-page-identity nav a'));

    expect(breadcrumbs.map(link => link.textContent?.trim())).toEqual(['Account A', 'Facility A']);
    expect(breadcrumbs.map(link => link.getAttribute('href'))).toEqual([
      '/account/account-a/analysis/dashboard',
      '/account/account-a/analysis/dashboard?facility=facility-a'
    ]);
    expect(host.textContent).toContain('Latest full year · FY 2025');
    expect(host.textContent).toContain('8.75%');
    expect(host.textContent).toContain('Latest month · Sep 2026');
    expect(host.textContent).toContain('Electricity');
    expect(host.textContent).toContain('Modeled energy = baseline-period actual consumption');
    const returnButton = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('Return to Account Analysis'));
    expect(returnButton).toBeTruthy();
    returnButton?.click();
    expect(returnToAccountAnalysis).toHaveBeenCalledOnce();
    const reportButton = () => [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.includes('Return to Report'));
    expect(reportButton()).toBeUndefined();
    reportOrigin.set({ accountGuid: 'account-a', reportGuid: 'report-a' }); fixture.detectChanges();
    reportButton()!.click(); await vi.waitFor(() => expect(flush).toHaveBeenCalledOnce());
    expect(returnToReport).not.toHaveBeenCalled();
    flush.mockResolvedValue(true); reportButton()!.click();
    await vi.waitFor(() => expect(returnToReport).toHaveBeenCalledOnce());
    reportOrigin.set(undefined); fixture.detectChanges(); expect(reportButton()).toBeUndefined();

    const toggle = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find(button => button.textContent?.includes('Hide facts'));
    if (!toggle) throw new Error('Facts toggle not found');
    toggle.click();
    fixture.detectChanges();

    const summaryChips = fixture.debugElement.queryAll(By.css('.v1-data-workbench-actions .v1-chip'));
    expect(summaryChips.map(chip => chip.nativeElement.textContent.trim())).toEqual(['Exploratory', 'Energy', 'Ready with warnings']);
    expect(summaryChips.map(chip => chip.query(By.css('app-ui-icon')).componentInstance.name))
      .toEqual(['exploratoryAnalysis', 'energy', 'warning']);
    const reviewButton = summaryChips[2].nativeElement as HTMLButtonElement;
    navigationBlocked.set(true);
    fixture.detectChanges();
    expect(reviewButton.disabled).toBe(true);
    navigationBlocked.set(false);
    fixture.detectChanges();
    reviewButton.click();
    expect(openModelWarning).toHaveBeenCalledOnce();
    hasBlockingErrors.set(true);
    fixture.detectChanges();
    expect(host.querySelector('.v1-chip--danger')?.textContent?.trim()).toBe('Needs attention');
    expect(host.querySelector('#v1-facility-model-warning')).toBeNull();
    expect(host.querySelector('[aria-label="Review regression model for Electricity"]')).not.toBeNull();
    hasBlockingErrors.set(false);
    isActiveForReporting.set(true);
    fixture.detectChanges();
    expect(summaryChips[0].nativeElement.textContent.trim()).toBe('Active');
    expect(summaryChips[0].query(By.css('app-ui-icon')).componentInstance.name).toBe('target');
    expect(host.querySelector<HTMLElement>('#v1-analysis-workbench-facts')?.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const statusNotes = host.querySelector('app-analysis-status-notes');
    expect(statusNotes?.closest('[hidden]')).toBeNull();

    const groupWarning = findings()[0];
    const otherWarning = presentFinding(makeFinding('analysis-group.model.invalid', 'warning', 'quality', {
      ...groupWarning.entity, guid: 'analysis-a:group-b', name: 'Analysis A · Natural Gas'
    }));
    findings.set([groupWarning, otherWarning]);
    modelWarningGroups.set([electricityWarning, { groupGuid: 'group-b', label: 'Natural Gas', route: ['/group-b', 'regression'] }]);
    fixture.detectChanges();
    const warningList = host.querySelector('[aria-label="Regression model warnings"]')!;
    expect(warningList.querySelectorAll('li')).toHaveLength(1);
    expect(warningList.querySelector('strong')?.textContent).toBe('Review regression model');
    expect(statusNotes?.querySelector('ul')).toBeNull();
    const groupButtons = [...warningList.querySelectorAll<HTMLButtonElement>('button')];
    expect(groupButtons.map(button => button.textContent?.trim())).toEqual(['Electricity', 'Natural Gas']);
    expect(warningList.querySelector('.v1-analysis-workbench__model-warning-group--current')).toBe(groupButtons[0]);
    groupButtons[1].click();
    expect(openModelWarning).toHaveBeenLastCalledWith('group-b');
    navigationBlocked.set(true);
    fixture.detectChanges();
    expect(groupButtons.every(button => button.disabled)).toBe(true);
    navigationBlocked.set(false);

    const regressionFindings = ['group-a', 'group-b', 'group-c'].map((groupGuid, index) => presentFinding(makeFinding(
      'analysis-group.setup.invalid', 'error', 'readiness',
      { kind: 'analysis-group', guid: `analysis-a:${groupGuid}`, name: groupGuid, accountGuid: 'account-a', facilityGuid: 'facility-a' },
      { analysisType: 'regression', reasons: [index === 0 ? 'missingRegressionConstant' : 'missingRegressionPredictorCoef'] }
    )));
    findings.set([...regressionFindings, groupWarning]);
    fixture.detectChanges();

    expect(statusNotes?.querySelectorAll('li')).toHaveLength(1);
    expect(statusNotes?.textContent?.match(/Complete regression setup/g)).toHaveLength(1);
    expect(statusNotes?.textContent).toContain('3 groups need regression setup.');
    expect(statusNotes?.textContent).toContain('regression constant, predictor coefficients');

    findings.set([regressionFindings[1], regressionFindings[2], groupWarning]);
    fixture.detectChanges();
    expect(statusNotes?.querySelectorAll('li')).toHaveLength(1);
    expect(statusNotes?.textContent).toContain('2 groups need regression setup.');

    findings.set([regressionFindings[2], groupWarning]);
    fixture.detectChanges();
    expect(statusNotes?.textContent).toContain(regressionFindings[2].description);
    expect(statusNotes?.textContent).not.toContain('groups need regression setup.');

    findings.set([]);
    modelWarningGroups.set([]);
    fixture.detectChanges();
    expect(statusNotes?.querySelector('ul')).toBeNull();
    expect(host.querySelector('[aria-label="Regression model warnings"]')).toBeNull();
    expect(host.querySelector('.v1-chip--success')?.textContent?.trim()).toBe('Setup complete');
    singleSite.set(true); fixture.detectChanges();
    expect(host.querySelector('app-page-identity')?.textContent).not.toContain('Account A');
    expect(Array.from(host.querySelectorAll('app-page-identity nav a')).map(link => link.textContent?.trim())).toEqual(['Analysis']);
  });
});
