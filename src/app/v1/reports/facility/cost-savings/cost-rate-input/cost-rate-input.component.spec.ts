import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { CostRateInputComponent } from './cost-rate-input.component';

describe('Cost rate input', () => {
  async function setup() {
    await TestBed.configureTestingModule({ declarations: [CostRateInputComponent], imports: [ReactiveFormsModule] }).compileComponents();
    const fixture = TestBed.createComponent(CostRateInputComponent), component = fixture.componentInstance;
    fixture.componentRef.setInput('label', 'Cost');
    const changed = vi.fn(), touched = vi.fn();
    component.registerOnChange(changed); component.registerOnTouched(touched); component.writeValue(12.34);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement, input = root.querySelector('input')!;
    const edit = (text: string) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); fixture.detectChanges(); };
    return { fixture, component, changed, touched, input, edit };
  }

  it('ignores extra digits, invalid pasted values and exponent notation without emitting an edited cost', async () => {
    const { input, edit, changed } = await setup();
    for (const text of ['12.345', '12.340', '98.765', '1e-3', 'not a cost', '9'.repeat(400)]) {
      edit(text);
      expect(input.value).toBe('12.34');
    }
    expect(changed).not.toHaveBeenCalled();
  });

  it('preserves partial decimal and negative edits while emitting typed numeric values', async () => {
    const { changed, input, edit } = await setup();
    for (const text of ['', '-', '-0.', '-0.1', '-0.12']) {
      edit(text); expect(input.value).toBe(text);
    }
    expect(changed).toHaveBeenLastCalledWith(-.12);
    edit('-0.123'); expect(input.value).toBe('-0.12'); expect(changed).toHaveBeenCalledTimes(5);
    edit('0.00'); expect(input.value).toBe('0.00'); expect(changed).toHaveBeenLastCalledWith(0);
    edit('0.000'); expect(input.value).toBe('0.00'); expect(changed).toHaveBeenCalledTimes(6);
  });

  it('tracks model hydration, disabled state and touch without writing back during hydration', async () => {
    const { fixture, component, changed, touched, input, edit } = await setup();
    component.writeValue(98.76); fixture.detectChanges();
    edit('98.765'); expect(input.value).toBe('98.76'); expect(changed).not.toHaveBeenCalled();
    edit('98.7'); expect(changed).toHaveBeenLastCalledWith(98.7);
    input.dispatchEvent(new Event('blur')); expect(touched).toHaveBeenCalledOnce();
    component.setDisabledState(true); fixture.detectChanges(); expect(input.disabled).toBe(true);
    component.setDisabledState(false); fixture.detectChanges(); expect(input.disabled).toBe(false);
  });
});
