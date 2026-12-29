import { mergeAccountSavingsSettings } from '@data/account-workspace/merge-account-savings-settings';
import { BetterPlantsEditor } from '../better-plants/editing/better-plants-editor.service';
import { TestBed } from '@angular/core/testing';
import { computed, inject, signal, Provider } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { filter, map } from 'rxjs';
import { vi } from 'vitest';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { AccountReportSetupChanges, accountReportAnalysisSetupKey } from '@data/account-workspace/account-report-setup.models';
import { mergeEmissionsReportSettings } from '@data/account-workspace/merge-emissions-report-settings';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { StatusItem } from '@app/v1/status/status.models';
import { AccountReportsModule } from '../account-reports.module';
import { ACCOUNT_REPORT_ROUTES } from '../account-reports.routes';
import { AccountReportActionsService } from '../account-report-actions.service';
import { FacilityReportActionsService } from '@app/v1/reports/facility/facility-report-actions.service';
import { AccountReportWorkbenchComponent } from '../workbench/account-report-workbench.component';
import { accountReportSnapshot } from './account-report-test-fixtures';

export async function setupAccountReportWorkbench(snapshot: AccountWorkspaceSnapshot = accountReportSnapshot(), providers: Provider[] = []) {
  const store = new AccountWorkspaceStore(); store.publish(snapshot);
  const status = { state: signal<'ready' | 'evaluating' | 'error'>('ready'), items: signal<StatusItem[]>([]) };
  const updateSetup = vi.fn(async (guid: string, changes: AccountReportSetupChanges) => {
    const report = store.accountReports().find(item => item.guid === guid)!;
    const key = accountReportAnalysisSetupKey(report.reportType);
    const updated = { ...report,
      ...(changes.endMonth !== undefined ? { endMonth: changes.endMonth ?? undefined } : {}),
      ...(changes.savings ? { accountSavingsReportSetup: mergeAccountSavingsSettings(report.accountSavingsReportSetup, changes.savings) } : {}),
      ...(changes.performance ? { performanceReportSetup: { ...report.performanceReportSetup, ...changes.performance } } : {}),
      ...(changes.modeling ? { analysisReportSetup: { ...report.analysisReportSetup, ...changes.modeling } } : {}), ...(changes.name !== undefined ? { name: changes.name } : {}),
      ...(changes.startYear !== undefined ? { startYear: changes.startYear ?? undefined } : {}),
      ...(changes.endYear !== undefined ? { endYear: changes.endYear ?? undefined } : {}),
      ...(changes.baselineYear !== undefined ? { baselineYear: changes.baselineYear ?? undefined } : {}),
      ...(changes.reportYear !== undefined ? { reportYear: changes.reportYear ?? undefined } : {}),
      ...(changes.betterClimate ? { betterClimateReportSetup: mergeEmissionsReportSettings(report.betterClimateReportSetup,
        changes.betterClimate, store.facilities(), store.meterGroups()) } : {}),
      ...(key && changes.analysis !== undefined ? { [key]: { ...report[key], ...(key === 'performanceReportSetup' ? changes.performance : {}), ...(key === 'analysisReportSetup' ? changes.modeling : {}), analysisItemId: changes.analysis?.analysisGuid } } : {}) };
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', upsert: [updated] }] }); return updated;
  });
  const deleteReport = vi.fn(async (guid: string) => {
    const report = store.accountReports().find(item => item.guid === guid)!;
    store.publishCommittedPatch({ collections: [{ collection: 'accountReports', deleteIds: [report.id!] }] });
  });
  await TestBed.configureTestingModule({ imports: [AccountReportsModule], providers: [provideLocationMocks(),
    provideRouter([{ path: 'v1/workspace/account/:accountGuid/reports', children: ACCOUNT_REPORT_ROUTES }, { path: 'elsewhere', component: AccountReportWorkbenchComponent }]),
    { provide: AccountWorkspaceStore, useValue: store }, { provide: WorkspaceStatusService, useValue: status },
    { provide: AccountReportActionsService, useValue: { updateSetup, delete: deleteReport } }, { provide: FacilityReportActionsService, useValue: {} },
    { provide: WorkbenchLayoutService, useFactory: () => { const factsExpanded = signal(true); return { factsExpanded, toggleFacts: () => factsExpanded.update(value => !value) }; } },
    { provide: WorkspaceNavigationService, useFactory: () => {
      const router = inject(Router);
      const url = toSignal(router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd), map(event => event.urlAfterRedirects)), { initialValue: router.url });
      const routeState = computed(() => parseWorkspaceRoute(url()));
      return { isSingleSiteWorkspace: computed(() => store.account()?.isSingleFacilityCompany === true && store.facilities().length === 1), inventoryFacilityGuid: () => undefined, routeState, activeReportGuid: computed(() => routeState().reportGuid),
        accountAnalysisWorkbenchRoute: (account: string, analysis: string) => ['/v1', 'workspace', 'account', account, 'analysis', 'workbench', analysis, 'setup'],
        facilityAnalysisWorkbenchRoute: (facility: string, analysis: string) => ['/v1', 'workspace', 'facility', facility, 'analysis', 'workbench', analysis, 'setup'],
        accountReportsRoute: (account: string) => ['/v1', 'workspace', 'account', account, 'reports', 'dashboard'],
        accountReportWorkbenchRoute: (account: string, report: string, stage = 'setup') => ['/v1', 'workspace', 'account', account, 'reports', 'workbench', report, stage] };
    } }, ...providers
  ] }).compileComponents();
  const harness = await RouterTestingHarness.create(); const router = TestBed.inject(Router); router.setUpLocationChangeListener();
  const open = async (report = 'account-report', stage = 'setup') => await harness.navigateByUrl(`/v1/workspace/account/${snapshot.account.guid}/reports/workbench/${report}/${stage}`, AccountReportWorkbenchComponent) as AccountReportWorkbenchComponent & { readonly editor: BetterPlantsEditor };
  return { store, status, updateSetup, deleteReport, harness, router, open };
}
