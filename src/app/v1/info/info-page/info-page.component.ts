import { Component, computed, inject } from '@angular/core';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { INFO_PAGES } from '../info-pages';

@Component({
  selector: 'app-info-page',
  templateUrl: './info-page.component.html',
  styleUrls: ['./info-page.component.css'],
  standalone: false
})
export class InfoPageComponent {
  readonly navigation = inject(WorkspaceNavigationService);
  readonly page = computed(() => INFO_PAGES.find(page => page.id === this.navigation.activeDetail()) ?? INFO_PAGES[0]);
  readonly title = computed(() => this.page().label);
}
