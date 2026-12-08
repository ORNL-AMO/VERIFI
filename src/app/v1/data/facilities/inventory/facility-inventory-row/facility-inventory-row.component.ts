import { Component, computed, output } from '@angular/core';
import { InventoryTableRow } from '@app/v1/shared/inventory/inventory-table/inventory-table-row';
import type { FacilityPortfolioDestination } from '../facility-portfolio-resources.view';
import { FACILITY_TABLE_RESOURCES, facilityTableResource } from '../facility-table-sort.view';

@Component({
  selector: 'tr[appFacilityInventoryRow]',
  standalone: false,
  templateUrl: './facility-inventory-row.component.html',
  styleUrls: ['./facility-inventory-row.component.css', '../../../../shared/inventory/inventory-table/inventory-table-row.css']
})
export class FacilityInventoryRowComponent extends InventoryTableRow {
  readonly facilityInventoryRequested = output<FacilityPortfolioDestination>();
  readonly nameLink = computed(() => {
    const { route, queryParams, facilityInventory } = this.tile();
    return !this.print() && facilityInventory
      ? { href: this.href(route, queryParams), destination: facilityInventory }
      : undefined;
  });
  readonly resources = computed(() => {
    const tile = this.tile();
    const print = this.print();
    return FACILITY_TABLE_RESOURCES.map(({ key }) => {
      const resource = facilityTableResource(tile, key);
      return {
        key, resource,
        href: !print && resource ? this.href(resource.route, resource.queryParams) : undefined,
        label: resource ? `${key === 'energy-uses' ? 'Energy-use groups' : resource.label} for ${tile.name} (${resource.total})` : undefined
      };
    });
  });

  openInventory(event: MouseEvent, destination: FacilityPortfolioDestination): void {
    if (this.useWorkspaceNavigation(event)) this.facilityInventoryRequested.emit(destination);
  }
}
