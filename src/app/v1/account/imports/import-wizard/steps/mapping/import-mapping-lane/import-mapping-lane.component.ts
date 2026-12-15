import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { Component, EventEmitter, Input, Output, computed, effect, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import {
  importMappingDropListId,
  ImportMappingDestinationView,
  ImportMappingLaneView,
  ImportMappingType
} from '../../../import-mapping.models';
import { ImportMappingCardComponent } from '../import-mapping-card/import-mapping-card.component';

@Component({
  selector: 'app-import-mapping-lane',
  standalone: true,
  imports: [DragDropModule, ReactiveFormsModule, IconComponent, ImportMappingCardComponent],
  templateUrl: './import-mapping-lane.component.html',
  styleUrls: ['../../../import-drag-board.shared.css', './import-mapping-lane.component.css']
})
export class ImportMappingLaneComponent {
  readonly lane = input.required<ImportMappingLaneView>();
  readonly selectedIds = input<readonly string[]>([]);
  readonly selectAll = new FormControl({ value: false, disabled: true }, { nonNullable: true });
  readonly selectedIdSet = computed(() => new Set(this.selectedIds()));
  private readonly selectedInLane = computed(() => {
    const selected = this.selectedIdSet();
    return this.lane().cards.filter(card => selected.has(card.id)).length;
  });
  readonly someSelected = computed(() => this.selectedInLane() > 0 && this.selectedInLane() < this.lane().cards.length);

  @Input({ required: true }) type!: ImportMappingType;
  @Input() destinations: readonly ImportMappingDestinationView[] = [];
  @Input() connectedDropListIds: string[] = [];
  @Input() previewContainer: HTMLElement | 'parent' = 'parent';
  @Input() filterControl?: FormControl<string>;
  @Input() selectedCount = 0;
  @Output() itemDropped = new EventEmitter<{ itemId: string; facilityId?: string }>();
  @Output() selectionChanged = new EventEmitter<{ itemId: string; selected: boolean }>();
  @Output() bulkSelectionChanged = new EventEmitter<{ itemIds: readonly string[]; selected: boolean }>();
  @Output() moveSelectedRequested = new EventEmitter<string | undefined>();
  @Output() moveRequested = new EventEmitter<{ itemId: string; facilityId?: string }>();

  constructor() {
    effect(() => {
      const lane = this.lane();
      if (!lane.unmapped) return;
      const cardCount = lane.cards.length;
      this.selectAll.setValue(cardCount > 0 && this.selectedInLane() === cardCount, { emitEvent: false });
      if (cardCount && this.selectAll.disabled) this.selectAll.enable({ emitEvent: false });
      else if (!cardCount && this.selectAll.enabled) this.selectAll.disable({ emitEvent: false });
    });
    this.selectAll.valueChanges.pipe(takeUntilDestroyed()).subscribe(selected => {
      this.bulkSelectionChanged.emit({ itemIds: this.lane().cards.map(card => card.id), selected });
    });
  }

  get dropListId(): string {
    return importMappingDropListId(this.type, this.lane().id);
  }

  drop(event: CdkDragDrop<readonly unknown[]>): void {
    if (event.previousContainer === event.container) return;
    this.itemDropped.emit({ itemId: event.item.data.id, facilityId: this.lane().facilityId });
  }
}
