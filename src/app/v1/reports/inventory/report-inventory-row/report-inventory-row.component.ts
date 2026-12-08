import { Component, computed } from '@angular/core';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';

@Component({
  selector: 'tr[appReportInventoryRow]',
  standalone: false,
  templateUrl: './report-inventory-row.component.html',
  styleUrls: ['./report-inventory-row.component.css', '../../../shared/inventory/inventory-table/inventory-table-row.css']
})
export class ReportInventoryRowComponent extends InventoryTableRow {
  readonly reportingPeriod = computed(() => this.tile().reportSnapshot?.facts.find(fact => fact.label === 'Reporting period')?.value);
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, queryParams, owner } = this.tile();
    return { report: this.href(route, queryParams), owner: owner && this.href(owner.route, owner.queryParams) };
  });
  readonly reportLabel = computed(() => {
    const format = this.tile().reportSnapshot?.formatLabel;
    return format ? `${this.label()}, ${format}` : this.label();
  });
  readonly findings = computed(() => {
    const findings = this.tile().reportSnapshot?.findings ?? [];
    const error = findings.find(finding => finding.severity === 'error');
    const warning = findings.find(finding => finding.severity === 'warning');
    const visible = [error, warning].filter(finding => finding !== undefined);
    return {
      visible: visible.map(finding => ({
        ...finding, href: !this.print() && finding.action ? this.href(finding.action.route, finding.action.queryParams) : undefined
      })),
      remaining: findings.length - visible.length
    };
  });
}
