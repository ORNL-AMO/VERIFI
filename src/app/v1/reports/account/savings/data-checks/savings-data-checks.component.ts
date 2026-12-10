import { Component, inject } from '@angular/core';
import { AccountSavingsReportService } from '../savings-report.service';

@Component({ selector: 'app-account-savings-data-checks', standalone: false, templateUrl: './savings-data-checks.component.html' })
export class AccountSavingsDataChecksComponent {
  readonly report = inject(AccountSavingsReportService);
}
