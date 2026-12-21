import { Component, inject } from '@angular/core';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';

@Component({
  selector: 'app-info-nav',
  templateUrl: './info-nav.component.html',
  styleUrls: ['./info-nav.component.css'],
  standalone: false
})
export class InfoNavComponent {
  readonly navigation = inject(WorkspaceNavigationService);
}
