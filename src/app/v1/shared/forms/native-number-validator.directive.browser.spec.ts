import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { page, userEvent } from 'vitest/browser';
import { NativeNumberValidatorDirective } from './native-number-validator.directive';

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, NativeNumberValidatorDirective],
  template: `
    <form [formGroup]="form">
      <label>Amount <input type="number" step="any" formControlName="amount" appNativeNumberValidator></label>
    </form>
  `
})
class NumberFormHost {
  readonly form = new FormGroup({ amount: new FormControl<number | null>(1200) });
}

describe('native number form validation in Chromium', () => {
  it('distinguishes an incomplete exponent from an intentionally empty field', async () => {
    const fixture = TestBed.createComponent(NumberFormHost);
    fixture.detectChanges();
    const { form } = fixture.componentInstance;
    const amount = form.controls.amount;
    const input = page.getByRole('spinbutton', { name: 'Amount' });

    await expect.element(input).toHaveValue(1200);
    await input.click();
    await userEvent.keyboard('{End}e');
    expect(amount.value).toBeNull();
    expect(amount.hasError('badInput')).toBe(true);
    expect(form.invalid).toBe(true);

    await input.clear();
    expect(amount.value).toBeNull();
    expect(form.valid).toBe(true);

    await input.fill('12.5');
    expect(amount.value).toBe(12.5);
    expect(form.valid).toBe(true);
  });
});
