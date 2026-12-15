import { Component, computed, inject, input } from '@angular/core';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { ACCOUNT_CUSTOM_DATA_ITEMS, buildResourceNavGroups, dataInventoryLinks } from '../models';

@Component({
  selector: 'app-data-nav',
  templateUrl: './data-nav.component.html',
  styleUrls: ['./data-nav.component.css'],
  standalone: false
})
export class DataNavComponent {
  readonly navigation = inject(WorkspaceNavigationService);
  readonly compact = input(false);
  readonly facilityContext = computed(() => !!this.navigation.contextFacility());
  readonly dataTitle = computed(() => this.navigation.isSingleSiteWorkspace() ? 'Data' : this.facilityContext() ? 'Facility Data' : 'Account Data');
  readonly portfolioLinks = computed(() => this.facilityContext() || this.compact() ? [] : dataInventoryLinks(this.navigation));
  readonly groups = computed(() => {
    const facility = this.navigation.contextFacility();
    if (!this.facilityContext() || !facility) return [];
    return buildResourceNavGroups({
      accountGuid: this.navigation.account()!.guid, facility, energyUseGroups: this.navigation.contextEnergyUseGroups(),
      activeEnergyUseGroupGuid: this.navigation.activeEnergyUseGroupGuid(),
      facilityGuid: facility.guid, detail: this.navigation.activeSection() === 'data' ? this.navigation.activeDetail() : '',
      activeMeterGuid: this.navigation.activeMeterGuid(), activeGroupGuid: this.navigation.activeMeterGroupGuid(),
      energyUses: this.navigation.contextEnergyUses(), activeEnergyUseGuid: this.navigation.activeEnergyUseGuid(),
      activePredictorGuid: this.navigation.activePredictorGuid(), activeWeatherKey: this.navigation.activeWeatherPredictorGroupKey(),
      meters: this.navigation.contextMeters(), groups: this.navigation.contextMeterGroups(),
      predictors: this.navigation.contextPredictors()
    }, this.navigation).map(group => group.id === 'meter-grouping' ? group : {
      ...group, ...this.navigation.facilityInventoryLink(facility.guid, group.id),
      active: this.navigation.activeSection() === 'data' && this.navigation.activeDetail() === 'portfolio'
        ? this.navigation.activePortfolioTab() === group.id : group.active,
      routeActive: this.navigation.activeSection() === 'data' && this.navigation.activeDetail() === 'portfolio'
        ? this.navigation.activePortfolioTab() === group.id : group.routeActive
    });
  });
  readonly visibleGroups = computed(() => {
    const groups = this.groups();
    return this.compact() ? groups.filter(group => group.id === 'meter-grouping' || group.routeActive && group.children.length) : groups;
  });
  readonly customLinks = computed(() => {
    const account = this.navigation.account();
    const facility = this.navigation.contextFacility();
    const items = account?.displayEmissions ? ACCOUNT_CUSTOM_DATA_ITEMS : ACCOUNT_CUSTOM_DATA_ITEMS.filter(item => item.id === 'custom-fuels');
    return items.map(item => ({
      ...item, active: this.navigation.activeDetail() === item.id,
      route: this.facilityContext() && facility ? this.navigation.facilityDataToolRoute(facility.guid, item.id)
        : account ? this.navigation.accountDataRoute(account.guid, item.id) : []
    }));
  });
}
