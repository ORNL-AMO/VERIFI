import { computed, Directive, EventEmitter, Input, Output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculateAnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { EChartsChartDirective, V1EChartsOption, V1EChartsPointClickEvent } from '@app/v1/shared/charts/echarts-chart.directive';
import { ReportResultState } from '@app/v1/reports/shared/calculation/report-result-state';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportModule } from '../performance-report.module';
import { AccountReportsModule } from '../../account-reports.module';
import { PerformanceReportService, PerformanceResult } from '../performance-report.service';
import { ReportPresentationController } from '@app/v1/reports/shared/presentation/report-presentation-controller';
import { ReportsSharedModule } from '@app/v1/reports/shared/reports-shared.module';
import { ReportPresentationComponent } from '@app/v1/reports/shared/presentation/report-presentation/report-presentation.component';

@Directive({ selector: '[appV1ECharts]', standalone: true })
export class PerformanceChartStub {
  @Input('appV1ECharts') option?: V1EChartsOption;
  @Input() deferUntilVisible = false;
  @Output() legendSelectionChanged = new EventEmitter<Readonly<Record<string, boolean>>>();
  @Output() chartPointClicked = new EventEmitter<V1EChartsPointClickEvent>();
}
export async function setupPerformancePresentation(category: 'energy' | 'water' = 'energy') {
  const original = analysisReportFixture(category);
  const snapshot = { ...original, accountReports: [{ ...original.accountReports[0], reportType: 'performance' as const,
    performanceReportSetup: { ...original.accountReports[0].performanceReportSetup, analysisItemId: 'account-analysis' } }] };
  const workspace = new AccountWorkspaceStore(); workspace.publish(snapshot);
  const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis');
  const state = signal<ReportResultState<PerformanceResult>>({ key: 'view', state: 'ready', value: {
    inputs, performance: calculatePerformanceReport(inputs, 2023), checks: [calculateAnalysisDataChecks(inputs, 2023, 'performance')],
    reviewed: false, completed: true, blocked: false, years: [2023], fingerprints: ['current'] } });
  const retry = vi.fn();
  // Keep Present in the shared module's test scope when chart stubbing rebuilds module metadata.
  TestBed.overrideModule(ReportsSharedModule, { add: { exports: [ReportPresentationComponent] } });
  TestBed.overrideModule(PerformanceReportModule, { remove: { imports: [EChartsChartDirective] }, add: { imports: [PerformanceChartStub] } });
  await TestBed.configureTestingModule({ imports: [AccountReportsModule], providers: [provideRouter([]), ReportPresentationController,
    { provide: AccountReportWorkbenchContext, useValue: { workspace, report: computed(() => workspace.accountReports()[0]), findings: () => [],
      accountGuid: () => 'account', guid: () => 'report', navigation: { accountReportWorkbenchRoute: () => ['/setup'] } } },
    { provide: PerformanceReportService, useValue: { state, checksRoute: () => ['/checks'], retry } }
  ] }).compileComponents();
  return { workspace, state, retry };
}
