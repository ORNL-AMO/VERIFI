import { Location } from '@angular/common';
import { Component, computed, effect, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { Params, Router } from '@angular/router';
import { InventoryTile, InventoryTileActionRequest, InventoryTileMenuAction } from '@app/v1/shared/inventory/inventory.models';

@Component({
  selector: 'tr[appMeterInventoryRow]',
  standalone: false,
  templateUrl: './meter-inventory-row.component.html',
  styleUrls: ['./meter-inventory-row.component.css']
})
export class MeterInventoryRowComponent {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  readonly tile = input.required<InventoryTile>();
  readonly showOwnership = input.required<boolean>();
  readonly print = input.required<boolean>();
  readonly selecting = input.required<boolean>();
  readonly selected = input.required<boolean>();
  readonly canSelect = input.required<boolean>();
  readonly actions = input.required<readonly InventoryTileMenuAction[]>();
  readonly selectionChanged = output<{ guid: string; selected: boolean }>();
  readonly actionRequested = output<InventoryTileActionRequest>();
  readonly navigationRequested = output<readonly string[]>();
  readonly facilityScopeRequested = output<string>();
  readonly selectionControl = new FormControl(false, { nonNullable: true });
  readonly label = computed(() => {
    const tile = this.tile();
    return this.showOwnership() && tile.owner ? `${tile.name}, ${tile.owner.label}` : tile.name;
  });
  readonly links = computed(() => {
    if (this.print()) return undefined;
    const { route, owner, meterSnapshot } = this.tile();
    const href = (commands: readonly string[], queryParams?: Params) =>
      this.location.prepareExternalUrl(this.router.serializeUrl(this.router.createUrlTree([...commands], { queryParams })));
    return {
      meter: href(route),
      facility: owner && href(owner.route, owner.queryParams),
      group: meterSnapshot?.group.route && href(meterSnapshot.group.route),
      readings: meterSnapshot && href(meterSnapshot.readingsLink.route)
    };
  });

  constructor() {
    effect(() => {
      if (this.print()) return;
      this.selectionControl.setValue(this.selected(), { emitEvent: false });
      if (this.canSelect()) this.selectionControl.enable({ emitEvent: false });
      else this.selectionControl.disable({ emitEvent: false });
    });
    this.selectionControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(selected => {
      this.selectionChanged.emit({ guid: this.tile().guid, selected });
    });
  }

  open(event: MouseEvent, route: readonly string[]): void {
    if (this.useWorkspaceNavigation(event)) this.navigationRequested.emit(route);
  }

  filterFacility(event: MouseEvent, facilityGuid: string): void {
    if (this.useWorkspaceNavigation(event)) this.facilityScopeRequested.emit(facilityGuid);
  }

  private useWorkspaceNavigation(event: MouseEvent): boolean {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
    event.preventDefault();
    return true;
  }
}
