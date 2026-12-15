import { Component, ElementRef, afterRenderEffect, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ConflictChoices, DraftConflict } from '@app/v1/data/editing/draft-reconciliation';
import { EditorConflictReviewComponent } from '@app/v1/data/editing/editor-conflict-review/editor-conflict-review.component';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';
import { weatherLastTwoYearsRange } from '../../models/weather-range.models';
import { WeatherUpdateFacility, WeatherUpdateStation, WeatherUpdateSummary, toWeatherMonthInput, weatherUpdateRangeForm } from '../../models/weather-readings-update.models';

type SelectionStep = 'facilities' | 'stations' | 'dates';

@Component({
  selector: 'app-weather-readings-update-slideout',
  standalone: true,
  imports: [EditorConflictReviewComponent, IconComponent, ReactiveFormsModule, WorkspaceSlideoutComponent],
  templateUrl: './weather-readings-update-slideout.component.html',
  styleUrls: ['../../../../shared/creation-flow/creation-flow.css', './weather-readings-update-slideout.component.css']
})
export class WeatherReadingsUpdateSlideoutComponent {
  readonly lockedStation = input<string>();
  readonly facilities = input<readonly WeatherUpdateFacility[]>([]);
  readonly initialFacilityGuid = input<string>();
  readonly focusFallback = input<string>();
  readonly rangeForm = input.required<ReturnType<typeof weatherUpdateRangeForm>>();
  readonly rangeLabel = input.required<string>();
  readonly validationError = input<string>();
  readonly futureMonths = input(0);
  readonly conflicts = input<readonly DraftConflict[]>([]);
  readonly canAct = input(false);
  readonly canEditDates = input(false);
  readonly canReview = input(false);
  readonly busy = input(false);
  readonly allowCloseWhileBusy = input(false);
  readonly closeBlocked = computed(() => this.busy() && !this.allowCloseWhileBusy());
  readonly progress = input('');
  readonly error = input<string>();
  readonly summary = input<WeatherUpdateSummary>();
  readonly completed = input(false);
  readonly reviewRequested = output<readonly WeatherUpdateStation[]>();
  readonly editRequested = output<void>();
  readonly confirmed = output<void>();
  readonly closed = output<void>();
  readonly conflictsResolved = output<ConflictChoices>();

  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly startMonth = viewChild<ElementRef<HTMLInputElement>>('startMonth');
  private readonly selectionStep = signal<SelectionStep>('facilities');
  readonly step = computed(() => this.completed() ? 'complete' : this.summary() ? 'review' : this.lockedStation() ? 'dates' : this.selectionStep());
  private readonly facilityControl = new FormControl<readonly string[]>([], { nonNullable: true });
  private readonly stationControl = new FormControl<readonly string[]>([], { nonNullable: true });
  private readonly facilityKeys = toSignal(this.facilityControl.valueChanges, { initialValue: this.facilityControl.value });
  private readonly stationKeys = toSignal(this.stationControl.valueChanges, { initialValue: this.stationControl.value });
  readonly selectedFacilities = computed(() => this.facilities().filter(facility => this.facilityKeys().includes(facility.guid)));
  readonly availableStations = computed(() => this.selectedFacilities().flatMap(facility => facility.stations));
  readonly selectedStations = computed(() => this.availableStations()
    .filter(station => this.stationKeys().includes(station.key)));
  readonly selectedFacilityKeys = computed(() => new Set(this.selectedFacilities().map(facility => facility.guid)));
  readonly selectedStationKeys = computed(() => new Set(this.selectedStations().map(station => station.key)));
  readonly allFacilitiesSelected = computed(() => this.facilities().length > 0 && this.selectedFacilities().length === this.facilities().length);
  readonly allStationsSelected = computed(() => this.availableStations().length > 0 && this.selectedStations().length === this.availableStations().length);

  constructor() {
    let initialized = false;
    effect(() => {
      const facilities = this.facilities();
      if (initialized || !facilities.length) return;
      initialized = true;
      const initial = facilities.find(facility => facility.guid === this.initialFacilityGuid())
        ?? (facilities.length === 1 ? facilities[0] : undefined);
      if (initial) this.facilityControl.setValue([initial.guid]);
    });
    let focusedStep: ReturnType<typeof this.step> | undefined;
    afterRenderEffect(() => {
      const step = this.step();
      const target = step === 'dates' ? this.startMonth()?.nativeElement : this.stepHeading()?.nativeElement;
      if (target && step !== focusedStep) {
        focusedStep = step;
        target.focus();
      }
    });
  }

  toggleFacility(guid: string): void {
    if (this.canAct()) this.setFacilities(toggleValue(this.facilityKeys(), guid));
  }

  toggleAllFacilities(): void {
    if (this.canAct()) this.setFacilities(this.allFacilitiesSelected() ? [] : this.facilities().map(facility => facility.guid));
  }

  toggleStation(key: string): void {
    if (this.canAct()) this.stationControl.setValue(toggleValue(this.stationKeys(), key));
  }

  toggleAllStations(): void {
    if (this.canAct()) this.stationControl.setValue(this.allStationsSelected() ? [] : this.availableStations().map(station => station.key));
  }

  goTo(step: SelectionStep): void {
    if (this.busy() || this.completed()) return;
    if (this.summary() || this.error()) this.editRequested.emit();
    this.selectionStep.set(step);
  }

  setLatest(): void {
    if (this.canEditDates()) this.rangeForm().controls.endMonth.setValue(toWeatherMonthInput(weatherLastTwoYearsRange().end));
  }

  requestReview(): void {
    if (this.canReview() && (this.lockedStation() || this.selectedStations().length)) this.reviewRequested.emit(this.selectedStations());
  }

  private setFacilities(guids: readonly string[]): void {
    this.facilityControl.setValue(guids);
    const allowed = new Set(this.availableStations().map(station => station.key));
    this.stationControl.setValue(this.stationKeys().filter(key => allowed.has(key)));
  }
}

function toggleValue(values: readonly string[], value: string): readonly string[] {
  return values.includes(value) ? values.filter(candidate => candidate !== value) : [...values, value];
}
