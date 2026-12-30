import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ModalFocusTrapDirective, type ModalFocusFallback } from '@app/v1/shared/a11y/modal-focus-trap.directive';
import { IconComponent } from '../icons/icon.component';

let nextSlideoutId = 0;

@Component({
  selector: 'app-workspace-slideout',
  templateUrl: './workspace-slideout.component.html',
  styleUrls: ['./workspace-slideout.component.css'],
  standalone: true,
  imports: [ModalFocusTrapDirective, IconComponent]
})
export class WorkspaceSlideoutComponent {
  readonly titleId = `v1-workspace-slideout-title-${++nextSlideoutId}`;
  @Input({ required: true }) title = '';
  @Input() description = '';
  @Input() saving = false;
  @Input() size: 'default' | 'large' = 'default';
  @Input() hasFooter = false;
  @Input() initialFocus?: string;
  @Input() focusFallback?: ModalFocusFallback;
  @Output() closed = new EventEmitter<void>();

  requestClose(): void {
    if (!this.saving) {
      this.closed.emit();
    }
  }
}
