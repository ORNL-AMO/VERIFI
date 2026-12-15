import { CommonModule } from '@angular/common';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ImportMappingType } from '../../import-mapping.models';
import { ImportWizardStateService } from '../../import-wizard-state.service';
import { ImportMappingLaneComponent } from './import-mapping-lane/import-mapping-lane.component';

@Component({
  selector: 'app-import-mapping-step',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, CdkScrollable, IconComponent, ImportMappingLaneComponent],
  templateUrl: './import-mapping-step.component.html',
  styleUrls: ['./import-mapping-step.component.css']
})
export class ImportMappingStepComponent {
  readonly state = inject(ImportWizardStateService);
  readonly mappingType = inject(ActivatedRoute).snapshot.data['mappingType'] as ImportMappingType;
  readonly board = computed(() => this.state.mappingBoard(this.mappingType));
  readonly title = this.mappingType === 'meter' ? 'meter' : 'predictor';
  readonly unmappedFilter = new FormControl('', { nonNullable: true });
  private readonly filterValue = toSignal(this.unmappedFilter.valueChanges, { initialValue: '' });
  readonly visibleUnmappedLane = computed(() => {
    const lane = this.board().unmappedLane;
    const query = this.filterValue().trim().toLowerCase();
    return query ? { ...lane, cards: lane.cards.filter(card => card.label.toLowerCase().includes(query)) } : lane;
  });
  readonly visibleSelectedIds = computed(() => {
    const { unmappedLane, facilityLanes } = this.board();
    const selectedIds = this.state.selectedMappingItemIds();
    const visibleUnmappedLane = this.visibleUnmappedLane();
    if (unmappedLane === visibleUnmappedLane) return selectedIds;

    const visibleIds = new Set([visibleUnmappedLane, ...facilityLanes].flatMap(lane => lane.cards.map(card => card.id)));
    return selectedIds.filter(id => visibleIds.has(id));
  });

  moveSelected(facilityId?: string): void {
    this.state.moveFacilityMappingItems(this.mappingType, this.visibleSelectedIds(), facilityId);
  }
}
