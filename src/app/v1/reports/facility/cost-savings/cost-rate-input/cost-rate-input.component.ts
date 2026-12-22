import { Component, forwardRef, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ControlValueAccessor, FormControl, NG_VALUE_ACCESSOR } from '@angular/forms';

@Component({ selector: 'app-cost-rate-input', standalone: false,
  templateUrl: './cost-rate-input.component.html', styleUrl: './cost-rate-input.component.css',
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CostRateInputComponent), multi: true }] })
export class CostRateInputComponent implements ControlValueAccessor {
  readonly label = input.required<string>();
  readonly placeholder = input('');
  readonly invalid = input(false);
  readonly text = new FormControl('', { nonNullable: true });
  private accepted = '';
  private change: (value: number | null) => void = () => {};
  private touched: () => void = () => {};

  constructor() {
    this.text.valueChanges.pipe(takeUntilDestroyed()).subscribe(text => {
      const value = ['', '-', '.', '-.'].includes(text) ? null : Number(text);
      if (!/^-?\d*(?:\.\d{0,2})?$/.test(text) || value !== null && !Number.isFinite(value)) {
        this.text.setValue(this.accepted, { emitEvent: false });
        return;
      }
      this.accepted = text;
      this.change(value);
    });
  }

  writeValue(value: number | null): void {
    this.accepted = value == null ? '' : String(value);
    this.text.setValue(this.accepted, { emitEvent: false });
  }

  registerOnChange(change: (value: number | null) => void): void { this.change = change; }
  registerOnTouched(touched: () => void): void { this.touched = touched; }
  setDisabledState(disabled: boolean): void {
    if (disabled) this.text.disable({ emitEvent: false });
    else this.text.enable({ emitEvent: false });
  }
  blur(): void { this.touched(); }
}
