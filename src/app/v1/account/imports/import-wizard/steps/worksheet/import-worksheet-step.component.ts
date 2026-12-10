import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ImportWizardStateService } from '../../import-wizard-state.service';

@Component({
  selector: 'app-import-worksheet-step',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './import-worksheet-step.component.html',
  styleUrls: ['./import-worksheet-step.component.css']
})
export class ImportWorksheetStepComponent {
  readonly state = inject(ImportWizardStateService);
  readonly worksheet = new FormControl('', { nonNullable: true });
  readonly facility = new FormControl('', { nonNullable: true });
  readonly previewRows = computed(() => this.state.draft().selectedWorksheetData.slice(1, 6));

  constructor() {
    this.worksheet.valueChanges.pipe(takeUntilDestroyed()).subscribe(name => this.state.selectWorksheet(name));
    this.facility.valueChanges.pipe(takeUntilDestroyed()).subscribe(guid => this.state.setGeneralWorkbookFacility(guid || undefined));
    effect(() => {
      const draft = this.state.draft();
      this.worksheet.setValue(draft.selectedWorksheetName, { emitEvent: false });
      this.facility.setValue(draft.selectedFacilityId || '', { emitEvent: false });
    });
  }
}
