import { Component, computed } from '@angular/core';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';

@Component({
  selector: 'tr[appEnergyUseInventoryRow]',
  standalone: false,
  templateUrl: './energy-use-inventory-row.component.html',
  styleUrls: ['./energy-use-inventory-row.component.css', '../../../../shared/inventory/inventory-table/inventory-table-row.css']
})
export class EnergyUseInventoryRowComponent extends InventoryTableRow {
  readonly summary = computed(() => {
    const snapshot = this.tile().energyUseGroupSnapshot;
    return {
      count: snapshot?.items.length ?? 0,
      categories: snapshot?.categories.join(', ') || 'None',
      sources: snapshot?.sources.join(', ') || 'Not configured',
      latestYear: snapshot?.years.at(-1) ?? 'None'
    };
  });
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, owner } = this.tile();
    return { group: this.href(route), facility: owner && this.href(owner.route, owner.queryParams) };
  });
  readonly meterGroups = computed(() => {
    const print = this.print();
    return (this.tile().energyUseGroupSnapshot?.meterGroups ?? []).map(group => ({
      ...group, href: !print && group.route ? this.href(group.route) : undefined
    }));
  });
}
