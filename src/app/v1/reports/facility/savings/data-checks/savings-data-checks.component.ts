import { Component, inject } from '@angular/core';
import { FacilitySavingsReportService } from '../savings-report.service';

@Component({ selector: 'app-savings-data-checks', standalone: false, templateUrl: './savings-data-checks.component.html' })
export class SavingsDataChecksComponent {
  readonly report = inject(FacilitySavingsReportService);
}
