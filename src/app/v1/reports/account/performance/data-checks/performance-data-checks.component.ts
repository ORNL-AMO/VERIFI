import { Component, computed, inject } from '@angular/core';
import { AccountReportWorkbenchContext } from '../../workbench/account-report-workbench-context.service';
import { PerformanceReportService } from '../performance-report.service';

@Component({ selector: 'app-performance-data-checks', standalone: false,
  templateUrl: './performance-data-checks.component.html', styleUrls: ['./performance-data-checks.component.css'] })
export class PerformanceDataChecksComponent {
  readonly context = inject(AccountReportWorkbenchContext);
  readonly report = inject(PerformanceReportService);
  readonly setupRoute = computed(() => {
    const report = this.context.report();
    return report ? this.context.navigation.accountReportWorkbenchRoute(report.accountId, report.guid) : this.context.dashboardRoute();
  });
  readonly groupNames = computed(() => Object.fromEntries(this.context.workspace.meterGroups().map(item => [item.guid, item.name])));
  readonly facilityNames = computed(() => Object.fromEntries(this.context.workspace.facilities().map(item => [item.guid, item.name])));
}
