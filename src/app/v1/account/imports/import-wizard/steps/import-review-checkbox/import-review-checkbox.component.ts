import { Component, effect, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

@Component({
  selector: 'app-import-review-checkbox',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './import-review-checkbox.component.html',
  styleUrls: ['./import-review-checkbox.component.css']
})
export class ImportReviewCheckboxComponent {
  readonly checked = input.required<boolean>();
  readonly indeterminate = input(false);
  readonly accessibleName = input.required<string>();
  readonly label = input('');
  readonly checkedChange = output<boolean>();
  readonly control = new FormControl(false, { nonNullable: true });

  constructor() {
    effect(() => this.control.setValue(this.checked(), { emitEvent: false }));
    this.control.valueChanges.pipe(takeUntilDestroyed()).subscribe(checked => this.checkedChange.emit(checked));
  }
}
