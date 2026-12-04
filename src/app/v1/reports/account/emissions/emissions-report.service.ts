import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { defer, of } from 'rxjs';
import { EGridService } from '@shared/helper-services/e-grid.service';
import { getYearsWithFullDataAccount } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { EmissionsReportSummary } from '@domain/reports/emissions/emissions-report-summary';
import { resolveEmissionsSelection, validEmissionsPeriod } from '@domain/reports/emissions/emissions-report-selection';
import { projectEmissionsReportMeters } from '@domain/reports/emissions/emissions-report-projection';
import { CalanderizedMeter } from '@data/models/calanderization';
import { IdbFacility } from '@data/models/idbModels/facility';
import { resolveEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { IDLE_WORKSPACE_CALENDARIZATION } from '@app/v1/shared/calendarization/workspace-calendarization.models';
import { ReportResultController, ReportResultRequest } from '@app/v1/reports/shared/calculation/report-result-controller';
import { EmissionsReportEditor } from './editing/emissions-report-editor.service';
import { EmissionsReportSnapshot } from './emissions-report-snapshot';

interface EmissionsInput {
  meters: CalanderizedMeter[];
  facilities: IdbFacility[];
  baselineYear: number;
  reportYear: number;
  emissionsDisplay: 'market' | 'location';
  goal: number;
}

@Injectable()
export class EmissionsReportService {
  readonly editor = inject(EmissionsReportEditor);
  readonly context = this.editor.context;
  private readonly eGrid = inject(EGridService);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly base = toSignal(this.calendarization.calendarizeBase(), { initialValue: IDLE_WORKSPACE_CALENDARIZATION });
  readonly calendarizationState = computed(() => this.base().state);
  readonly years = computed(() => {
    const base = this.base(), account = this.context.workspace.account();
    if (!account || base.state !== 'ready' || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) return [];
    const projection = this.calendarization.project(base, { context: { kind: 'account', guid: account.guid }, includeEmissions: false });
    return projection.state === 'ready' ? getYearsWithFullDataAccount([...projection.meters], account) : [];
  });
  private readonly request = computed<ReportResultRequest<EmissionsReportSummary | null, EmissionsInput>>(() => {
    const workspace = this.context.workspace, report = this.context.report(), key = this.context.key();
    if (this.context.stage() !== 'report' || !report) return { state: { key, state: 'idle' } };
    if (workspace.status() === 'error') return { state: { key, state: 'error', message: 'The workspace could not be loaded. Reload the workspace.' } };
    if (!workspace.isReady() || workspace.hasPending() || !['idle', 'saved'].includes(this.editor.state())) {
      return { state: { key, state: 'waiting', message: 'Waiting for saved report settings and current workspace data…' } };
    }
    if (!workspace.account()?.displayEmissions) return { state: { key, state: 'error', message: 'Enable Other Impacts in Account Goals to use this report.' } };
    if (!this.editor.setupValid() || !validEmissionsPeriod(report.baselineYear, report.reportYear)) {
      return { state: { key, state: 'error', message: 'Choose a name, a valid baseline/report period, and available meter data in Setup.' } };
    }
    const base = this.base();
    if (base.state === 'error') return { state: { key, state: 'error', message: base.error?.message } };
    if (this.eGrid.builtinEmissions() === undefined || base.state !== 'ready'
      || base.inputFingerprint !== this.calendarization.currentInputFingerprint()) {
      return { state: { key, state: 'waiting', message: 'Preparing current emissions data…' } };
    }
    try {
      const snapshot = workspace.snapshot()!, settings = resolveEmissionsReportSetup(report.betterClimateReportSetup);
      const selection = resolveEmissionsSelection(report.accountId, settings, snapshot.facilities, snapshot.meterGroups, snapshot.meters);
      const projection = this.calendarization.project(base, { context: { kind: 'account', guid: report.accountId },
        meterGuids: selection.meters.map(meter => meter.guid), energyUnit: 'MMBtu', energyIsSource: false, includeEmissions: true });
      if (projection.state !== 'ready') throw new Error(projection.error?.message ?? 'Emissions could not be prepared.');
      if (!projection.meters.some(meter => meter.monthlyData.length)) {
        return { state: { key, state: 'ready', value: null, message: 'The selected meters have no readings. Add meter data to generate this report.' } };
      }
      const meters = projectEmissionsReportMeters(base.meters, projection.meters);
      const input: EmissionsInput = structuredClone({ meters, facilities: selection.facilities,
        baselineYear: report.baselineYear, reportYear: report.reportYear, emissionsDisplay: settings.emissionsDisplay,
        goal: snapshot.account.sustainabilityQuestions.greenhouseReductionPercent });
      // Presentation flags and report names do not invalidate numerical aggregation.
      return { state: { key, state: 'ready', value: null }, calculation: { content: JSON.stringify([key, input]), request: input } };
    } catch (error) {
      return { state: { key, state: 'error', message: error instanceof Error ? error.message : 'Return to Setup to review report inputs.' } };
    }
  });
  private readonly results = new ReportResultController({ request: this.request,
    loadingMessage: 'Preparing Emissions report…', waitingMessage: 'Checking current report inputs…',
    execute: (input: EmissionsInput) => defer(() => of(new EmissionsReportSummary(input.meters, input.facilities,
      input.baselineYear, input.reportYear, input.emissionsDisplay, input.goal))),
    project: (_value: EmissionsReportSummary | null, result: EmissionsReportSummary) => result });
  readonly state = this.results.state;
  readonly exportSnapshot = computed<EmissionsReportSnapshot | undefined>(() => {
    const state = this.state(), report = this.context.report(), account = this.context.workspace.account();
    if (state.state !== 'ready' || !state.value || !report || !account || !this.editor.setupValid()) return undefined;
    return structuredClone({
      identity: { accountGuid: report.accountId, reportGuid: report.guid },
      account: { name: account.name, fiscalYear: account.fiscalYear, fiscalYearMonth: account.fiscalYearMonth,
        sustainabilityQuestions: account.sustainabilityQuestions },
      report: { name: report.name, baselineYear: report.baselineYear, reportYear: report.reportYear,
        betterClimateReportSetup: resolveEmissionsReportSetup(report.betterClimateReportSetup) },
      summary: { baselineYear: state.value.baselineYear, reportYear: state.value.reportYear,
        portfolioYearDetails: state.value.portfolioYearDetails, annualFacilitiesSummaries: state.value.annualFacilitiesSummaries }
    });
  });
  retry(): void { this.calendarization.retry(); this.results.retry(); }
}
