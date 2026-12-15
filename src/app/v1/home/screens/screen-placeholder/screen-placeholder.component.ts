import { Component, ElementRef, afterNextRender, computed, inject } from '@angular/core';
import { inventoryScopeBreadcrumbs } from '@app/v1/shared/page-identity/page-identity.component';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { HomeContext } from '../../context/home-context.service';
import { homeScreenForPath } from '../../home-screens';

@Component({
  selector: 'app-home-screen-placeholder',
  standalone: false,
  templateUrl: './screen-placeholder.component.html',
  styleUrl: './screen-placeholder.component.css'
})
export class HomeScreenPlaceholderComponent {
  readonly home = inject(HomeContext);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly screen = computed(() => homeScreenForPath(this.home.context.routeState().homeScreen ?? ''));
  readonly available = computed(() => this.home.availableScreens().some(screen => screen.path === this.screen()?.path));
  readonly breadcrumbs = computed(() => this.home.owner()?.kind === 'facility'
    ? inventoryScopeBreadcrumbs(this.home.workspace.account()?.name || 'Account', undefined, this.navigation.isSingleSiteWorkspace())
    : []);

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => element.nativeElement.querySelector<HTMLElement>('#home-screen-title')?.focus());
  }
}
