import { Component, input } from '@angular/core';
import type { HomeWidgetView } from '../../widgets/home-widget-view';

@Component({
  selector: 'app-home-overview',
  standalone: false,
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.css'
})
export class HomeOverviewComponent {
  readonly goals = input.required<readonly HomeWidgetView[]>();
  readonly todos = input.required<HomeWidgetView>();
}
