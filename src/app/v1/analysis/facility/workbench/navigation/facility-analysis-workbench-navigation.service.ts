import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ReportAnalysisReturnService } from '@app/v1/reports/shared/analysis-inspection/report-analysis-return.service';
import { statusDestinationRoute } from '@app/v1/status/status-destination-route';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { AnalysisAutosaveState, FacilityAnalysisAutosaveService } from '../editing/facility-analysis-autosave.service';
import { FacilityAnalysisWorkbenchContext } from '../facility-analysis-workbench-context.service';
import {
  ANALYSIS_FACILITY_TABS,
  AnalysisWorkbenchStage,
  AnalysisWorkbenchTab,
  AnalysisWorkbenchTabId,
  activeAnalysisWorkbenchStageId,
  buildAnalysisWorkbenchStageAttention,
  buildAnalysisWorkbenchStageNavigation,
  buildAnalysisWorkbenchTabAttention,
  findingsForAnalysisStage,
  stageHasBlockingErrors,
  tabsForAnalysisGroup
} from '../facility-analysis-workbench.models';
import { bankingTabAvailable } from '../banking/facility-analysis-banking';
import { FacilityAnalysisPeriodService } from '../analysis-setup/facility-analysis-period.service';

@Injectable()
export class FacilityAnalysisWorkbenchNavigationService {
  private readonly router = inject(Router);
  private readonly reportReturn = inject(ReportAnalysisReturnService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly context = inject(FacilityAnalysisWorkbenchContext);
  private readonly autosave = inject(FacilityAnalysisAutosaveService);
  private readonly workspaceNavigation = inject(WorkspaceNavigationService);
  private readonly period = inject(FacilityAnalysisPeriodService);
  private readonly activeStageState = signal(activeAnalysisWorkbenchStageId(this.router.url));
  private readonly activeContextTabState = signal<AnalysisWorkbenchTabId>(activeAnalysisWorkbenchTabId(this.router.url));

  readonly activeStageId = this.activeStageState.asReadonly();
  readonly activeContextTabId = this.activeContextTabState.asReadonly();
  readonly stageIndex = computed(() => this.context.stages().findIndex(stage => stage.id === this.activeStageId()));
  readonly currentStage = computed(() => this.context.stages()[this.stageIndex()]);
  readonly currentStageHasBlockingErrors = computed(() => stageHasBlockingErrors(
    this.currentStage(), this.context.analysisGuid(), this.context.findings()
  ));
  readonly currentStageFindings = computed(() => findingsForAnalysisStage(
    this.currentStage(), this.context.analysisGuid(), this.context.findings()
  ));
  readonly navigationBlocked = computed(() => ['saving', 'invalid', 'error'].includes(this.autosave.state()));
  readonly stages = computed(() => {
    const stages = this.context.stages();
    const attention = buildAnalysisWorkbenchStageAttention(
      stages,
      this.context.analysisGuid(),
      this.context.findings()
    );
    return buildAnalysisWorkbenchStageNavigation(
      stages,
      this.activeStageId(),
      this.context.analysisGuid(),
      this.context.findings(),
      this.navigationBlocked(),
      this.context.status.state() === 'ready'
    ).map(stage => ({ ...stage, attention: attention[stage.id], queryParams: this.reportReturn?.queryParams() }));
  });
  readonly modelWarningGroups = computed(() => {
    const destinations = new Map(this.context.findings().flatMap(({ code, destination }) =>
      code === 'analysis-group.model.invalid' && destination.kind === 'facility-analysis' && destination.groupGuid
        ? [[destination.groupGuid, destination] as const] : []));
    const statusReady = this.context.status.state() === 'ready';
    return this.stages().flatMap(stage => {
      if (stage.kind !== 'group' || !stage.groupGuid) return [];
      const destination = destinations.get(stage.groupGuid);
      return destination ? [{
        groupGuid: stage.groupGuid,
        label: stage.label,
        route: statusReady && stage.available ? statusDestinationRoute(destination) : undefined
      }] : [];
    });
  });
  readonly modelWarningRoute = computed(() => {
    const groups = this.modelWarningGroups();
    const currentGroup = this.currentStage()?.groupGuid;
    return groups.find(group => group.groupGuid === currentGroup)?.route ?? groups.find(group => group.route)?.route;
  });
  readonly currentNavigationStage = computed(() => this.stages().find(stage => stage.id === this.activeStageId()));
  readonly previousStage = computed(() => this.stages()
    .slice(0, this.stageIndex())
    .reverse()
    .find(stage => stage.available));
  readonly nextStage = computed(() => this.stages()[this.stageIndex() + 1]);
  readonly contextTabs = computed<readonly AnalysisWorkbenchTab[]>(() => {
    const stage = this.currentStage();
    if (stage?.kind === 'facility') return ANALYSIS_FACILITY_TABS;
    return stage?.kind === 'group' ? this.groupTabs(stage.groupGuid) : [];
  });
  readonly contextTabAttention = computed(() => {
    const stage = this.currentStage();
    const tabs = this.contextTabs();
    if (!stage || !tabs.length || (stage.kind !== 'group' && stage.kind !== 'facility')) return {};
    return buildAnalysisWorkbenchTabAttention(
      tabs,
      this.context.analysisGuid(),
      stage.kind,
      this.context.findings(),
      stage.groupGuid
    );
  });
  private readonly groupTabIndex = computed(() => this.currentStage()?.kind === 'group'
    ? this.contextTabs().findIndex(tab => tab.id === this.activeContextTabId()) : -1);
  private readonly nextGroupTab = computed(() => {
    const index = this.groupTabIndex();
    if (index < 0) return undefined;
    const nextStage = this.nextStage();
    const skipResults = !this.currentNavigationStage()?.completed && nextStage?.kind === 'group' && nextStage.available;
    return this.contextTabs().slice(index + 1).find(tab => !tab.disabled && (!skipResults || !isGroupResultTab(tab.id)));
  });
  private readonly previousGroupTab = computed(() => {
    const index = this.groupTabIndex();
    if (index < 1) return undefined;
    const complete = this.currentNavigationStage()?.completed;
    return this.contextTabs().slice(0, index).reverse().find(tab => !tab.disabled && (complete || !isGroupResultTab(tab.id)));
  });
  readonly requirement = computed(() => {
    const nextGroupTab = this.nextGroupTab();
    if (nextGroupTab && !this.navigationBlocked()) {
      if (isGroupResultTab(nextGroupTab.id) && !this.currentNavigationStage()?.completed) {
        return this.context.status.state() === 'ready'
          ? 'Complete this meter group before viewing its results.'
          : 'Checking analysis status before navigation is available.';
      }
      return undefined;
    }
    return analysisNavigationRequirement(
      this.autosave.state(),
      this.currentStage()?.kind,
      this.currentStageHasBlockingErrors(),
      this.nextStage()?.kind,
      this.nextStage()?.available
    );
  });
  readonly disabled = computed(() => !!this.requirement());
  private readonly redirectLockedStageEffect = effect(() => {
    if (this.context.status.state() !== 'ready') return;
    const current = this.currentNavigationStage();
    if (!current || current.available) return;
    const setup = this.stages().find(stage => stage.kind === 'analysis');
    const fallback = current.kind === 'facility' && setup?.completed
      ? this.stages().find(stage => stage.kind === 'group' && !stage.completed) ?? setup
      : setup;
    if (fallback) void this.router.navigate(fallback.route, { replaceUrl: true, queryParams: this.reportReturn?.queryParams() });
  });

  constructor() {
    this.syncActiveStage(this.router.url);
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(event => this.syncActiveStage(event.urlAfterRedirects));
  }

  async openModelWarning(groupGuid?: string): Promise<void> {
    if (this.navigationBlocked()) return;
    if (this.autosave.state() === 'dirty' && !await this.flushForNavigation()) return;
    const route = groupGuid
      ? this.modelWarningGroups().find(group => group.groupGuid === groupGuid)?.route
      : this.modelWarningRoute();
    if (route) await this.router.navigate(route, {
      queryParams: { reviewSelectedModel: groupGuid ? 'group' : '1' }, queryParamsHandling: 'merge'
    });
  }

  async back(): Promise<void> {
    if (this.navigationBlocked()) return;
    if (this.autosave.state() === 'dirty' && !await this.flushForNavigation()) return;
    const previousGroupTab = this.previousGroupTab();
    if (previousGroupTab) {
      this.openContextTab(previousGroupTab.id);
      return;
    }
    const previous = this.previousStage();
    if (previous) {
      if (previous.kind === 'group') {
        const lastTab = this.groupTabs(previous.groupGuid).slice().reverse().find(tab =>
          !tab.disabled && (previous.completed || !isGroupResultTab(tab.id)));
        if (lastTab) {
          this.openStageTab(previous, lastTab.id);
          return;
        }
      }
      void this.router.navigate(previous.route, { queryParams: this.reportReturn?.queryParams() });
      return;
    }
    const facility = this.context.facility();
    if (facility) void this.workspaceNavigation.openFacilityInventory(facility.guid, 'analysis');
  }

  async continue(): Promise<void> {
    if (this.disabled()) return;
    if (this.autosave.state() === 'dirty' && (!await this.flushForNavigation() || this.disabled())) return;
    const nextGroupTab = this.nextGroupTab();
    if (nextGroupTab) {
      this.openContextTab(nextGroupTab.id);
      return;
    }
    const next = this.nextStage();
    if (next) void this.router.navigate(next.route, { queryParams: this.reportReturn?.queryParams() });
  }

  finish(): void {
    if (this.disabled()) return;
    const facility = this.context.facility();
    if (facility) void this.workspaceNavigation.openFacilityInventory(facility.guid, 'analysis');
  }

  openContextTab(tabId: string): void {
    const stage = this.currentStage();
    const tab = this.contextTabs().find(item => item.id === tabId);
    if (!stage || !tab || tab.disabled) return;
    this.openStageTab(stage, tab.id);
  }

  private groupTabs(groupGuid: string | undefined): readonly AnalysisWorkbenchTab[] {
    if (!groupGuid) return [];
    const analysis = this.autosave.draft() || this.context.analysis();
    const group = analysis?.groups.find(item => item.idbGroupId === groupGuid);
    const hasBanking = analysis?.hasBanking === true && group?.applyBanking === true;
    return tabsForAnalysisGroup(group, hasBanking, hasBanking && bankingTabAvailable(
      analysis,
      group,
      this.context.analyses(),
      this.context.status.items(),
      this.period.bankingLatestCompleteYears(groupGuid)
    ));
  }

  private openStageTab(stage: AnalysisWorkbenchStage, tabId: AnalysisWorkbenchTabId): void {
    void this.router.navigate([...stage.route.slice(0, -1), tabId], { queryParams: this.reportReturn?.queryParams() });
  }

  private async flushForNavigation(): Promise<boolean> {
    const origin = this.router.url;
    return await this.autosave.flush() && this.router.url === origin && !this.navigationBlocked();
  }

  private syncActiveStage(url: string): void {
    this.activeStageState.set(activeAnalysisWorkbenchStageId(url));
    this.activeContextTabState.set(activeAnalysisWorkbenchTabId(url));
  }
}

function isGroupResultTab(tabId: AnalysisWorkbenchTabId): boolean {
  return tabId === 'annual' || tabId === 'monthly-table' || tabId === 'monthly-chart';
}

function activeAnalysisWorkbenchTabId(url: string): AnalysisWorkbenchTabId {
  const segments = url.split(/[?#]/, 1)[0].split('/');
  const tabId = segments[segments.length - 1];
  return tabId === 'regression'
    || tabId === 'visualization'
    || tabId === 'banking'
    || tabId === 'annual'
    || tabId === 'monthly-table'
    || tabId === 'monthly-chart'
    || tabId === 'group-contributions'
    ? tabId
    : 'setup';
}

export function analysisNavigationRequirement(
  autosaveState: AnalysisAutosaveState,
  currentStageKind: 'analysis' | 'group' | 'facility' | 'used-by' | undefined,
  currentStageHasBlockingErrors: boolean,
  nextStageKind: 'analysis' | 'group' | 'facility' | 'used-by' | undefined,
  nextStageAvailable: boolean | undefined
): string | undefined {
  if (autosaveState === 'saving') return 'Saving changes before navigation is available.';
  if (autosaveState === 'invalid') return 'Fix the validation errors before continuing.';
  if (autosaveState === 'error') return 'Retry or discard the unsaved changes before continuing.';
  if (currentStageKind === 'analysis' && currentStageHasBlockingErrors) {
    return 'Resolve the errors in Analysis Setup before continuing.';
  }
  if (currentStageKind === 'analysis' && nextStageKind === 'group' && nextStageAvailable === false) {
    return 'Checking analysis status before navigation is available.';
  }
  if (currentStageKind === 'analysis' && nextStageKind === 'facility' && nextStageAvailable === false) {
    return 'Add and complete an analysis group before viewing Facility Results.';
  }
  if (currentStageKind === 'group' && nextStageKind === 'facility' && nextStageAvailable === false) {
    return 'Complete all analysis groups before viewing Facility Results.';
  }
  return undefined;
}
