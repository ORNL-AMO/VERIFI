import { Component, computed } from '@angular/core';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';

@Component({
  selector: 'tr[appPredictorInventoryRow]',
  standalone: false,
  templateUrl: './predictor-inventory-row.component.html',
  styleUrl: '../../../../shared/inventory/inventory-table/inventory-table-row.css'
})
export class PredictorInventoryRowComponent extends InventoryTableRow {
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, owner, stationLink, predictorSnapshot } = this.tile();
    return {
      predictor: this.href(route),
      facility: owner && this.href(owner.route, owner.queryParams),
      station: stationLink && this.href(stationLink.route, stationLink.queryParams),
      readings: predictorSnapshot && this.href(predictorSnapshot.readingsLink.route)
    };
  });
}
