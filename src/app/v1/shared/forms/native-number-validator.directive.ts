import { Directive, ElementRef, forwardRef, inject } from '@angular/core';
import { NG_VALIDATORS, ValidationErrors, Validator } from '@angular/forms';

@Directive({
  selector: 'input[type="number"][appNativeNumberValidator]',
  standalone: true,
  providers: [{ provide: NG_VALIDATORS, useExisting: forwardRef(() => NativeNumberValidatorDirective), multi: true }]
})
export class NativeNumberValidatorDirective implements Validator {
  private readonly input = inject<ElementRef<HTMLInputElement>>(ElementRef);

  validate(): ValidationErrors | null {
    // Number inputs report incomplete text as an empty value. Preserve its native invalidity in the form.
    return this.input.nativeElement.validity.badInput ? { badInput: true } : null;
  }
}
