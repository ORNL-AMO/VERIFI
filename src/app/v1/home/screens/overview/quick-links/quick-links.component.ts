import { Component, computed, inject } from '@angular/core';
import {
  accountAnalysisRoute, accountImportsRoute, accountPortfolioRoute, accountReportsRoute,
  accountSettingsRoute, facilitySettingsRoute, visualizationDashboardRoute
} from '@app/v1/routing/workspace-route';
import type { UploadNavigationState } from '@app/v1/account/imports/upload-navigation-state';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { HomeContext } from '../../../context/home-context.service';

interface HomeQuickLink {
  readonly label: string;
  readonly icon: IconName;
  readonly route: string[];
  readonly query?: { facility?: string; facilityGuid?: string };
  readonly state?: UploadNavigationState;
}

@Component({
  selector: 'app-home-quick-links',
  standalone: false,
  templateUrl: './quick-links.component.html',
  styleUrl: './quick-links.component.css'
})
export class HomeQuickLinksComponent {
  private readonly home = inject(HomeContext);

  readonly links = computed<readonly HomeQuickLink[]>(() => {
    const account = this.home.workspace.account();
    const owner = this.home.owner();
    if (!account || !owner) return [];

    const accountGuid = account.guid;
    const facilityGuid = owner.kind === 'facility' ? owner.guid : undefined;
    const scope = facilityGuid && !account.isSingleFacilityCompany ? { facility: facilityGuid } : undefined;

    return [
      { label: 'Meters', icon: 'meter', route: accountPortfolioRoute(accountGuid, 'meters'), query: scope },
      { label: 'Predictors', icon: 'predictor', route: accountPortfolioRoute(accountGuid, 'predictors'), query: scope },
      { label: 'Energy Uses', icon: 'tools', route: accountPortfolioRoute(accountGuid, 'energy-uses'), query: scope },
      { label: 'Analysis', icon: 'analysis', route: accountAnalysisRoute(accountGuid), query: scope },
      { label: 'Reports', icon: 'reports', route: accountReportsRoute(accountGuid), query: scope },
      { label: 'Visualizations', icon: 'dataVisualization', route: visualizationDashboardRoute(accountGuid), query: scope },
      { label: 'Upload Data', icon: 'uploadData', route: accountImportsRoute(accountGuid),
        query: facilityGuid ? { facilityGuid } : undefined, state: { uploadCancelUrl: this.home.context.currentUrl() } },
      { label: 'Settings', icon: 'settings', route: facilityGuid ? facilitySettingsRoute(facilityGuid) : accountSettingsRoute(accountGuid) }
    ];
  });
}
