import { CommonModule } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { BlendedEnergyRateComponent } from './blended-energy-rate.component';
import { CostRateInputComponent } from '../cost-rate-input/cost-rate-input.component';

describe('blended energy rate calculator', () => {
  it('shows native and converted rates, contributions and both totals, then returns the native group rate', async () => {
    const { request } = costSavingsReportFixture();
    const first = { ...request.inputs.meters[0], startingUnit: 'kWh' }, second = { ...first, guid: 'second', name: 'Second meter' };
    const input = { ...request, inputs: { ...request.inputs, meters: [first, second] } };
    await TestBed.configureTestingModule({ declarations: [BlendedEnergyRateComponent, CostRateInputComponent], imports: [CommonModule, ReactiveFormsModule, WorkspaceSlideoutComponent] }).compileComponents();
    const fixture = TestBed.createComponent(BlendedEnergyRateComponent), component = fixture.componentInstance;
    fixture.componentRef.setInput('context', { input, year: 2023, groupName: 'Electricity', meters: [
      { guid: first.guid, name: first.name, unit: 'kWh', weight: .25 }, { guid: second.guid, name: second.name, unit: 'kWh', weight: .75 }
    ] });
    fixture.detectChanges();
    component.controls.controls[first.guid].setValue(.1);
    component.controls.controls.second.setValue(.2);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('25.00%'); expect(root.textContent).toContain('75.00%');
    expect(root.querySelector<HTMLInputElement>('[aria-label="Blended Rate"]')!.value).toBe('0.18');
    expect(root.querySelector<HTMLInputElement>('[aria-label="Converted Blended Rate"]')!.value).toBe('51.29');
    expect(root.querySelector<HTMLInputElement>('[aria-label="Second meter Converted Unit cost ($/MMBtu)"]')!.value).toBe('58.61');
    expect(root.textContent).toContain('$/kWh'); expect(root.textContent).toContain('$/MMBtu');
    const calculated = vi.fn(); component.calculated.subscribe(calculated); component.apply();
    expect(calculated).toHaveBeenCalledWith({ rate: .18, unit: 'kWh' });
    component.controls.controls.second.setValue(.201); fixture.detectChanges();
    expect(component.valid()).toBe(false);
    expect(root.querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(root.textContent).not.toContain('Use no more than 2 decimal places.');
    component.apply(); expect(calculated).toHaveBeenCalledOnce();
    component.controls.controls.second.setValue(.2); fixture.detectChanges();
    expect(component.valid()).toBe(true);
    fixture.componentRef.setInput('canEdit', false); fixture.detectChanges();
    expect(component.controls.getRawValue().second).toBe(.2);
    expect(component.valid()).toBe(false);
  });
});
