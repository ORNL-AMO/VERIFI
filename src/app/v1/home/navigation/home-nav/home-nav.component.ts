import { Component, computed, inject, input } from '@angular/core';
import { HomeContext } from '../../context/home-context.service';
import { homeScreenLinks } from '../home-screen-links';

@Component({ selector: 'app-home-nav', standalone: false, templateUrl: './home-nav.component.html', styleUrls: ['./home-nav.component.css'] })
export class HomeNavComponent {
  readonly home = inject(HomeContext);
  readonly compact = input(false);
  readonly links = computed(() => homeScreenLinks(this.home));
}
