import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { emissionsCalendarization, emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { EmissionsReportEditor } from './editing/emissions-report-editor.service';
import { EmissionsReportService } from './emissions-report.service';
import { getEmissionsReportSetup, IdbAccountReport } from '@data/models/idbModels/accountReport';

describe('Emissions report result lifetime', () => {
  afterEach(() => TestBed.resetTestingModule());
  function setup() {
    const snapshot = signal(emissionsReportFixture()), stage = signal('setup'), pending = signal(false), valid = signal(true);
    const base = emissionsCalendarization(snapshot());
    const editor = { state: () => 'idle', setupValid: valid, context: {
      key: computed(() => `${snapshot().account.guid}:account-report`), report: computed(() => snapshot().accountReports[0]), stage,
      workspace: { snapshot, account: computed(() => snapshot().account), isReady: () => true, status: () => 'ready', hasPending: pending }
    } };
    const calendarization = { calendarizeBase: () => of(base), currentInputFingerprint: () => base.inputFingerprint,
      project: vi.fn((value, request) => projectWorkspaceCalendarization(value, snapshot(), request)), retry: vi.fn() };
    TestBed.configureTestingModule({ providers: [EmissionsReportService,
      { provide: EmissionsReportEditor, useValue: editor }, { provide: WorkspaceCalendarizationService, useValue: calendarization },
      { provide: EGridService, useValue: { builtinEmissions: () => emissionFactorsRates() } } ] });
    return { service: TestBed.inject(EmissionsReportService), snapshot, stage, pending, valid, calendarization };
  }
  it.each(['market', 'location'] as const)('keeps %s report and export CO2e unchanged when only the account display unit changes', basis => {
    const { service, stage, snapshot } = setup();
    snapshot.update(value => ({ ...value, accountReports: [{ ...value.accountReports[0],
      betterClimateReportSetup: { ...value.accountReports[0].betterClimateReportSetup, emissionsDisplay: basis } }] }));
    stage.set('report'); TestBed.tick();
    const expected = service.exportSnapshot()!.summary;
    for (const unit of ['MMBtu', 'GJ', 'kWh']) {
      snapshot.update(value => ({ ...value, account: { ...value.account, energyUnit: unit } }));
      TestBed.tick();
      expect(service.state().value!.portfolioYearDetails).toEqual(expected.portfolioYearDetails);
      expect(service.state().value!.annualFacilitiesSummaries).toEqual(expected.annualFacilitiesSummaries);
      expect(service.exportSnapshot()!.summary).toEqual(expected);
    }
  });

  it('generates a report and complete detached export defaults when saved setup is omitted', () => {
    const { service, stage, snapshot } = setup();
    snapshot.update(value => {
      const report = { ...value.accountReports[0] };
      delete (report as Partial<IdbAccountReport>).betterClimateReportSetup;
      return { ...value, accountReports: [report] };
    });
    const saved = structuredClone(snapshot());
    stage.set('report'); TestBed.tick();
    expect(service.state().state).toBe('ready');
    expect(service.state().value!.portfolioYearDetails).toHaveLength(3);
    expect(service.exportSnapshot()!.report.betterClimateReportSetup).toEqual(getEmissionsReportSetup());
    expect(snapshot()).toEqual(saved);
  });
  it('aggregates only on Report, reuses numerical results for content/name edits, and hides pending results immediately', () => {
    const { service, stage, snapshot, pending } = setup(); TestBed.tick();
    expect(service.state().state).toBe('idle');
    stage.set('report'); TestBed.tick(); const original = service.state().value;
    expect(original?.portfolioYearDetails).toHaveLength(3);
    snapshot.update(value => ({ ...value, accountReports: [{ ...value.accountReports[0], name: 'Renamed',
      betterClimateReportSetup: { ...value.accountReports[0].betterClimateReportSetup, skipIntermediateYears: true } }] }));
    TestBed.tick(); expect(service.state().value).toBe(original);
    pending.set(true); expect(service.state().value).toBeUndefined(); TestBed.tick(); expect(service.state().state).toBe('waiting');
    pending.set(false); TestBed.tick(); expect(service.state().value).toBe(original);
  });
  it('invalidates changed years/goals, refuses invalid setup, and retries current inputs', () => {
    const { service, stage, snapshot, valid, calendarization } = setup(); stage.set('report'); TestBed.tick();
    snapshot.update(value => ({ ...value, accountReports: [{ ...value.accountReports[0], reportYear: 2023 }] }));
    expect(service.state().value).toBeUndefined(); TestBed.tick(); expect(service.state().value?.portfolioYearDetails).toHaveLength(2);
    snapshot.update(value => ({ ...value, account: { ...value.account, sustainabilityQuestions: { ...value.account.sustainabilityQuestions, greenhouseReductionPercent: 55 } } }));
    expect(service.state().value).toBeUndefined(); TestBed.tick();
    const baseline = service.state().value!.portfolioYearDetails[0];
    expect(baseline.goalForEmissions).toBe(baseline.totalEmissions * (1 - 55));
    valid.set(false); expect(service.state().value).toBeUndefined(); TestBed.tick(); expect(service.state().state).toBe('error');
    valid.set(true); service.retry(); TestBed.tick(); expect(service.state().state).toBe('ready'); expect(calendarization.retry).toHaveBeenCalledOnce();
  });
  it('detaches ready saved export values without exposing calculations or stale inputs', () => {
    const { service, stage, pending } = setup();
    TestBed.tick(); expect(service.exportSnapshot()).toBeUndefined();
    stage.set('report'); TestBed.tick();
    const snapshot = service.exportSnapshot()!;
    expect(snapshot.report.name).toBe('Portfolio Emissions');
    expect(snapshot.summary.portfolioYearDetails).toEqual(service.state().value!.portfolioYearDetails);
    expect(() => structuredClone(snapshot)).not.toThrow();
    snapshot.summary.portfolioYearDetails[0].totalEmissions = -123;
    expect(service.state().value!.portfolioYearDetails[0].totalEmissions).not.toBe(-123);
    pending.set(true); expect(service.exportSnapshot()).toBeUndefined();
  });
});
