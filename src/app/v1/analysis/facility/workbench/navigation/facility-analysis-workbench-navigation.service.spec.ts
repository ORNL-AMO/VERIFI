import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { vi } from 'vitest';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { StatusItem } from '@app/v1/status/status.models';
import { AnalysisAutosaveState, FacilityAnalysisAutosaveService } from '../editing/facility-analysis-autosave.service';
import { FacilityAnalysisWorkbenchContext } from '../facility-analysis-workbench-context.service';
import { AnalysisWorkbenchStage } from '../facility-analysis-workbench.models';
import { FacilityAnalysisPeriodService } from '../analysis-setup/facility-analysis-period.service';
import {
  FacilityAnalysisWorkbenchNavigationService,
  analysisNavigationRequirement
} from './facility-analysis-workbench-navigation.service';

describe('FacilityAnalysisWorkbenchNavigationService', () => {
  it('explains each condition that disables the wizard action', () => {
    expect(analysisNavigationRequirement('saving', 'analysis', false, 'group', true)).toBe('Saving changes before navigation is available.');
    expect(analysisNavigationRequirement('invalid', 'analysis', false, 'group', true)).toBe('Fix the validation errors before continuing.');
    expect(analysisNavigationRequirement('error', 'analysis', false, 'group', true)).toBe('Retry or discard the unsaved changes before continuing.');
    expect(analysisNavigationRequirement('saved', 'analysis', true, 'group', false)).toBe('Resolve the errors in Analysis Setup before continuing.');
    expect(analysisNavigationRequirement('saved', 'analysis', false, 'facility', false)).toBe('Add and complete an analysis group before viewing Facility Results.');
    expect(analysisNavigationRequirement('saved', 'group', true, 'facility', false)).toBe('Complete all analysis groups before viewing Facility Results.');
  });

  it('allows group-to-group navigation regardless of current group errors', () => {
    expect(analysisNavigationRequirement('saved', 'group', true, 'group', true)).toBeUndefined();
    expect(analysisNavigationRequirement('idle', 'used-by', true, undefined, undefined)).toBeUndefined();
  });

  it('tracks the active stage from redirected router navigation', () => {
    const events = new Subject<NavigationEnd>();
    TestBed.configureTestingModule({
      providers: [
        FacilityAnalysisWorkbenchNavigationService,
        {
          provide: Router,
          useValue: {
            url: '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/setup',
            events,
            navigate: vi.fn()
          }
        },
        {
          provide: FacilityAnalysisPeriodService,
          useValue: { bankingLatestCompleteYears: () => ({ consumer: 2025, source: 2025 }) }
        },
        {
          provide: FacilityAnalysisWorkbenchContext,
          useValue: {
            stages: signal([]),
            analysisGuid: signal('analysis-a'),
            findings: signal([]),
            facility: signal({ guid: 'facility-a' }),
            analysis: signal(undefined),
            status: { state: signal('ready') }
          }
        },
        {
          provide: FacilityAnalysisAutosaveService,
          useValue: { state: signal('saved'), draft: signal(undefined), isBlocked: signal(false) }
        },
        { provide: WorkspaceNavigationService, useValue: { openFacilityInventory: vi.fn(async () => true) } }
      ]
    });

    const navigation = TestBed.inject(FacilityAnalysisWorkbenchNavigationService);
    expect(navigation.activeStageId()).toBe('analysis');

    events.next(new NavigationEnd(
      1,
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/setup',
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a/monthly-chart'
    ));

    expect(navigation.activeStageId()).toBe('group:group-a');
    expect(navigation.activeContextTabId()).toBe('monthly-chart');

    events.next(new NavigationEnd(2, '', '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a/visualization'));
    expect(navigation.activeStageId()).toBe('group:group-a');
    expect(navigation.activeContextTabId()).toBe('visualization');

    events.next(new NavigationEnd(
      2,
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a/monthly-chart',
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/facility/group-contributions'
    ));

    expect(navigation.activeStageId()).toBe('facility');
    expect(navigation.activeContextTabId()).toBe('group-contributions');
  });

  it('redirects locked facility results to the first incomplete group', () => {
    const navigate = vi.fn();
    configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/facility/annual',
      [finding('analysis-group', 'analysis-a:group-a')],
      navigate
    );
    TestBed.flushEffects();

    expect(navigate).toHaveBeenCalledWith(stages[1].route, { replaceUrl: true, queryParams: undefined });
  });

  it('redirects a locked group deep link to Analysis Setup', () => {
    const navigate = vi.fn();
    configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-b/setup',
      [finding('facility-analysis', 'analysis-a')],
      navigate
    );
    TestBed.flushEffects();

    expect(navigate).toHaveBeenCalledWith(['/setup'], { replaceUrl: true, queryParams: undefined });
  });

  it('redirects locked Facility Results to Setup before considering incomplete groups', () => {
    const navigate = vi.fn();
    configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/facility/annual',
      [
        finding('facility-analysis', 'analysis-a'),
        finding('analysis-group', 'analysis-a:group-a')
      ],
      navigate
    );
    TestBed.flushEffects();

    expect(navigate).toHaveBeenCalledWith(['/setup'], { replaceUrl: true, queryParams: undefined });
  });

  it('backs out of early Used By to the nearest previous accessible stage', () => {
    const navigate = vi.fn();
    const navigation = configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/used-by',
      [finding('facility-analysis', 'analysis-a')],
      navigate
    );

    navigation.back();

    expect(navigate).toHaveBeenCalledWith(['/setup'], { queryParams: undefined });
  });

  it('walks each group tab in order and reverses the path across group boundaries', async () => {
    const url = '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a';
    const navigate = vi.fn();
    const navigation = configureReadyNavigation(`${url}/setup`, [], navigate);
    const events = TestBed.inject(Router).events as Subject<NavigationEnd>;
    const groupTabs = ['setup', 'visualization', 'regression', 'annual', 'monthly-table', 'monthly-chart'];

    for (const tab of groupTabs.slice(1)) {
      await navigation.continue();
      expect(navigate).toHaveBeenLastCalledWith(['/group-a', tab], { queryParams: undefined });
      events.next(new NavigationEnd(1, '', `${url}/${tab}`));
    }
    await navigation.continue();
    expect(navigate).toHaveBeenLastCalledWith(stages[2].route, { queryParams: undefined });

    events.next(new NavigationEnd(2, '', `${url.replace('group-a', 'group-b')}/setup`));
    for (const tab of [...groupTabs].reverse()) {
      await navigation.back();
      expect(navigate).toHaveBeenLastCalledWith(['/group-a', tab], { queryParams: undefined });
      events.next(new NavigationEnd(3, '', `${url}/${tab}`));
    }
    await navigation.back();
    expect(navigate).toHaveBeenLastCalledWith(stages[0].route, { queryParams: undefined });
  });

  it('skips unavailable results on the way to the next group and restores the last available tab on Back', async () => {
    const url = '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a';
    const navigate = vi.fn();
    const groupFindings = signal<readonly StatusItem[]>([finding('analysis-group', 'analysis-a:group-a')]);
    const navigation = configureReadyNavigation(`${url}/visualization`, groupFindings(), navigate, groupFindings);
    const events = TestBed.inject(Router).events as Subject<NavigationEnd>;

    await navigation.continue();
    expect(navigate).toHaveBeenLastCalledWith(['/group-a', 'regression'], { queryParams: undefined });
    events.next(new NavigationEnd(1, '', `${url}/regression`));
    await navigation.continue();
    expect(navigate).toHaveBeenLastCalledWith(stages[2].route, { queryParams: undefined });
    events.next(new NavigationEnd(2, '', `${url.replace('group-a', 'group-b')}/setup`));
    await navigation.back();
    expect(navigate).toHaveBeenLastCalledWith(['/group-a', 'regression'], { queryParams: undefined });
    events.next(new NavigationEnd(3, '', `${url}/regression`));

    groupFindings.set([]);
    await navigation.continue();
    expect(navigate).toHaveBeenLastCalledWith(['/group-a', 'annual'], { queryParams: undefined });

    groupFindings.set([finding('analysis-group', 'analysis-a:group-a')]);
    events.next(new NavigationEnd(4, '', `${url}/monthly-chart`));
    await navigation.back();
    expect(navigate).toHaveBeenLastCalledWith(['/group-a', 'regression'], { queryParams: undefined });
  });

  it('opens the current or requested group’s model warning only after safe navigation', async () => {
    const warningFindings = ['group-a', 'group-b'].map((groupGuid): StatusItem => ({
      ...finding('analysis-group', `analysis-a:${groupGuid}`),
      code: 'analysis-group.model.invalid',
      severity: 'warning',
      destination: { kind: 'facility-analysis', scope: 'group', analysisGuid: 'analysis-a', facilityGuid: 'facility-a', groupGuid, tab: 'regression' }
    }));
    const state = signal<AnalysisAutosaveState>('invalid');
    const flush = vi.fn(async () => {
      state.set('saved');
      return true;
    });
    const navigate = vi.fn();
    const navigation = configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-b/setup',
      [...warningFindings, finding('analysis-group', 'analysis-a:group-a')], navigate, undefined, { state, flush }
    );

    await navigation.openModelWarning();
    expect(navigate).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();

    state.set('dirty');
    await navigation.openModelWarning();
    expect(flush).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(
      ['/v1', 'workspace', 'facility', 'facility-a', 'analysis', 'workbench', 'analysis-a', 'group', 'group-b', 'regression'],
      { queryParams: { reviewSelectedModel: '1' }, queryParamsHandling: 'merge' }
    );

    navigate.mockClear();
    await navigation.openModelWarning('group-a');
    expect(navigate).toHaveBeenCalledExactlyOnceWith(
      ['/v1', 'workspace', 'facility', 'facility-a', 'analysis', 'workbench', 'analysis-a', 'group', 'group-a', 'regression'],
      { queryParams: { reviewSelectedModel: 'group' }, queryParamsHandling: 'merge' }
    );
    navigate.mockClear();
    await navigation.openModelWarning('group-without-warning');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('goes straight between Visualization and Annual when the group does not use Regression', async () => {
    const url = '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-b';
    const navigate = vi.fn();
    const navigation = configureReadyNavigation(`${url}/visualization`, [], navigate);

    await navigation.continue();
    expect(navigate).toHaveBeenLastCalledWith(['/group-b', 'annual'], { queryParams: undefined });
    (TestBed.inject(Router).events as Subject<NavigationEnd>).next(new NavigationEnd(1, '', `${url}/annual`));
    await navigation.back();
    expect(navigate).toHaveBeenLastCalledWith(['/group-b', 'visualization'], { queryParams: undefined });
  });

  it('waits for a pending setup edit before choosing the same group’s next tab', async () => {
    const findings = signal<readonly StatusItem[]>([]);
    const state = signal<AnalysisAutosaveState>('dirty');
    const flush = vi.fn(async () => {
      findings.set([finding('analysis-group', 'analysis-a:group-a')]);
      state.set('saved');
      return true;
    });
    const navigate = vi.fn();
    const navigation = configureReadyNavigation(
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/group/group-a/setup',
      [], navigate, findings, { state, flush }
    );

    await navigation.continue();

    expect(flush).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledExactlyOnceWith(['/group-a', 'visualization'], { queryParams: undefined });
  });
});

const analysis = {
  guid: 'analysis-a',
  groups: [
    { idbGroupId: 'group-a', analysisType: 'regression' },
    { idbGroupId: 'group-b', analysisType: 'absoluteEnergyConsumption' }
  ]
} as IdbAnalysisItem;

const stages: readonly AnalysisWorkbenchStage[] = [
  { id: 'analysis', kind: 'analysis', label: 'Analysis Setup', route: ['/setup'] },
  { id: 'group:group-a', kind: 'group', label: 'Group A', groupGuid: 'group-a', route: ['/group-a', 'setup'] },
  { id: 'group:group-b', kind: 'group', label: 'Group B', groupGuid: 'group-b', route: ['/group-b', 'setup'] },
  { id: 'facility', kind: 'facility', label: 'Facility Results', route: ['/facility'] },
  { id: 'used-by', kind: 'used-by', label: 'Used By', route: ['/used-by'] }
];

function configureReadyNavigation(
  url: string,
  findings: readonly StatusItem[],
  navigate: ReturnType<typeof vi.fn>,
  liveFindings = signal(findings),
  autosave = { state: signal<AnalysisAutosaveState>('saved'), flush: vi.fn(async () => true) }
): FacilityAnalysisWorkbenchNavigationService {
  TestBed.configureTestingModule({
    providers: [
      FacilityAnalysisWorkbenchNavigationService,
      { provide: Router, useValue: { url, events: new Subject<NavigationEnd>(), navigate } },
      {
        provide: FacilityAnalysisWorkbenchContext,
        useValue: {
          stages: signal(stages),
          analysisGuid: signal('analysis-a'),
          findings: liveFindings,
          facility: signal({ guid: 'facility-a' }),
          analysis: signal(analysis),
          analyses: signal([analysis]),
          status: { state: signal('ready'), items: signal([]) }
        }
      },
      {
        provide: FacilityAnalysisPeriodService,
        useValue: { bankingLatestCompleteYears: () => ({ consumer: 2025, source: 2025 }) }
      },
      {
        provide: FacilityAnalysisAutosaveService,
        useValue: { ...autosave, draft: signal(analysis), isBlocked: signal(false) }
      },
      { provide: WorkspaceNavigationService, useValue: { openFacilityInventory: vi.fn(async () => true) } }
    ]
  });
  return TestBed.inject(FacilityAnalysisWorkbenchNavigationService);
}

function finding(kind: 'facility-analysis' | 'analysis-group', guid: string): StatusItem {
  return {
    id: `${kind}:${guid}`,
    code: kind === 'facility-analysis' ? 'analysis.configuration.invalid' : 'analysis-group.setup.invalid',
    severity: 'error',
    category: 'configuration',
    entity: { kind, guid, name: 'Analysis', accountGuid: 'account-a', facilityGuid: 'facility-a' },
    evidence: {},
    title: 'Complete setup',
    description: 'Complete setup.',
    todo: true,
    destination: { kind: 'unavailable' }
  };
}
