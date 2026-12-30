import { TestBed } from '@angular/core/testing';
import { DataValidationSettingsPanelComponent } from '@app/v1/shared/settings/data-validation-settings-panel/data-validation-settings-panel.component';
import { configureDataValidationSettingsTest } from '@app/v1/shared/settings/data-validation-settings.testing';
import { FacilitySettingsDataValidationComponent } from './facility-settings-data-validation.component';

describe('facility Data Validation settings', () => {
  it('allows a range override while retaining inherited staleness', async () => {
    const { facility, facilityUpdate } = configureDataValidationSettingsTest();
    TestBed.configureTestingModule({ declarations: [FacilitySettingsDataValidationComponent], imports: [DataValidationSettingsPanelComponent] });
    const fixture = TestBed.createComponent(FacilitySettingsDataValidationComponent);
    fixture.detectChanges();
    const range: HTMLFormElement = fixture.nativeElement.querySelector('form[aria-labelledby="expectedRange-setting-title"]');
    expect(range.querySelector('[formControlName="enabled"]')).toBeNull();
    expect(range.textContent).toContain('Company Setting');
    expect(range.textContent).toContain('Warn about unusual usage, cost, or predictor values');
    expect(range.querySelector('details')?.open).toBe(false);
    expect(facilityUpdate).not.toHaveBeenCalled();
    const modifyFacility = range.querySelector('button')!;
    expect(modifyFacility.textContent).toContain('Modify this facility');
    modifyFacility.click();
    await fixture.componentInstance.editor.save('expectedRange');
    fixture.detectChanges();
    expect(range.textContent).toContain('Facility Setting');
    const enabled: HTMLInputElement = range.querySelector('[formControlName="enabled"]')!;
    expect(enabled.disabled).toBe(false);
    enabled.click();
    await fixture.componentInstance.editor.save('expectedRange');
    fixture.detectChanges();
    expect(facility().expectedRangeSettings).toEqual({ enabled: false, useAccountSettings: false });
    const staleness: HTMLFormElement = fixture.nativeElement.querySelector('form[aria-labelledby="staleness-setting-title"]');
    expect(staleness.textContent).toContain('Warn after 3 months without a reading');
    expect(staleness.querySelector('select')).toBeNull();
    expect(fixture.componentInstance.editor.stalenessForm.controls.enabled.disabled).toBe(true);
    expect(facilityUpdate).toHaveBeenCalledTimes(2);
  });
});
