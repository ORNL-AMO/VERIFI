import { FACILITY_PREDICTORS_WORKSPACE_PROVIDERS } from '../facility-predictors.providers';
import { facilityContextBreadcrumbs } from '@app/v1/shared/page-identity/facility-context-breadcrumbs';
import { PageIdentityComponent, PageBreadcrumb } from '@app/v1/shared/page-identity/page-identity.component';
import { BrowseHeaderDirective } from '@app/v1/shared/navigation/browse-header/browse-header.directive';
import { predictorStatusPresentation } from '../inventory/predictor-inventory.models';
import { Component, DestroyRef, computed, inject, signal, effect, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import {
  DataWorkbenchTab,
  DataWorkbenchTabsComponent
} from '@app/v1/shared/data-workbench/data-workbench-tabs.component';
import {
  DataWorkbenchResource,
  DataWorkbenchResourceSwitcherComponent
} from '@app/v1/shared/data-workbench/data-workbench-resource-switcher.component';
import { DataWorkbenchFactsToggleComponent } from '@app/v1/shared/data-workbench/data-workbench-facts-toggle.component';
import { WorkbenchLayoutService } from '@app/v1/shared/workbench/workbench-layout.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { PredictorDataTab } from '@app/v1/routing/workspace-route';
import type { StatusAttentionSummary } from '@app/v1/status/status.models';
import { FacilityPredictorsWorkspaceService } from '../facility-predictors-workspace.service';
import { buildWeatherStationStatusChecks } from '../models';
import { buildPredictorWorkbenchTabAttention, isPredictorDataTab } from '../models/predictor-workbench.models';
import { WeatherPredictorWorkbenchContextService } from './weather-predictor-workbench-context.service';

@Component({
  selector: 'app-weather-predictor-workbench',
  templateUrl: './weather-predictor-workbench.component.html',
  styleUrls: ['./weather-predictor-workbench.component.css'],
  standalone: true,
  providers: [...FACILITY_PREDICTORS_WORKSPACE_PROVIDERS, WeatherPredictorWorkbenchContextService],
  imports: [PageIdentityComponent, BrowseHeaderDirective,
    DataWorkbenchFactsToggleComponent,
    DataWorkbenchResourceSwitcherComponent,
    DataWorkbenchTabsComponent,
    IconComponent,
    RouterOutlet
  ]
})
export class WeatherPredictorWorkbenchComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly activeTabState = signal('settings');
  private readonly dataTab = signal<PredictorDataTab | undefined>(undefined);

  readonly workspace = inject(FacilityPredictorsWorkspaceService);
  readonly factsExpanded = inject(WorkbenchLayoutService).factsExpanded;
  readonly context = inject(WeatherPredictorWorkbenchContextService);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly resources = computed<readonly DataWorkbenchResource[]>(() => [
    ...this.workspace.standardPredictorCards().map(card => ({
      id: `predictor:${card.predictor.guid}`,
      label: card.predictor.name,
      icon: card.icon
    })),
    ...this.workspace.weatherStationGroups().map(group => ({
      id: `weather:${group.routeKey}`,
      label: group.stationName,
      icon: 'cloudRain' as const
    }))
  ]);
  readonly tabs = computed<ReadonlyArray<DataWorkbenchTab>>(() => [
    { id: 'settings', label: 'Setup', icon: 'settings' },
    { id: 'readings', label: 'Readings', icon: 'table' },
    ...this.context.predictors().flatMap<DataWorkbenchTab>(predictor => {
      const label = predictor.name || 'Weather predictor';
      return [
        { id: `data:${predictor.guid}`, label: `${label} Data`, icon: 'chartLine' },
        { id: qualityTabId(predictor.guid), label: `${label} Quality`, icon: 'checklist' }
      ];
    })
  ]);
  readonly activeTab = computed(() => {
    const activeTab = this.activeTabState();
    if (activeTab !== 'quality') return activeTab;
    const firstPredictor = this.context.predictors()[0];
    return firstPredictor ? qualityTabId(firstPredictor.guid) : 'settings';
  });
  readonly tabAttention = computed(() => {
    const group = this.context.group();
    const findings = group?.statusFindings ?? [];
    const aggregate = buildPredictorWorkbenchTabAttention(findings);
    const attention: Record<string, StatusAttentionSummary | undefined> = {
      settings: aggregate.settings,
      readings: aggregate.readings
    };
    this.context.predictors().forEach(predictor => {
      attention[qualityTabId(predictor.guid)] = buildPredictorWorkbenchTabAttention(
        findings.filter(finding => finding.entity.kind === 'predictor' && finding.entity.guid === predictor.guid)
      ).quality;
    });
    return attention;
  });
  readonly statusChecks = computed(() => {
    const group = this.context.group();
    return group ? buildWeatherStationStatusChecks(group.predictors, group.statusFindings) : [];
  });
  private readonly stickyHeader = viewChild(BrowseHeaderDirective);
  private readonly factsToggle = viewChild(DataWorkbenchFactsToggleComponent);
  private readonly collapseScrolledFacts = effect(() => { if (this.stickyHeader()?.collapsed()) untracked(() => this.factsToggle()?.collapse()); });
  readonly headerStatus = computed(() => predictorStatusPresentation(this.context.group()?.statusTone ?? 'info', this.workspace.statusState()));
  readonly breadcrumbs = computed<readonly PageBreadcrumb[]>(() => {
    const account = this.workspace.account(), facility = this.workspace.facility();
    return account && facility ? facilityContextBreadcrumbs(this.navigation.isSingleSiteWorkspace(),
      { label: account.name, route: this.navigation.accountDataReturnRoute(account.guid) },
      { label: facility.name, ...this.navigation.facilityInventoryLink(facility.guid, 'predictors') },
      { label: 'Predictors', icon: 'predictor', ...this.navigation.facilityInventoryLink(facility.guid, 'predictors') }
    ) : [];
  });

  constructor() {
    this.syncActiveTabFromRoute();
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => this.syncActiveTabFromRoute());
  }

  openPredictors(): void {
    const facility = this.workspace.facility();
    if (facility) void this.navigation.openFacilityInventory(facility.guid, 'predictors');
  }

  switchStandardPredictor(predictorGuid: string): void {
    const facility = this.workspace.facility();
    if (!facility) return;
    const activeTab = this.activeTab();
    const tab = this.dataTab() ?? (activeTab === 'readings' ? 'readings' : activeTab.startsWith('quality:') ? 'quality' : 'settings');
    void this.router.navigate(this.navigation.facilityPredictorRoute(facility.guid, predictorGuid, tab));
  }

  switchWeatherStation(groupKey: string): void {
    const facility = this.workspace.facility();
    const currentGroup = this.context.group();
    if (!facility) return;
    if (groupKey === currentGroup?.routeKey) return;
    const dataTab = this.dataTab();
    if (dataTab) {
      const currentOutput = this.context.predictors().find(predictor => this.activeTab() === `data:${predictor.guid}`);
      const outputs = this.workspace.weatherStationGroups().find(group => group.routeKey === groupKey)?.predictors;
      const output = outputs?.find(predictor => predictor.weatherDataType === currentOutput?.weatherDataType) ?? outputs?.[0];
      if (output) {
        void this.router.navigate(this.navigation.facilityWeatherPredictorDataRoute(facility.guid, groupKey, output.guid, dataTab));
        return;
      }
    }
    const tab = this.activeTab() === 'readings' ? 'readings' : 'setup';
    void this.router.navigate(this.navigation.facilityWeatherPredictorRoute(facility.guid, groupKey, tab));
  }

  switchResource(resourceId: string): void {
    if (resourceId.startsWith('predictor:')) this.switchStandardPredictor(resourceId.slice('predictor:'.length));
    else if (resourceId.startsWith('weather:')) this.switchWeatherStation(resourceId.slice('weather:'.length));
  }

  openTab(tab: string): void {
    const facility = this.workspace.facility();
    const group = this.context.group();
    if (!facility || !group) return;
    const qualityPredictor = group.predictors.find(predictor => tab === qualityTabId(predictor.guid));
    const dataPredictor = group.predictors.find(predictor => tab === `data:${predictor.guid}`);
    if (dataPredictor) {
      void this.router.navigate(this.navigation.facilityWeatherPredictorDataRoute(
        facility.guid, group.routeKey, dataPredictor.guid, this.dataTab() ?? 'monthly-chart'
      ));
    } else if (qualityPredictor) {
      void this.router.navigate(this.navigation.facilityWeatherPredictorQualityRoute(
        facility.guid, group.routeKey, qualityPredictor.guid
      ));
    } else if (tab === 'settings' || tab === 'readings') {
      void this.router.navigate(this.navigation.facilityWeatherPredictorRoute(
        facility.guid, group.routeKey, tab === 'settings' ? 'setup' : tab
      ));
    }
  }

  private syncActiveTabFromRoute(): void {
    let snapshot = this.route.snapshot;
    while (snapshot.firstChild) snapshot = snapshot.firstChild;
    const tab = snapshot.data?.['weatherTab'];
    const period = snapshot.data?.['predictorTab'];
    const predictorGuid = snapshot.paramMap?.get('predictorGuid');
    this.dataTab.set(tab === 'data' && isPredictorDataTab(period) ? period : undefined);
    if (tab === 'quality') {
      this.activeTabState.set(predictorGuid ? qualityTabId(predictorGuid) : 'quality');
    } else if (tab === 'data' && predictorGuid) {
      this.activeTabState.set(`data:${predictorGuid}`);
    } else {
      this.activeTabState.set(tab === 'readings' ? 'readings' : 'settings');
    }
  }
}

function qualityTabId(predictorGuid: string): string {
  return `quality:${predictorGuid}`;
}
