import { Component, computed, inject } from '@angular/core';
import { FacilitySavingsOutputService } from '../savings-output.service';
import { FacilitySavingsReportService } from '../savings-report.service';

@Component({ selector: 'app-savings-preview', standalone: false, templateUrl: './savings-preview.component.html',
  styleUrls: ['./savings-preview.component.css'] })
export class SavingsPreviewComponent {
  readonly report = inject(FacilitySavingsReportService);
  readonly document = inject(FacilitySavingsOutputService).document;
  readonly canPresent = computed(() => !!this.document()?.sections.length);
}
