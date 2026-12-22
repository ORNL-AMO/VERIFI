import { Component, computed, effect, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormRecord } from '@angular/forms';
import { CostRateMeter, CostSavingsRequest, calculateBlendedCostSavingsRate } from '@domain/reports/cost-savings-report';
import { costSavingsRatePrecisionValidator } from '../cost-savings-report-settings';

export interface BlendedEnergyRateContext {
  readonly input: CostSavingsRequest;
  readonly year: number;
  readonly groupName: string;
  readonly meters: readonly CostRateMeter[];
}

@Component({ selector: 'app-blended-energy-rate', standalone: false,
  templateUrl: './blended-energy-rate.component.html', styleUrl: './blended-energy-rate.component.css' })
export class BlendedEnergyRateComponent {
  readonly context = input.required<BlendedEnergyRateContext>();
  readonly canEdit = input(true);
  readonly calculated = output<{ rate: number; unit: string }>();
  readonly cancelled = output<void>();
  readonly controls = new FormRecord<FormControl<number | null>>({});
  private readonly changes = toSignal(this.controls.valueChanges);
  readonly calculation = computed(() => {
    this.changes();
    const context = this.context();
    return calculateBlendedCostSavingsRate(context.input.inputs, context.meters, this.controls.getRawValue());
  });
  readonly valid = computed(() => {
    const result = this.calculation();
    return this.canEdit() && this.controls.valid && result.meters.length > 0 && Number.isFinite(result.blendedRate) && Number.isFinite(result.convertedBlendedRate);
  });

  constructor() {
    effect(() => {
      const context = this.context(), editable = this.canEdit();
      const ids = new Set(context.meters.map(meter => meter.guid));
      for (const key of Object.keys(this.controls.controls)) if (!ids.has(key)) this.controls.removeControl(key, { emitEvent: false });
      for (const meter of context.meters) if (!this.controls.controls[meter.guid]) this.controls.addControl(meter.guid,
        new FormControl<number | null>(null, { validators: costSavingsRatePrecisionValidator }), { emitEvent: false });
      if (editable) this.controls.enable({ emitEvent: false });
      else this.controls.disable({ emitEvent: false });
    });
  }

  apply(): void {
    if (this.valid()) { const result = this.calculation(); this.calculated.emit({ rate: result.blendedRate, unit: result.unit }); }
  }
}
