import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { GoalChoiceCommandHandler } from '@data/account-workspace/handlers/goal-choice-command-handler.service';
import { SingleFacilitySettingsCommandHandler } from '@data/account-workspace/handlers/single-facility-settings-command-handler.service';
import { applyAccountSettingsChange, applyFacilitySettingsChange, confirmGoalOff } from '@data/account-workspace/facility-settings.models';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { account, facility } from '@app/v1/data/meters/facility-meters.testing';
import { WorkspaceCalendarizationBaseResult } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { BehaviorSubject } from 'rxjs';
import { WorkspaceStatusService } from './workspace-status.service';
import { presentFinding } from './status.catalog';
import { makeFinding } from './status.models';
import { accountReportSnapshot } from '@app/v1/reports/account/testing/account-report-test-fixtures';
import { reportFixture } from '@app/v1/reports/facility/testing/report-test-fixtures';

describe('WorkspaceStatusService', () => {
  it.each(['account', 'facility', 'single facility'] as const)('saves a skipped goal in the %s settings', async scope => {
    const questions = getNewIdbAccount().sustainabilityQuestions;
    const snapshot = signal(workspaceSnapshot({
      account: account({ isSingleFacilityCompany: scope === 'single facility', sustainabilityQuestions: questions }),
      facilities: [facility({ sustainabilityQuestions: { ...questions, energyReductionPercent: 43 } })]
    }));
    const execute = vi.fn(async (_request, persist) => ({ value: await persist() }));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')), undefined, execute);
    const kind = scope === 'account' ? 'account' : 'facility';
    const guid = kind === 'account' ? 'account-a' : 'facility-a';
    const finding = makeFinding('goal.water.setup', 'warning', 'readiness', {
      kind, guid, name: 'Owner', accountGuid: 'account-a', facilityGuid: kind === 'facility' ? guid : undefined
    });
    vi.spyOn(service, 'evaluation').mockReturnValue({ accountGuid: 'account-a', revision: 1, evaluatedAt: '', findings: [finding] });
    const item = service.accountTodos()[0];

    const initial = snapshot();
    if (scope === 'single facility') {
      snapshot.set({ ...initial, account: { ...initial.account,
        sustainabilityQuestions: { ...questions, waterReductionGoal: true } } });
      expect(service.goalSetupToSkip(item)).toBeUndefined();
      await expect(service.skipGoalSetup(item)).resolves.toBe(false);
      snapshot.set(initial);
    }
    await expect(service.discardWarning(item)).resolves.toBe(false);
    expect(execute).not.toHaveBeenCalled();
    expect(service.goalSetupToSkip(item)).toBe('water');
    await expect(service.skipGoalSetup(item)).resolves.toBe(true);
    const patch = (await execute.mock.results[0].value).value;
    if (scope !== 'facility') {
      expect(patch.account.sustainabilityQuestions).toEqual({ ...questions, waterGoalOffConfirmed: true });
    }
    if (scope !== 'account') {
      expect(patch.collections[0].upsert[0].sustainabilityQuestions)
        .toEqual({ ...questions, energyReductionPercent: 43, waterGoalOffConfirmed: true });
    }
    snapshot.update(value => ({
      ...value,
      account: { ...value.account, sustainabilityQuestions: { ...questions, waterReductionGoal: true } },
      facilities: value.facilities.map(record => ({ ...record, sustainabilityQuestions: { ...questions, waterReductionGoal: true } }))
    }));
    await expect(service.skipGoalSetup(item)).resolves.toBe(false);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('keeps report-to-analysis navigation in the router so the guard receives the report origin', async () => {
    const snapshot = signal<AccountWorkspaceSnapshot>(accountReportSnapshot(true));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router);
    const finding = makeFinding('report.analysis.warning', 'warning', 'quality', {
      kind: 'account-report', guid: 'account-report', name: 'Annual report', accountGuid: 'account-a'
    });
    vi.spyOn(service, 'evaluation').mockReturnValue({ accountGuid: 'account-a', revision: 1, evaluatedAt: '', findings: [finding] });
    const item = service.accountTodos()[0];

    expect(item.destination.kind).toBe('facility-analysis');
    expect(service.destinationHref(item)).toBeUndefined();
    await expect(service.navigateTo(item)).resolves.toBe(true);
    expect(router.navigate).toHaveBeenCalledWith(
      ['/v1', 'workspace', 'facility', 'facility-a', 'analysis', 'workbench', snapshot().facilityAnalyses[0].guid, 'setup'],
      { state: { reportStatusSource: finding.entity } }
    );
  });

  it('treats an ignored same-URL To-do as opened and leaves a cancelled destination unopened', async () => {
    const service = setup(signal(workspaceSnapshot()), signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router);
    const item = presentFinding(makeFinding('meter.data.missing', 'error', 'completeness', {
      kind: 'meter', guid: 'meter-a', name: 'Steam', accountGuid: 'account-a', facilityGuid: 'facility-a'
    }));
    const destination = '/v1/workspace/facility/facility-a/data/meters/meter-a/readings';
    vi.mocked(router.navigate).mockResolvedValue(false);
    Object.assign(router, { url: destination, createUrlTree: vi.fn(), serializeUrl: vi.fn(() => destination) });
    await expect(service.navigateTo(item)).resolves.toBe(true);
    Object.assign(router, { url: '/v1/workspace/facility/facility-a/data/meters/meter-a/settings' });
    await expect(service.navigateTo(item)).resolves.toBe(false);
  });

  it('shares report actions between items, Todos and entity findings, and rechecks stale actions before navigation', () => {
    const data = accountReportSnapshot(); data.accountReports[0].name = '';
    data.facilityReports = [reportFixture({ name: '' })];
    const snapshot = signal<AccountWorkspaceSnapshot>(data);
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };
    const item = service.items().find(item => item.code === 'report.configuration.invalid' && item.entity.kind === 'account-report')!;
    expect(item.destination.kind).toBe('account-report-setup');
    expect(service.accountTodos().find(todo => todo.id === item.id)).toEqual(item);
    expect(service.findingsForEntity(item.entity.guid).find(finding => finding.id === item.id)).toEqual(item);
    const facilityItem = service.items().find(item => item.code === 'report.configuration.invalid' && item.entity.kind === 'facility-report')!;
    expect(service.selectedFacilityTodos().find(todo => todo.id === facilityItem.id)).toEqual(facilityItem);
    service.navigateTo(item); service.navigateTo(facilityItem);
    expect(router.navigate).toHaveBeenNthCalledWith(1, ['/v1', 'workspace', 'account', 'account-a', 'reports', 'workbench', 'account-report', 'setup']);
    expect(router.navigate).toHaveBeenNthCalledWith(2, ['/v1', 'workspace', 'facility', 'facility-a', 'reports', 'workbench', 'report-a', 'setup']);
    snapshot.update(value => ({ ...value, accountReports: [], facilityReports: [] }));
    service.navigateTo(item); service.navigateTo(facilityItem); expect(router.navigate).toHaveBeenCalledTimes(2);
    snapshot.set({ ...data, account: { ...data.account, displayEmissions: false }, accountReports: [{ ...data.accountReports[0], reportType: 'betterClimate' }] });
    service.navigateTo(item); expect(router.navigate).toHaveBeenCalledTimes(2);
  });
  it('enriches discarded report warnings with the same destinations without changing dismissal behavior', async () => {
    const snapshot = signal<AccountWorkspaceSnapshot>(accountReportSnapshot());
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const warning = makeFinding('report.analysis.warning', 'warning', 'quality', {
      kind: 'account-report', guid: 'account-report', name: 'Annual report', accountGuid: 'account-a'
    });
    // Isolate presentation and dismissal from calculation-specific warning generation.
    vi.spyOn(service, 'evaluation').mockReturnValue({ accountGuid: 'account-a', revision: 1, evaluatedAt: new Date().toISOString(), findings: [warning] });
    const item = service.items()[0]; expect(item.destination.kind).toBe('account-analysis');
    expect(await service.discardWarning(item)).toBe(true);
    expect(service.items()).toEqual([]); expect(service.discardedItems()[0].destination).toEqual(item.destination);
    snapshot.update(value => ({ ...value, accountAnalyses: [] }));
    expect(service.discardedItems()[0].destination.kind).toBe('unavailable');
    expect(await service.restoreWarning(service.discardedItems()[0])).toBe(true);
    expect(service.items()[0].id).toBe(item.id); expect(service.discardedItems()).toEqual([]);
  });
  it('publishes ready only after the current revision evaluates successfully', () => {
    const snapshot = signal(workspaceSnapshot());
    const revision = signal(3);
    const calendarResult = new BehaviorSubject<WorkspaceCalendarizationBaseResult>(result('evaluating'));
    const service = setup(snapshot, revision, calendarResult);

    expect(service.state()).toBe('evaluating');
    calendarResult.next(result('ready'));
    expect(service.state()).toBe('ready');
    expect(service.evaluation()?.revision).toBe(3);
  });

  it('reuses unchanged facility findings but evaluates account edits and changed facility inputs on the current revision', () => {
    const data = accountReportSnapshot();
    const snapshot = signal<AccountWorkspaceSnapshot>({ ...data, predictors: [] });
    const revision = signal(1);
    const service = setup(snapshot, revision, new BehaviorSubject(result('ready')));
    const missingPredictors = () => service.rawFindings().find(item => item.code === 'facility.predictors.missing');
    const original = missingPredictors();
    expect(original).toBeDefined();

    snapshot.update(current => ({
      ...current, accountAnalyses: [{ ...current.accountAnalyses[0], name: '' }]
    }));
    revision.set(2);
    expect(missingPredictors()).toBe(original);
    expect(service.rawFindings()).toContainEqual(expect.objectContaining({
      code: 'account-analysis.configuration.invalid', evidence: expect.objectContaining({ reasons: expect.arrayContaining(['missingName']) })
    }));
    expect(service.evaluation()?.revision).toBe(2);

    snapshot.update(current => ({ ...current, facilities: [] }));
    revision.set(3);
    expect(missingPredictors()).toBeUndefined();
    expect(service.evaluation()?.revision).toBe(3);
  });

  it('hides closed facility setup only in Todos and keeps historical and account findings visible', () => {
    const snapshot = signal(workspaceSnapshot({ facilities: [facility(), facility({ guid: 'facility-b' })] }));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const owner = { kind: 'facility', guid: 'facility-a', facilityGuid: 'facility-a', name: 'Facility', accountGuid: 'account-a' } as const;
    const setupCodes = [
      'facility.meters.missing', 'facility.meter-groups.missing', 'facility.predictors.missing', 'goal.energy.setup',
      'goal.water.setup', 'facility.analysis.energy.create'
    ] as const;
    const setupFindings = setupCodes.map(code => makeFinding(code, 'warning', 'readiness', owner));
    const accountGoal = makeFinding('goal.energy.setup', 'warning', 'readiness', {
      kind: 'account', name: 'Account', guid: 'account-a', accountGuid: 'account-a'
    });
    const activeFacility = makeFinding('goal.energy.setup', 'warning', 'readiness', {
      ...owner, guid: 'facility-b', facilityGuid: 'facility-b'
    });
    const historicalGap = makeFinding('meter.data.gap', 'error', 'completeness', { ...owner, kind: 'meter', guid: 'meter-a' });
    vi.spyOn(service, 'evaluation').mockReturnValue({
      accountGuid: 'account-a', revision: 1, evaluatedAt: '', findings: [...setupFindings, accountGoal, activeFacility, historicalGap]
    });

    expect(service.accountTodos().map(item => item.id)).toEqual(expect.arrayContaining(setupFindings.map(item => item.id)));
    snapshot.update(value => ({ ...value, facilities: [{ ...value.facilities[0], closureMonth: '2020-06' }, value.facilities[1]] }));

    expect(service.accountTodos().map(item => item.id).sort()).toEqual([accountGoal.id, activeFacility.id, historicalGap.id].sort());
    expect(service.selectedFacilityTodos().map(item => item.id)).toEqual([historicalGap.id]);
    expect(service.findingsForEntity('facility-a').map(item => item.id).sort()).toEqual(setupFindings.map(item => item.id).sort());

    snapshot.update(value => ({ ...value, facilities: [{ ...value.facilities[0], closureMonth: undefined }, value.facilities[1]] }));
    expect(service.accountTodos().map(item => item.id)).toEqual(expect.arrayContaining(setupFindings.map(item => item.id)));
  });

  it('reports evaluator failures as errors instead of valid empty results', () => {
    const malformedReport = {
      guid: 'report-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Overview', facilityReportType: 'overview'
    } as any;
    const snapshot = signal(workspaceSnapshot({ facilityReports: [malformedReport] }));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));

    expect(service.state()).toBe('error');
    expect(service.evaluation()).toBeUndefined();
  });

  it('persists warning discard and restore while retaining raw findings', async () => {
    const snapshot = signal(workspaceSnapshot({ account: account({ name: 'New Account' }) }));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const warning = service.items().find(item => item.code === 'account.configuration.default-name');
    expect(warning).toBeDefined();

    await expect(service.discardWarning(warning!)).resolves.toBe(true);

    expect(service.rawFindings().some(item => item.id === warning!.id)).toBe(true);
    expect(service.items().some(item => item.id === warning!.id)).toBe(false);
    expect(service.discardedItems().map(item => item.id)).toContain(warning!.id);
    expect(snapshot().account.statusWarningDismissals).toHaveLength(1);

    await expect(service.restoreWarning(service.discardedItems()[0])).resolves.toBe(true);
    expect(service.items().map(item => item.id)).toContain(warning!.id);
    expect(snapshot().account.statusWarningDismissals).toEqual([]);
  });

  it('does not persist errors and leaves warnings visible when persistence fails', async () => {
    const snapshot = signal(workspaceSnapshot({ account: account({ name: 'New Account' }) }));
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')), new Error('save failed'));
    const warning = service.items().find(item => item.code === 'account.configuration.default-name');
    const error = service.items().find(item => item.severity === 'error');

    await expect(service.discardWarning(error!)).resolves.toBe(false);
    await expect(service.discardWarning(warning!)).resolves.toBe(false);

    expect(service.items().map(item => item.id)).toContain(warning!.id);
    expect(snapshot().account.statusWarningDismissals).toBeUndefined();
    expect(service.warningActionError()).toBe('Couldn’t discard the warning. Try again.');

    snapshot.update(current => ({
      ...current,
      account: account({ guid: 'account-b', name: 'Other Account' })
    }));
    expect(service.warningActionError()).toBeUndefined();

    snapshot.update(current => ({
      ...current,
      account: account({ guid: 'account-a', name: 'New Account' })
    }));
    expect(service.warningActionError()).toBe('Couldn’t discard the warning. Try again.');
  });

  it('rejects stale, duplicate and cross-account warning actions', async () => {
    const snapshot = signal(workspaceSnapshot());
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const original = makeFinding('meter.currency.stale', 'warning', 'currency', {
      kind: 'meter', guid: 'meter-a', name: 'Steam', accountGuid: 'account-a', facilityGuid: 'facility-a'
    }, { latestPeriod: '2026-01' });
    const evaluation = signal({ accountGuid: 'account-a', revision: 1, evaluatedAt: '', findings: [original] });
    vi.spyOn(service, 'evaluation').mockImplementation(evaluation);
    const warning = service.items()[0];
    const update = TestBed.inject(AccountCommandHandler).update;

    const pending = service.discardWarning(warning);
    await expect(service.discardWarning(warning)).resolves.toBe(false);
    await expect(pending).resolves.toBe(true);
    await expect(service.discardWarning(warning)).resolves.toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
    expect(service.accountTodos()).toHaveLength(0);

    evaluation.set({ ...evaluation(), findings: [{ ...original, evidence: { latestPeriod: '2026-02' } }] });
    expect(service.accountTodos()).toHaveLength(1);
    await expect(service.restoreWarning(warning)).resolves.toBe(false);
    await expect(service.discardWarning(warning)).resolves.toBe(false);
    const wrongAccount = { ...service.items()[0], entity: { ...warning.entity, accountGuid: 'another-account' } };
    await expect(service.discardWarning(wrongAccount)).resolves.toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('merges the current account inside the command and rechecks the warning before saving', async () => {
    const snapshot = signal(workspaceSnapshot({ account: account({ name: 'New Account' }) }));
    const command = vi.fn(async (_request: unknown, persist: () => Promise<AccountWorkspaceSnapshot['account'] | undefined>) => {
      snapshot.update(value => ({ ...value, account: { ...value.account, displayEmissions: false } }));
      const value = await persist();
      if (value) snapshot.update(current => ({ ...current, account: value }));
      return { value, change: {} };
    });
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')), undefined, command);
    const warning = service.items().find(item => item.code === 'account.configuration.default-name')!;
    await expect(service.discardWarning(warning)).resolves.toBe(true);
    expect(snapshot().account.displayEmissions).toBe(false);

    command.mockImplementationOnce(async (_request, persist) => {
      snapshot.update(value => ({ ...value, account: { ...value.account, name: 'Renamed account' } }));
      return { value: await persist(), change: {} };
    });
    await expect(service.restoreWarning(service.discardedItems()[0])).resolves.toBe(false);
    expect(TestBed.inject(AccountCommandHandler).update).toHaveBeenCalledTimes(1);
  });

  it('recovers publication of a saved discard without writing it again', async () => {
    const snapshot = signal(workspaceSnapshot({ account: account({ name: 'New Account' }) }));
    let saved: AccountWorkspaceSnapshot['account'] | undefined;
    const command = vi.fn(async (_request: unknown, persist: () => Promise<AccountWorkspaceSnapshot['account']>) => {
      saved = await persist();
      throw new WorkspaceWriteError('persistence-failed', 'Publication failed', undefined, true);
    });
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')), undefined, command);
    const recover = vi.mocked(TestBed.inject(WorkspaceCommandBoundary).recoverCommittedPublication);
    recover.mockImplementation(async () => {
      snapshot.update(value => ({ ...value, account: saved! }));
    });
    const warning = service.items().find(item => item.code === 'account.configuration.default-name')!;

    await expect(service.discardWarning(warning)).resolves.toBe(true);
    expect(recover).toHaveBeenCalledExactlyOnceWith('account-a');
    expect(TestBed.inject(AccountCommandHandler).update).toHaveBeenCalledTimes(1);
    expect(service.discardedItems().map(item => item.id)).toContain(warning.id);
  });

  it('does not let a late account action clear a newer account action', async () => {
    const snapshot = signal(workspaceSnapshot({ account: account({ name: 'New Account' }) }));
    const calendarResult = new BehaviorSubject(result('ready'));
    const completions: Array<() => void> = [];
    const execute = vi.fn(() => new Promise(resolve => {
      completions.push(() => resolve({ value: undefined, change: {} }));
    }));
    const service = setup(snapshot, signal(1), calendarResult, undefined, execute);
    const firstWarning = service.items().find(item => item.code === 'account.configuration.default-name');

    const firstAction = service.discardWarning(firstWarning!);
    expect(service.warningActionId()).toBe(firstWarning!.id);

    snapshot.update(current => ({
      ...current,
      account: account({ guid: 'account-b', name: 'New Account' })
    }));
    calendarResult.next(result('ready', 'account-b'));
    expect(service.warningActionId()).toBeUndefined();
    expect(service.canManageWarnings()).toBe(true);
    const secondWarning = service.items().find(item => item.code === 'account.configuration.default-name');
    const secondAction = service.discardWarning(secondWarning!);
    expect(service.warningActionId()).toBe(secondWarning!.id);

    completions[0]();
    await firstAction;
    expect(service.warningActionId()).toBe(secondWarning!.id);

    completions[1]();
    await secondAction;
    expect(service.warningActionId()).toBeUndefined();
  });

  it('navigates facility and Predictor destinations to their v1 data workflows', () => {
    const snapshot = signal(workspaceSnapshot());
    const service = setup(snapshot, signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };
    const facilityEntity = { kind: 'facility' as const, guid: 'facility-a', name: 'Facility A', accountGuid: 'account-a', facilityGuid: 'facility-a' };
    const predictorEntity = { kind: 'predictor' as const, guid: 'predictor-a', name: 'Production', accountGuid: 'account-a', facilityGuid: 'facility-a' };

    service.navigateTo(presentFinding(makeFinding('facility.predictors.missing', 'error', 'readiness', facilityEntity)));
    service.navigateTo(presentFinding(makeFinding('predictor.quality.outlier', 'warning', 'quality', predictorEntity, { count: 1, periods: ['2026-01'] })));

    expect(router.navigate).toHaveBeenNthCalledWith(1, ['/v1', 'workspace', 'account', 'account-a', 'data', 'portfolio', 'predictors'], { queryParams: { facility: 'facility-a' } });
    expect(router.navigate).toHaveBeenNthCalledWith(2, ['/v1', 'workspace', 'facility', 'facility-a', 'data', 'predictors', 'predictor-a', 'quality']);
  });

  it('navigates analysis findings to the canonical facility workbench', () => {
    const service = setup(signal(workspaceSnapshot()), signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };
    const entity = {
      kind: 'facility-analysis' as const,
      guid: 'analysis-a',
      name: 'Energy analysis',
      accountGuid: 'account-a',
      facilityGuid: 'facility-a'
    };

    service.navigateTo(presentFinding(makeFinding(
      'analysis.configuration.invalid', 'error', 'configuration', entity, { reasons: ['missingName'] }
    )));

    expect(router.navigate).toHaveBeenCalledWith([
      '/v1', 'workspace', 'facility', 'facility-a', 'analysis', 'workbench', 'analysis-a', 'setup'
    ]);
  });

  it('navigates account-analysis findings to the workbench root', () => {
    const service = setup(signal(workspaceSnapshot()), signal(1), new BehaviorSubject(result('ready')));
    const router = TestBed.inject(Router) as unknown as { navigate: ReturnType<typeof vi.fn> };
    const entity = {
      kind: 'account-analysis' as const,
      guid: 'account-analysis-a',
      name: 'Portfolio energy',
      accountGuid: 'account-a'
    };
    service.navigateTo(presentFinding(makeFinding(
      'account-analysis.configuration.invalid', 'error', 'configuration', entity, { reasons: ['missingSelection'] }
    )));
    expect(router.navigate).toHaveBeenCalledWith([
      '/v1', 'workspace', 'account', 'account-a', 'analysis', 'workbench', 'account-analysis-a', 'setup'
    ]);
  });
});

function setup(
  snapshot: WritableSignal<AccountWorkspaceSnapshot>,
  revision: WritableSignal<number>,
  calendarResult: BehaviorSubject<WorkspaceCalendarizationBaseResult>,
  commandError?: Error,
  commandExecute?: (...args: any[]) => Promise<any>
): WorkspaceStatusService {
  const calendarizeBase = vi.fn(() => calendarResult.asObservable());
  const accountHandler = {
    update: vi.fn(async (updatedAccount: AccountWorkspaceSnapshot['account']) => updatedAccount)
  };
  const commandBoundary = {
    recoverCommittedPublication: vi.fn(),
    execute: commandExecute ?? vi.fn(async (_request: unknown, persist: () => Promise<AccountWorkspaceSnapshot['account']>) => {
      if (commandError) throw commandError;
      const value = await persist();
      snapshot.update(current => ({ ...current, account: value }));
      return { value, change: {} };
    })
  };
  TestBed.configureTestingModule({
    providers: [
      WorkspaceStatusService,
      {
        provide: AccountWorkspaceStore,
        useValue: {
          isReady: signal(true), snapshot, revision,
          selectedFacility: signal(facility()), account: () => snapshot().account,
          canWrite: signal(true), hasPending: signal(false)
        }
      },
      {
        provide: WorkspaceCalendarizationService,
        useValue: { calendarizeBase, currentInputFingerprint: signal('fingerprint-a') }
      },
      { provide: Router, useValue: { navigate: vi.fn().mockResolvedValue(true) } },
      { provide: AccountCommandHandler, useValue: accountHandler },
      { provide: GoalChoiceCommandHandler, useValue: {
        confirmOff: vi.fn(async (_accountGuid, category, facilityGuid) => facilityGuid
          ? { collections: [{ collection: 'facilities', upsert: [confirmGoalOff(snapshot().facilities.find(item => item.guid === facilityGuid)!, category)] }] }
          : { account: confirmGoalOff(snapshot().account, category) })
      } },
      { provide: SingleFacilitySettingsCommandHandler, useValue: {
        update: vi.fn(async (accountRecord, facilityRecord, change) => ({
          account: applyAccountSettingsChange(accountRecord, change),
          facility: applyFacilitySettingsChange(facilityRecord, change)
        }))
      } },
      { provide: WorkspaceCommandBoundary, useValue: commandBoundary }
    ]
  });
  const service = TestBed.inject(WorkspaceStatusService);
  expect(calendarizeBase).toHaveBeenCalledOnce();
  return service;
}

function result(
  state: WorkspaceCalendarizationBaseResult['state'],
  accountGuid = 'account-a'
): WorkspaceCalendarizationBaseResult {
  return {
    state,
    accountGuid: state === 'ready' ? accountGuid : undefined,
    inputFingerprint: state === 'ready' ? 'fingerprint-a' : undefined,
    meters: []
  };
}

function workspaceSnapshot(overrides: Partial<AccountWorkspaceSnapshot> = {}): AccountWorkspaceSnapshot {
  return { homeDashboards: [], homeOwners: [],
    account: account(), facilities: [facility()], meters: [], meterData: [], meterGroups: [], predictors: [], predictorData: [],
    facilityAnalyses: [], accountAnalyses: [], accountReports: [], facilityReports: [], customEmissions: [], customFuels: [],
    customGWPs: [], energyUseGroups: [], savedVisualizations: [], energyUseEquipment: [], ...overrides
  };
}
