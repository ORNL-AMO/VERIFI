import { NgTemplateOutlet } from '@angular/common';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { Component, EventEmitter, Input, Output, computed, effect, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ColumnTarget } from '@data/import/spreadsheet-import.models';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ImportColumnLaneView } from '../../../import-column.models';
import { ImportColumnCardComponent } from '../import-column-card/import-column-card.component';

@Component({
  selector: 'app-import-column-lane',
  standalone: true,
  imports: [DragDropModule, NgTemplateOutlet, ReactiveFormsModule, IconComponent, ImportColumnCardComponent],
  templateUrl: './import-column-lane.component.html',
  styleUrls: ['../../../import-drag-board.shared.css', './import-column-lane.component.css']
})
export class ImportColumnLaneComponent {
  readonly lane = input.required<ImportColumnLaneView>();
  readonly selectedIds = input<readonly string[]>([]);
  readonly selectAll = new FormControl({ value: false, disabled: true }, { nonNullable: true });
  readonly selectedIdSet = computed(() => new Set(this.selectedIds()));
  private readonly selectedInLane = computed(() => {
    const selected = this.selectedIdSet();
    return this.lane().cards.filter(card => selected.has(card.id)).length;
  });
  readonly someSelected = computed(() => this.selectedInLane() > 0 && this.selectedInLane() < this.lane().cards.length);

  @Input() connectedDropListIds: string[] = [];
  @Input() previewContainer: HTMLElement | 'parent' = 'parent';
  @Input() filterControl?: FormControl<string>;
  @Input() selectedCount = 0;
  @Output() columnDropped = new EventEmitter<{ itemId: string; destination: ColumnTarget }>();
  @Output() selectionChanged = new EventEmitter<{ itemId: string; selected: boolean }>();
  @Output() bulkSelectionChanged = new EventEmitter<{ itemIds: readonly string[]; selected: boolean }>();
  @Output() moveSelectedRequested = new EventEmitter<ColumnTarget>();
  @Output() moveRequested = new EventEmitter<{ itemId: string; destination: ColumnTarget }>();

  constructor() {
    effect(() => {
      const cardCount = this.lane().cards.length;
      this.selectAll.setValue(cardCount > 0 && this.selectedInLane() === cardCount, { emitEvent: false });
      if (cardCount && this.selectAll.disabled) this.selectAll.enable({ emitEvent: false });
      else if (!cardCount && this.selectAll.enabled) this.selectAll.disable({ emitEvent: false });
    });
    this.selectAll.valueChanges.pipe(takeUntilDestroyed()).subscribe(selected => {
      this.bulkSelectionChanged.emit({ itemIds: this.lane().cards.map(card => card.id), selected });
    });
  }

  get dropListId(): string {
    return `import-column-${this.lane().target.replace(/\s+/g, '-').toLocaleLowerCase()}`;
  }

  get canMoveSelectedHere(): boolean {
    return this.selectedCount > 0 && (this.lane().target !== 'Date' || this.selectedCount === 1);
  }

  drop(event: CdkDragDrop<readonly unknown[]>): void {
    if (event.previousContainer === event.container) return;
    this.columnDropped.emit({ itemId: event.item.data.id, destination: this.lane().target });
  }
}
