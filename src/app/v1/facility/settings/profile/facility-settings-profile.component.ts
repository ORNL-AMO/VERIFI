import { Component, ElementRef, ViewChild, effect, inject, untracked } from '@angular/core';
import { FacilityProfileForm } from '@shared/settings-forms/settings-form.models';
import { FacilityClassifications } from '@data/models/constantsAndTypes';
import { IdbFacility } from '@data/models/idbModels/facility';
import { Countries } from '@shared/form-data/countries';
import { FirstNaicsList, NAICS, SecondNaicsList, ThirdNaicsList } from '@shared/form-data/naics-data';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { FacilitySettingsDetailBase } from '../facility-settings-detail.base';
import { formatUsPhoneNumber } from '@app/v1/shared/forms/phone-number';

@Component({
  selector: 'app-facility-settings-profile',
  templateUrl: './facility-settings-profile.component.html',
  styleUrl: './facility-settings-profile.component.css',
  host: { style: 'display: block;' },
  standalone: false
})
export class FacilitySettingsProfileComponent extends FacilitySettingsDetailBase {
  private readonly settingsForms = inject(SettingsFormService);
  @ViewChild('areaInput') private readonly areaInput?: ElementRef<HTMLInputElement>;

  readonly countries = Countries;
  readonly firstNaicsList = FirstNaicsList;
  readonly facilityClassifications = FacilityClassifications;
  form: FacilityProfileForm;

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
    return !!this.form?.controls.size.invalid || this.floorAreaHasBadInput;
  }

  private get floorAreaHasBadInput(): boolean {
    // Browsers expose a malformed number as an empty value with badInput set.
    return !!this.areaInput?.nativeElement.validity.badInput;
  }

  changeFloorAreaUnit(): void {
    if (this.settingsForms.changeFacilityFloorAreaUnit(this.form, this.floorAreaHasBadInput)) {
      void this.saveProfile();
    }
  }

  async saveProfile(): Promise<void> {
    this.normalizeRequiredProfileText();
    if (!this.form || this.form.invalid || this.floorAreaHasBadInput) {
      this.form?.markAllAsTouched();
      return;
    }
    await this.saveFacility(
      'Saving facility profile',
      'profile',
      facility => this.settingsForms.updateFacilityFromGeneralInformationForm(this.form, facility)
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
    this.form = this.settingsForms.getFacilityGeneralInformationForm(facility);
    this.applyFormAvailability(untracked(() => this.canWrite()));
    this.trackSettingsForm(this.form, facility.guid, () => this.saveProfile());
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
