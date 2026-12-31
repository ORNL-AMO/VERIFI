import { FocusMonitor } from '@angular/cdk/a11y';
import { Directive, ElementRef, inject, input } from '@angular/core';

@Directive({ selector: 'a[appEnergyFacilityLink]' })
export class EnergyFacilityLinkDirective {
  readonly facilityGuid = input<string>(undefined, { alias: 'appEnergyFacilityLink' });
  private readonly element = inject<ElementRef<HTMLAnchorElement>>(ElementRef);
  private readonly focusMonitor = inject(FocusMonitor);

  focus(options?: FocusOptions): void {
    this.focusMonitor.focusVia(this.element, 'program', options);
  }
}
