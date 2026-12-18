import { Component, inject } from '@angular/core';
import { CostSavingsReportService } from '../cost-savings-report.service';

@Component({ selector: 'app-cost-savings-data-checks', standalone: false, templateUrl: './cost-savings-data-checks.component.html' })
export class CostSavingsDataChecksComponent {
  readonly report = inject(CostSavingsReportService);
}
