import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { FormControl } from '@angular/forms';
import { ColumnTarget } from '@data/import/spreadsheet-import.models';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { IMPORT_COLUMN_TARGETS } from '../../import-column.models';
import { ImportWizardStateService } from '../../import-wizard-state.service';
import { ImportColumnLaneComponent } from './import-column-lane/import-column-lane.component';

@Component({
  selector: 'app-import-columns-step',
  standalone: true,
  imports: [CdkScrollable, IconComponent, ImportColumnLaneComponent],
  templateUrl: './import-columns-step.component.html',
  styleUrls: ['./import-columns-step.component.css']
})
export class ImportColumnsStepComponent {
  readonly state = inject(ImportWizardStateService);
  readonly notImportedFilter = new FormControl('', { nonNullable: true });
  private readonly filterValue = toSignal(this.notImportedFilter.valueChanges, { initialValue: '' });
  readonly dropListIds = IMPORT_COLUMN_TARGETS.map(target =>
    `import-column-${target.replace(/\s+/g, '-').toLocaleLowerCase()}`);
  readonly laneColumns = computed(() => {
    const lanes = this.state.columnLanes();
    const query = this.filterValue().trim().toLowerCase();
    const source = lanes.filter(lane => lane.target === 'Worksheet Columns');
    return [
      query ? source.map(lane => ({
        ...lane,
        cards: lane.cards.filter(card => card.header.toLowerCase().includes(query))
      })) : source,
      lanes.filter(lane => lane.target !== 'Worksheet Columns')
    ];
  });
  readonly visibleSelectedIds = computed(() => {
    const selectedIds = new Set(this.state.selectedColumnIds());
    return this.laneColumns().flatMap(lanes => lanes.flatMap(lane =>
      lane.cards.filter(card => selectedIds.has(card.id)).map(card => card.id)));
  });
  readonly invalidDateRows = computed(() => this.state.columnStepStatus().date.invalidRows.join(', '));

  move(itemId: string, target: ColumnTarget): void {
    this.state.moveColumns([itemId], target);
  }

  moveSelected(target: ColumnTarget): void {
    this.state.moveColumns(this.visibleSelectedIds(), target);
  }
}
