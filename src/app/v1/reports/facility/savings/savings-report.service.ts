import { Injectable, Injector, computed, inject } from '@angular/core';
import { AnalysisReviewCommandHandler } from '@data/account-workspace/handlers/analysis-review-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { FacilitySavingsResult, FacilitySavingsRequest } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { savingsPeriodEndsBeforeBaseline, validSavingsEndMonth, validSavingsEndYear } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { assertAnalysisReportYears, buildFacilityAnalysisReportInputs, FacilityAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { analysisCalculationContent } from '@domain/reports/analysis-review-inputs';
import { AnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { AnalysisChecksController, AnalysisChecksRequest, AnalysisChecksResult } from '@app/v1/reports/shared/analysis-checks/analysis-checks-controller';
import { ReportResultController, ReportResultRequest } from '@app/v1/reports/shared/calculation/report-result-controller';
import { SavingsReportCalculationService } from '@app/v1/reports/shared/savings/savings-report-calculation.service';
import { SavingsReportWorkerRequest } from '@platform/web-workers/savings-report-worker.contract';
import { FacilityReportWorkbenchContext } from '../workbench/facility-report-workbench-context.service';
import { SavingsReportEditor } from './savings-report-editor.service';

interface SavingsReportValue {
  readonly checks?: readonly AnalysisDataChecks[];
  readonly results?: FacilitySavingsResult;
}

@Injectable()
export class FacilitySavingsReportService {
  readonly context = inject(FacilityReportWorkbenchContext);
  readonly editor = inject(SavingsReportEditor);
  private readonly injector = inject(Injector);
  private readonly calculations = inject(SavingsReportCalculationService);
  private readonly checksInput = computed(() => this.buildChecksInput());
  readonly checks = new AnalysisChecksController(this.checksInput, value => this.persistReview(value));
  readonly workflow = this.checks.workflow;
  readonly setupRoute = computed(() => this.context.navigation.facilityReportWorkbenchRoute(this.context.facility()?.guid ?? '', this.context.guid()));
  readonly checksRoute = computed(() => this.context.navigation.facilityReportWorkbenchRoute(this.context.facility()?.guid ?? '', this.context.guid(), 'data-checks'));
  readonly groupNames = computed(() => Object.fromEntries(this.context.workspace.meterGroups().map(group => [group.guid, group.name])));
  readonly facilityNames = computed(() => Object.fromEntries(this.context.workspace.facilities().map(facility => [facility.guid, facility.name])));

  private readonly resultRequest = computed<ReportResultRequest<SavingsReportValue, Extract<SavingsReportWorkerRequest, { operation: 'facility' }>>>(() => {
    const key = this.context.key();
    if (this.context.stage() !== 'report') return { state: { key, state: 'idle' } };
    const checks = this.checks.state();
    if (checks.state !== 'ready' || !checks.value) return { state: { key, state: checks.state, message: checks.message } };
    if (!this.workflow().completed) {
      return { state: { key, state: 'review-required', message: checks.value.blocked
        ? 'Resolve blocking analysis issues before displaying this report.'
        : 'Complete Data Checks before displaying this report.' } };
    }
    const input = this.buildResultInput(checks.value.inputs);
    if (!input) return { state: { key, state: 'waiting', message: 'Waiting for a saved reporting period.' } };
    return { state: { key, state: 'ready', value: { checks: checks.value.checks } },
      calculation: { content: analysisCalculationContent([key, input]), request: { operation: 'facility', input } } };
  });
  private readonly results = new ReportResultController({
    request: this.resultRequest,
    loadingMessage: 'Preparing the savings report…',
    waitingMessage: 'Checking the current report inputs…',
    execute: request => this.calculations.execute(request),
    project: (value, results) => ({ ...value, results })
  });
  readonly state = this.results.state;

  retry(): void {
    if (this.editor.calendarizationState() === 'error' || this.context.status.state() === 'error') this.editor.retryCalendarization();
    this.checks.retry();
    this.results.retry();
  }
  confirmReview(): Promise<void> { return this.checks.confirmReview(); }

  private buildChecksInput(): AnalysisChecksRequest<FacilityAnalysisReportInputs> {
    const key = this.context.key(), report = this.context.report(), workspace = this.context.workspace, stage = this.context.stage();
    const snapshot = workspace.snapshot();
    if (!report || report.facilityReportType !== 'savings') return { key, state: 'idle' };
    if (!snapshot || !workspace.isReady() || !workspace.canWrite() || workspace.hasPending()) {
      return { key, state: 'waiting', message: 'Waiting for the account workspace…' };
    }
    if (!['idle', 'saved'].includes(this.editor.state()) || this.editor.saving()) {
      return { key, state: 'waiting', message: 'Save or discard report changes before continuing.' };
    }
    const status = this.context.status.state(), calendar = this.editor.calendarizationState();
    if (status === 'error' || calendar === 'error') return { key, state: 'error', message: 'Workspace validation or calendarization failed. Try again.' };
    if (status !== 'ready' || calendar !== 'ready') return { key, state: 'waiting', message: 'Waiting for workspace validation and reporting years…' };
    try {
      const inputs = buildFacilityAnalysisReportInputs(snapshot, report.facilityId, report.analysisItemId);
      const { endMonth, endYear } = report.savingsReportSettings ?? {};
      if (!report.name?.trim() || !validSavingsEndMonth(endMonth) || !validSavingsEndYear(endYear) || !this.editor.years().includes(endYear)) {
        throw new Error('Choose an available end month and year and enter a name in Setup.');
      }
      if (savingsPeriodEndsBeforeBaseline(inputs.facilities[0], inputs.analysis, { endMonth, endYear })) {
        throw new Error('Choose a reporting period that ends on or after the analysis baseline starts.');
      }
      const years = [endYear];
      assertAnalysisReportYears(inputs, years);
      const findings = this.context.findings();
      return { key, state: 'calculate', demand: stage === 'setup' ? 'freshness' : 'checks',
        inputs, years, reviews: inputs.analysis.dataCheckReviews ?? [], blocking: findings.some(item => item.severity === 'error'),
        warnings: findings.some(item => item.severity === 'warning') };
    } catch (error) {
      return { key, state: 'error', message: error instanceof Error ? error.message : 'Complete report setup before continuing.' };
    }
  }

  private buildResultInput(inputs: FacilityAnalysisReportInputs): FacilitySavingsRequest | undefined {
    const snapshot = this.context.workspace.snapshot(), period = this.context.report()?.savingsReportSettings;
    const facility = inputs.facilities[0];
    if (!snapshot || !period) return undefined;
    // Savings tables can display facility-level predictors beyond those used to validate the selected model.
    const predictors = snapshot.predictors.filter(item => item.facilityId === facility.guid && item.accountId === inputs.account.guid);
    const predictorIds = new Set(predictors.map(item => item.guid));
    return { analysis: inputs.analysis, dependencies: [...inputs.facilityAnalyses], facility, assessmentVersion: inputs.account.assessmentReportVersion,
      meters: [...inputs.meters], readings: [...inputs.meterData], predictors,
      predictorData: snapshot.predictorData.filter(item => item.facilityId === facility.guid && item.accountId === inputs.account.guid && predictorIds.has(item.predictorId)),
      period: { endMonth: period.endMonth, endYear: period.endYear } };
  }

  private async persistReview(value: AnalysisChecksResult<FacilityAnalysisReportInputs>): Promise<void> {
    const { inputs, years } = value, analysis = inputs.analysis;
    await this.injector.get(WorkspaceCommandBoundary).execute({ entityKind: 'facilityAnalysis', changeKind: 'update',
      entityGuid: analysis.guid, label: 'Confirming analysis review', notification: { suppressSuccessToast: true },
      publication: { mode: 'patch', buildPatch: saved => ({ collections: [{ collection: 'facilityAnalyses', upsert: [saved.analysis] }] }) }
    }, () => this.injector.get(AnalysisReviewCommandHandler).confirmFacility(inputs.account.guid, analysis.facilityId, analysis.guid, inputs, years));
  }
}
