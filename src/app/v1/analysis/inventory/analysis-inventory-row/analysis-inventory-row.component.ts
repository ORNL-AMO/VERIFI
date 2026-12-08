import { Component, computed, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';
import { analysisReportingLabel } from '../analysis-inventory.models';

@Component({
  selector: 'tr[appAnalysisInventoryRow]',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent],
  templateUrl: './analysis-inventory-row.component.html',
  styleUrls: ['./analysis-inventory-row.component.css', '../../../shared/inventory/inventory-table/inventory-table-row.css']
})
export class AnalysisInventoryRowComponent extends InventoryTableRow {
  readonly showCategory = input.required<boolean>();
  readonly reportingLabel = computed(() => analysisReportingLabel(this.tile().analysisSnapshot?.active ?? false));
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, owner } = this.tile();
    return { analysis: this.href(route), owner: owner && this.href(owner.route, owner.queryParams) };
  });
  readonly findings = computed(() => {
    const { analysisSnapshot, status } = this.tile();
    const findings = analysisSnapshot?.findings ?? [];
    const error = findings.find(finding => finding.severity === 'error');
    const warning = findings.find(finding => finding.severity === 'warning');
    const visible = [error, warning].filter(finding => finding !== undefined);
    const statusExplained = (status.tone === 'danger' && !!error) || (status.tone === 'warning' && !!warning);
    return { visible, remaining: findings.length - visible.length, showStatus: !!status.label && !statusExplained };
  });
}
