import { Component, computed, inject } from '@angular/core';
import { homeScreenRoute } from '@app/v1/routing/workspace-route';
import { HomeContext } from '../../context/home-context.service';

@Component({ selector: 'app-home-nav', standalone: false, templateUrl: './home-nav.component.html', styleUrls: ['./home-nav.component.css'] })
export class HomeNavComponent {
  readonly home = inject(HomeContext);
  readonly activeScreen = computed(() => this.home.context.routeState().homeScreen);
  readonly links = computed(() => {
    const owner = this.home.owner();
    return owner ? this.home.availableScreens().map(screen => ({ ...screen, route: homeScreenRoute(owner, screen.path) })) : [];
  });
}
