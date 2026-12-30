import { Component, computed, inject } from '@angular/core';
import { AccountSavingsOutputService } from '../savings-output.service';
import { AccountSavingsReportService } from '../savings-report.service';

@Component({ selector: 'app-account-savings-preview', standalone: false, templateUrl: './savings-preview.component.html',
  styleUrls: ['./savings-preview.component.css'] })
export class AccountSavingsPreviewComponent {
  readonly report = inject(AccountSavingsReportService);
  readonly document = inject(AccountSavingsOutputService).document;
  readonly canPresent = computed(() => !!this.document()?.sections.length);
}
