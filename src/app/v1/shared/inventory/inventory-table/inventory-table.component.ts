import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, computed, input, output } from '@angular/core';
import type { InventoryTableHeader, InventoryTableSort } from './inventory-table-sort';

@Component({
  selector: 'app-inventory-table',
  standalone: true,
  imports: [NgTemplateOutlet],
  templateUrl: './inventory-table.component.html',
  styleUrl: './inventory-table.component.css'
})
export class InventoryTableComponent<Key extends string> {
  readonly label = input.required<string>();
  readonly columns = input.required<readonly InventoryTableHeader<Key>[]>();
  readonly sort = input<InventoryTableSort<Key>>();
  readonly showOwnership = input.required<boolean>();
  readonly selecting = input.required<boolean>();
  readonly rows = input.required<TemplateRef<{ print: boolean }>>();
  readonly sortRequested = output<Key>();
  readonly visibleColumns = computed(() => this.showOwnership()
    ? this.columns() : this.columns().filter(column => column.key !== 'facility'));
}
