import { Component, computed, inject } from '@angular/core';
import { CostSavingsOutputService } from '../cost-savings-output.service';
import { CostSavingsReportService } from '../cost-savings-report.service';

@Component({ selector: 'app-cost-savings-preview', standalone: false, templateUrl: './cost-savings-preview.component.html',
  styleUrls: ['./cost-savings-preview.component.css'] })
export class CostSavingsPreviewComponent {
  readonly report = inject(CostSavingsReportService);
  readonly document = inject(CostSavingsOutputService).document;
  readonly canPresent = computed(() => !!this.document()?.sections.length);
}
