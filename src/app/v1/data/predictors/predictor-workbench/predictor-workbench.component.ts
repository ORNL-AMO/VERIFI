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
import { DataWorkbenchTabsComponent } from '@app/v1/shared/data-workbench/data-workbench-tabs.component';
import {
  DataWorkbenchResource,
  DataWorkbenchResourceSwitcherComponent
} from '@app/v1/shared/data-workbench/data-workbench-resource-switcher.component';
import { DataWorkbenchFactsToggleComponent } from '@app/v1/shared/data-workbench/data-workbench-facts-toggle.component';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { FacilityPredictorsWorkspaceService } from '../facility-predictors-workspace.service';
import { PREDICTOR_WORKBENCH_TABS, PredictorWorkbenchTabId, buildPredictorWorkbenchTabAttention, isPredictorDataTab } from '../models/predictor-workbench.models';
import { PREDICTOR_QUALITY_CONTEXT } from '../predictor-quality-context';
import { PredictorWorkbenchContextService } from './predictor-workbench-context.service';

@Component({
  selector: 'app-predictor-workbench',
  templateUrl: './predictor-workbench.component.html',
  styleUrls: ['./predictor-workbench.component.css'],
  standalone: true,
  providers: [...FACILITY_PREDICTORS_WORKSPACE_PROVIDERS,
    PredictorWorkbenchContextService,
    { provide: PREDICTOR_QUALITY_CONTEXT, useExisting: PredictorWorkbenchContextService }
  ],
  imports: [PageIdentityComponent, BrowseHeaderDirective,
    DataWorkbenchFactsToggleComponent,
    DataWorkbenchResourceSwitcherComponent,
    DataWorkbenchTabsComponent,
    IconComponent,
    RouterOutlet
  ]
})
export class PredictorWorkbenchComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly activeTabState = signal<PredictorWorkbenchTabId>('settings');

  readonly workspace = inject(FacilityPredictorsWorkspaceService);
  readonly context = inject(PredictorWorkbenchContextService);
  readonly navigation = inject(WorkspaceNavigationService);
  get tabs() { return PREDICTOR_WORKBENCH_TABS; }
  readonly activeTab = this.activeTabState.asReadonly();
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
  readonly tabAttention = computed(() => {
    return buildPredictorWorkbenchTabAttention(this.context.findings());
  });
  private readonly stickyHeader = viewChild(BrowseHeaderDirective);
  private readonly factsToggle = viewChild(DataWorkbenchFactsToggleComponent);
  private readonly collapseScrolledFacts = effect(() => { if (this.stickyHeader()?.collapsed()) untracked(() => this.factsToggle()?.collapse()); });
  readonly headerStatus = computed(() => predictorStatusPresentation(this.context.card()?.statusTone ?? 'info', this.workspace.statusState()));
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

  openTab(tab: string): void {
    if (!isPredictorTab(tab)) return;
    const facility = this.workspace.facility();
    const predictor = this.context.predictor();
    if (facility && predictor) {
      void this.router.navigate(this.navigation.facilityPredictorRoute(facility.guid, predictor.guid, tab));
    }
  }

  switchPredictor(predictorGuid: string): void {
    const facility = this.workspace.facility();
    if (!facility) return;
    void this.router.navigate(this.navigation.facilityPredictorRoute(facility.guid, predictorGuid, this.activeTab()));
  }

  switchWeatherStation(groupKey: string): void {
    const facility = this.workspace.facility();
    if (!facility) return;
    const activeTab = this.activeTab();
    if (isPredictorDataTab(activeTab)) {
      const output = this.workspace.weatherStationGroups().find(group => group.routeKey === groupKey)?.predictors[0];
      if (output) {
        void this.router.navigate(this.navigation.facilityWeatherPredictorDataRoute(facility.guid, groupKey, output.guid, activeTab));
        return;
      }
    }
    const tab = activeTab === 'readings' ? 'readings' : 'setup';
    void this.router.navigate(this.navigation.facilityWeatherPredictorRoute(facility.guid, groupKey, tab));
  }

  switchResource(resourceId: string): void {
    if (resourceId.startsWith('predictor:')) this.switchPredictor(resourceId.slice('predictor:'.length));
    else if (resourceId.startsWith('weather:')) this.switchWeatherStation(resourceId.slice('weather:'.length));
  }

  private syncActiveTabFromRoute(): void {
    const tab = this.route.firstChild?.snapshot?.data?.['predictorTab'];
    this.activeTabState.set(isPredictorTab(tab) ? tab : 'settings');
  }
}

function isPredictorTab(value: unknown): value is PredictorWorkbenchTabId {
  return PREDICTOR_WORKBENCH_TABS.some(tab => tab.id === value);
}
