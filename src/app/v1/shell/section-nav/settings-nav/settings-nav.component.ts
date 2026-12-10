import { Component, computed, inject, input } from '@angular/core';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { settingsNavLinks } from '../models';
@Component({
  selector: 'app-settings-nav',
  templateUrl: './settings-nav.component.html',
  styleUrls: ['./settings-nav.component.css'],
  standalone: false
})
export class SettingsNavComponent {
  readonly navigation = inject(WorkspaceNavigationService);
  readonly compact = input(false);
  readonly settingsTitle = computed(() => this.navigation.isSingleSiteWorkspace() ? 'Settings' : this.navigation.contextFacility() ? 'Facility Settings' : 'Account Settings');
  readonly settingsItems = computed(() => {
    const links = settingsNavLinks(this.navigation);
    return this.compact() ? links.filter(item => item.menuOnly) : links;
  });
}
