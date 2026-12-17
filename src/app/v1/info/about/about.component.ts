import { Component, inject } from '@angular/core';
import { ElectronService } from '@platform/electron/electron.service';

@Component({
  selector: 'app-info-about',
  templateUrl: './about.component.html',
  styleUrls: ['./about.component.css'],
  standalone: false
})
export class AboutComponent {
  readonly isElectron = inject(ElectronService).isElectron;
}
