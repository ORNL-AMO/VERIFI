import { Component, computed, inject } from '@angular/core';
import { HomeContext } from '../../../context/home-context.service';
import { recentActivity } from './recent-activity.models';

@Component({
  selector: 'app-home-recent-activity',
  standalone: false,
  templateUrl: './recent-activity.component.html',
  styleUrl: './recent-activity.component.css',
  host: { role: 'listitem' }
})
export class HomeRecentActivityComponent {
  private readonly home = inject(HomeContext);
  readonly items = computed(() => {
    const owner = this.home.owner();
    const snapshot = this.home.workspace.snapshot();
    return owner && snapshot ? recentActivity(snapshot, owner) : [];
  });
}
