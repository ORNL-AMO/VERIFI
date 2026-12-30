import { Component, ElementRef, ViewChild, effect, inject, untracked } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { FacilityProfileForm } from '@shared/settings-forms/settings-form.models';
import { FacilityClassifications } from '@data/models/constantsAndTypes';
import { FacilityFloorAreaUnit, IdbFacility } from '@data/models/idbModels/facility';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import { Countries } from '@shared/form-data/countries';
import { FirstNaicsList, NAICS, SecondNaicsList, ThirdNaicsList } from '@shared/form-data/naics-data';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { FacilitySettingsDetailBase } from '../facility-settings-detail.base';
import { formatUsPhoneNumber } from '@app/v1/shared/forms/phone-number';

function readStoredFloorArea(value: unknown): number | undefined {
  // Legacy Profile used a text input and could store the square feet as a string.
  const area = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof area === 'number' && Number.isFinite(area) && area >= 0 ? area : undefined;
}

@Component({
  selector: 'app-facility-settings-profile',
  templateUrl: './facility-settings-profile.component.html',
  styleUrl: './facility-settings-profile.component.css',
  host: { style: 'display: block;' },
  standalone: false
})
export class FacilitySettingsProfileComponent extends FacilitySettingsDetailBase {
  private readonly settingsForms = inject(SettingsFormService);
  private areaDisplay: { unit: FacilityFloorAreaUnit; value: number | null; squareFeet: number | undefined };
  @ViewChild('areaInput') private readonly areaInput?: ElementRef<HTMLInputElement>;

  readonly countries = Countries;
  readonly firstNaicsList = FirstNaicsList;
  readonly facilityClassifications = FacilityClassifications;
  form: FormGroup<FacilityProfileForm['controls'] & { floorAreaUnit: FormControl<FacilityFloorAreaUnit> }>;

  constructor() {
    super();
    effect(() => {
      const facility = this.facility();
      if (!facility || !this.shouldRefreshSettingsForm(facility.guid)) {
        return;
      }
      this.buildForm(facility);
    });
    effect(() => {
      this.applyFormAvailability(this.canWrite());
    });
  }

  secondNaicsOptions(parentCode: string | undefined): NAICS[] {
    return parentCode ? SecondNaicsList.filter(item => item.matchNum === parentCode) : [];
  }

  thirdNaicsOptions(parentCode: string | undefined): NAICS[] {
    return parentCode ? ThirdNaicsList.filter(item => item.matchNum === parentCode) : [];
  }

  scheduleProfileSave(): void {
    this.scheduleSave(() => this.saveProfile());
  }

  flushProfileSave(): void {
    this.flushSave(() => this.saveProfile());
  }

  get floorAreaInvalid(): boolean {
    // Browsers expose a malformed number as an empty value with badInput set.
    return !!this.form?.controls.size.invalid || !!this.areaInput?.nativeElement.validity.badInput;
  }

  changeFloorAreaUnit(): void {
    const { size, floorAreaUnit } = this.form.controls;
    if (this.floorAreaInvalid) {
      floorAreaUnit.setValue(this.areaDisplay.unit);
      size.markAsTouched();
      return;
    }
    this.setAreaDisplay(this.floorAreaInSquareFeet(this.areaDisplay.unit), floorAreaUnit.value);
    void this.saveProfile();
  }

  async saveProfile(): Promise<void> {
    this.normalizeRequiredProfileText();
    if (!this.form || this.form.invalid || this.floorAreaInvalid) {
      this.form?.markAllAsTouched();
      return;
    }
    const { size, floorAreaUnit } = this.form.controls;
    const unit = floorAreaUnit.value;
    const squareFeet = this.floorAreaInSquareFeet(unit);
    await this.saveFacility(
      'Saving facility profile',
      'profile',
      facility => {
        const storedArea = facility.size;
        const keepStoredArea = !size.dirty && squareFeet === undefined && readStoredFloorArea(storedArea) === undefined;
        return {
          ...this.settingsForms.updateFacilityFromGeneralInformationForm(this.form, facility),
          size: keepStoredArea ? storedArea ?? undefined : squareFeet,
          floorAreaUnit: floorAreaUnit.dirty || unit === 'm2' || facility.floorAreaUnit ? unit : undefined
        };
      }
    );
  }

  checkNAICS(): void {
    const naics1 = this.form.controls['naics1'].value;
    const naics2 = this.form.controls['naics2'].value;
    const naics3 = this.form.controls['naics3'].value;
    if (naics2 && !this.secondNaicsOptions(naics1).some(item => item.code === naics2)) {
      this.form.controls['naics2'].patchValue(null);
      this.form.controls['naics3'].patchValue(null);
    }
    if (naics3 && !this.thirdNaicsOptions(this.form.controls['naics2'].value).some(item => item.code === naics3)) {
      this.form.controls['naics3'].patchValue(null);
    }
    this.applyFormAvailability(this.canWrite());
    void this.saveProfile();
  }

  formatPhone(value: string): void {
    if (this.form.controls['country'].value === 'US') {
      this.form.controls['contactPhone'].setValue(formatUsPhoneNumber(value), { emitEvent: false });
    }
    this.scheduleProfileSave();
  }

  private buildForm(facility: IdbFacility): void {
    const profile = this.settingsForms.getFacilityGeneralInformationForm(facility);
    const unit = facility.floorAreaUnit === 'm2' ? 'm2' : 'ft2';
    this.form = new FormGroup({
      ...profile.controls,
      floorAreaUnit: new FormControl<FacilityFloorAreaUnit>(unit, { nonNullable: true })
    });
    this.form.controls.size.addValidators([
      Validators.min(0),
      ({ value }) => value == null || Number.isFinite(this.floorAreaInSquareFeet(this.form.controls.floorAreaUnit.value))
        ? null : { floorArea: true }
    ]);
    this.setAreaDisplay(readStoredFloorArea(facility.size), unit);
    this.applyFormAvailability(untracked(() => this.canWrite()));
    this.trackSettingsForm(this.form, facility.guid, () => this.saveProfile());
  }

  private setAreaDisplay(squareFeet: number | undefined, unit: FacilityFloorAreaUnit): void {
    let value = squareFeet ?? null;
    if (value !== null && unit === 'm2') {
      value = Number(new ConvertValue(value, 'ft2', unit).convertedValue.toPrecision(12));
    }
    this.areaDisplay = { unit, value, squareFeet };
    this.form.controls.size.setValue(value, { emitEvent: false });
  }

  private floorAreaInSquareFeet(unit: FacilityFloorAreaUnit): number | undefined {
    const value = this.form.controls.size.value;
    if (value == null) return undefined;
    // A display-only change retains the original square feet even when the displayed number is rounded.
    if (unit === this.areaDisplay.unit && value === this.areaDisplay.value) return this.areaDisplay.squareFeet;
    return new ConvertValue(value, unit, 'ft2').convertedValue;
  }

  private normalizeRequiredProfileText(): void {
    if (!this.form) {
      return;
    }
    const nameControl = this.form.controls['name'];
    const trimmedName = String(nameControl.value || '').trim();
    if (nameControl.value !== trimmedName) {
      nameControl.setValue(trimmedName, { emitEvent: false });
    }
  }

  private applyFormAvailability(canWrite: boolean): void {
    this.setFormEnabled(this.form, canWrite);
    this.setControlEnabled(this.form?.controls['naics2'], canWrite && !!this.form?.controls['naics1'].value);
    this.setControlEnabled(this.form?.controls['naics3'], canWrite && !!this.form?.controls['naics2'].value);
  }
}
