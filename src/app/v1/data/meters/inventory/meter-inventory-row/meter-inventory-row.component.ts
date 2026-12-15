import { Component, computed } from '@angular/core';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';

@Component({
  selector: 'tr[appMeterInventoryRow]',
  standalone: false,
  templateUrl: './meter-inventory-row.component.html',
  styleUrl: '../../../../shared/inventory/inventory-table/inventory-table-row.css'
})
export class MeterInventoryRowComponent extends InventoryTableRow {
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, owner, meterSnapshot } = this.tile();
    return {
      meter: this.href(route),
      facility: owner && this.href(owner.route, owner.queryParams),
      group: meterSnapshot?.group.route && this.href(meterSnapshot.group.route),
      readings: meterSnapshot && this.href(meterSnapshot.readingsLink.route)
    };
  });
}
