import { Component, ElementRef, afterRenderEffect, computed, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { map } from 'rxjs';
import { AnalysisCategory } from '@data/models/analysis';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { WorkspaceSlideoutComponent } from '@app/v1/shared/workspace-slideout/workspace-slideout.component';

export interface AnalysisDraftFacility {
  readonly guid: string;
  readonly name: string;
  readonly energyAvailable: boolean;
  readonly waterAvailable: boolean;
}

export type AnalysisDraftRequest =
  | { readonly scope: 'account'; readonly category: AnalysisCategory; readonly name: string; readonly useFacilityReportingAnalyses: boolean }
  | { readonly scope: 'facility'; readonly category: AnalysisCategory; readonly facilityGuid: string; readonly name: string };

type AnalysisScope = AnalysisDraftRequest['scope'];
type CreationStep = 'scope' | 'facility' | 'category' | 'name';
type SelectionStep = Exclude<CreationStep, 'name'>;
const CATEGORY_CHOICES = [
  { value: 'energy', label: 'Energy Analysis', icon: 'energy' },
  { value: 'water', label: 'Water Analysis', icon: 'droplet' }
] as const;

@Component({
  selector: 'app-analysis-draft-slideout',
  standalone: true,
  imports: [IconComponent, WorkspaceSlideoutComponent, ReactiveFormsModule],
  templateUrl: './analysis-draft-slideout.component.html',
  styleUrls: ['./analysis-draft-slideout.component.css', '../../../shared/creation-flow/creation-flow.css']
})
export class AnalysisDraftSlideoutComponent {
  readonly energyAvailable = input(false);
  readonly waterAvailable = input(false);
  readonly fixedFacilityGuid = input<string>();
  readonly facilities = input<readonly AnalysisDraftFacility[]>([]);
  readonly showCategory = input(false);
  readonly canAct = input(true);
  readonly saving = input(false);
  readonly error = input<string>();
  readonly selectionChanged = output<void>();
  readonly submitted = output<AnalysisDraftRequest>();
  readonly cancelled = output<void>();
  readonly form = new FormGroup({
    scope: new FormControl<AnalysisScope | null>(null),
    facilityGuid: new FormControl<string | null>(null),
    category: new FormControl<AnalysisCategory | null>(null),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] }),
    useFacilityReportingAnalyses: new FormControl(false, { nonNullable: true })
  });
  readonly facilitySearch = new FormControl('', { nonNullable: true });
  private readonly search = toSignal(this.facilitySearch.valueChanges, { initialValue: '' });
  private readonly draft = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), { initialValue: this.form.getRawValue() });
  private readonly requestedStep = signal<CreationStep | undefined>(undefined);
  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private focusedStep?: CreationStep;
  readonly scope = computed(() => this.fixedFacilityGuid() ? 'facility' : this.draft().scope);
  private readonly facilityGuid = computed(() => this.fixedFacilityGuid() ?? this.draft().facilityGuid);
  readonly selectedFacility = computed(() => this.facilities().find(facility => facility.guid === this.facilityGuid()));
  readonly matchingFacilities = computed(() => {
    const search = this.search().trim().toLocaleLowerCase();
    return this.facilities().filter(facility => facility.name.toLocaleLowerCase().includes(search));
  });
  readonly availability = computed(() => this.scope() === 'account'
    ? { energy: this.energyAvailable(), water: this.waterAvailable() }
    : { energy: this.selectedFacility()?.energyAvailable ?? false, water: this.selectedFacility()?.waterAvailable ?? false });
  readonly selectedCategory = computed(() => this.showCategory() ? this.draft().category : this.scope() ? 'energy' : null);
  readonly canChoose = computed(() => this.canAct() && !this.saving());
  readonly step = computed<CreationStep>(() => {
    const requested = this.requestedStep();
    if (!this.scope() || requested === 'scope') return 'scope';
    if (this.scope() === 'facility' && !this.fixedFacilityGuid() && (!this.selectedFacility() || requested === 'facility')) return 'facility';
    return this.showCategory() && (!this.selectedCategory() || requested === 'category') ? 'category' : 'name';
  });
  readonly categoryChoices = CATEGORY_CHOICES;
  readonly selections = computed(() => {
    const scope = this.scope(), category = CATEGORY_CHOICES.find(item => item.value === this.selectedCategory());
    const selections: { id: SelectionStep; label: string; icon: IconName; editable: boolean }[] = [];
    if (scope) selections.push({ id: 'scope', label: scope === 'account' ? 'Account Analysis' : 'Facility Analysis',
      icon: scope, editable: !this.fixedFacilityGuid() });
    if (scope === 'facility' && this.facilityGuid()) selections.push({
      id: 'facility', label: this.selectedFacility()?.name ?? 'Facility unavailable', icon: 'facility', editable: !this.fixedFacilityGuid()
    });
    if (category && (scope === 'account' || this.selectedFacility())) selections.push({
      id: 'category', label: category.label, icon: category.icon, editable: this.showCategory()
    });
    return selections;
  });
  readonly unavailableMessage = computed(() => {
    const scope = this.scope(), available = this.availability(), category = this.selectedCategory();
    if (this.step() === 'scope') return undefined;
    if (scope === 'facility' && this.facilityGuid() && !this.selectedFacility()) return 'This facility is no longer available.';
    if (scope === 'facility' && !this.selectedFacility()) return undefined;
    if (!available.energy && (!available.water || !this.showCategory())) {
      return scope === 'account' ? 'Create a facility analysis before adding an account analysis.'
        : 'Create a meter group for this facility before adding an analysis.';
    }
    if (category && !available[category]) return 'This analysis category is no longer available. Choose an available category.';
    return undefined;
  });
  readonly canSubmit = computed(() => this.canChoose() && this.step() === 'name'
    && !this.unavailableMessage() && !!this.draft().name.trim());

  constructor() {
    afterRenderEffect(() => {
      const step = this.step();
      const target = step === 'name' ? this.nameInput()?.nativeElement : this.stepHeading()?.nativeElement;
      if (target && step !== this.focusedStep) {
        this.focusedStep = step;
        target.focus();
      }
    });
  }

  selectScope(scope: AnalysisScope): void {
    if (!this.canChoose() || this.fixedFacilityGuid() || (scope === 'facility' && !this.facilities().length)) return;
    if (scope !== this.scope()) {
      this.form.patchValue({ scope, facilityGuid: scope === 'facility' && this.facilities().length === 1 ? this.facilities()[0].guid : null, category: null });
      this.facilitySearch.setValue('');
    }
    this.requestedStep.set(undefined);
    this.selectionChanged.emit();
  }

  selectFacility(guid: string): void {
    if (!this.canChoose() || this.scope() !== 'facility' || this.fixedFacilityGuid() || !this.facilities().some(item => item.guid === guid)) return;
    if (guid !== this.facilityGuid()) this.form.patchValue({ facilityGuid: guid, category: null });
    this.requestedStep.set(undefined);
    this.selectionChanged.emit();
  }

  selectCategory(category: AnalysisCategory): void {
    if (!this.canChoose() || this.step() !== 'category' || !this.availability()[category]) return;
    this.form.controls.category.setValue(category);
    this.requestedStep.set(undefined);
    this.selectionChanged.emit();
  }

  editSelection(step: SelectionStep): void {
    if (this.canChoose() && this.selections().some(item => item.id === step && item.editable)) {
      this.requestedStep.set(step);
      this.selectionChanged.emit();
    }
  }

  submit(): void {
    if (this.step() !== 'name') return;
    this.form.controls.name.markAsTouched();
    const { name: enteredName, useFacilityReportingAnalyses } = this.draft();
    const name = enteredName.trim(), category = this.selectedCategory();
    const scope = this.scope(), facilityGuid = this.selectedFacility()?.guid;
    if (!this.canSubmit() || !category) return;
    if (scope === 'account') this.submitted.emit({ scope, category, name, useFacilityReportingAnalyses });
    else if (scope === 'facility' && facilityGuid) this.submitted.emit({ scope, category, name, facilityGuid });
  }
}
