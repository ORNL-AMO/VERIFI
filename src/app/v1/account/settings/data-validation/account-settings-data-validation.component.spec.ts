import { TestBed } from '@angular/core/testing';
import { DataValidationSettingsPanelComponent } from '@app/v1/shared/settings/data-validation-settings-panel/data-validation-settings-panel.component';
import { configureDataValidationSettingsTest } from '@app/v1/shared/settings/data-validation-settings.testing';
import { AccountSettingsDataValidationComponent } from './account-settings-data-validation.component';

describe('account Data Validation settings', () => {
  it('lets users clear and type a multi-digit gap threshold without saving or losing focus', async () => {
    const { account, accountUpdate } = configureDataValidationSettingsTest();
    TestBed.configureTestingModule({ declarations: [AccountSettingsDataValidationComponent], imports: [DataValidationSettingsPanelComponent] });
    const fixture = TestBed.createComponent(AccountSettingsDataValidationComponent);
    fixture.detectChanges();
    const panel: HTMLFormElement = fixture.nativeElement.querySelector('form[aria-labelledby="weatherGap-setting-title"]');
    const hours = panel.querySelector<HTMLInputElement>('[formControlName="thresholdHours"]')!;
    expect(hours.value).toBe('12');
    hours.focus();
    for (const draft of ['', '2', '24']) {
      enterHours(hours, draft);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(hours.value).toBe(draft);
      expect(hours.disabled).toBe(false);
      expect(document.activeElement).toBe(hours);
      expect(hours.hasAttribute('aria-invalid')).toBe(false);
      expect(accountUpdate).not.toHaveBeenCalled();
    }
    expect(fixture.componentInstance.editor.hasUnsavedChanges()).toBe(true);

    hours.blur();
    await fixture.whenStable();
    expect(account().weatherGapSettings).toEqual({ enabled: true, thresholdHours: 24 });
    expect(accountUpdate).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.editor.hasUnsavedChanges()).toBe(false);
  });

  it('validates on Enter in place and retains the last saved threshold when turned off', async () => {
    const { account, accountUpdate } = configureDataValidationSettingsTest();
    TestBed.configureTestingModule({ declarations: [AccountSettingsDataValidationComponent], imports: [DataValidationSettingsPanelComponent] });
    const fixture = TestBed.createComponent(AccountSettingsDataValidationComponent);
    fixture.detectChanges();
    const panel: HTMLFormElement = fixture.nativeElement.querySelector('form[aria-labelledby="weatherGap-setting-title"]');
    const hours = panel.querySelector<HTMLInputElement>('[formControlName="thresholdHours"]')!;
    const toggle = panel.querySelector<HTMLInputElement>('[formControlName="enabled"]')!;
    const stalenessToggle: HTMLInputElement = fixture.nativeElement.querySelector('form[aria-labelledby="staleness-setting-title"] [formControlName="enabled"]');
    expect(stalenessToggle.labels?.[0].textContent?.trim()).toBe('Enable staleness alerts');
    expect(toggle.labels?.[0].textContent?.trim()).toBe('Enable weather gap alerts');
    const hint = panel.querySelector('#weather-gap-threshold-hint');
    const submit = () => hours.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    enterHours(hours, '1.5');
    expect(submit()).toBe(false);
    fixture.detectChanges();
    expect(hours.getAttribute('aria-invalid')).toBe('true');
    expect(panel.querySelector('#weather-gap-threshold-hint')).toBe(hint);
    expect(panel.querySelector('[role="alert"]')).toBeNull();
    expect(accountUpdate).not.toHaveBeenCalled();

    enterHours(hours, '36');
    submit();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(hours.hasAttribute('aria-invalid')).toBe(false);
    expect(account().weatherGapSettings).toEqual({ enabled: true, thresholdHours: 36 });
    toggle.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(panel.querySelector('[formControlName="thresholdHours"]')).toBeNull();
    expect(account().weatherGapSettings).toEqual({ enabled: false, thresholdHours: 36 });
  });

  function enterHours(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  it('autosaves a labeled expected-range control without affecting staleness or adding inheritance', async () => {
    const { account, accountUpdate } = configureDataValidationSettingsTest();
    TestBed.configureTestingModule({ declarations: [AccountSettingsDataValidationComponent], imports: [DataValidationSettingsPanelComponent] });
    const fixture = TestBed.createComponent(AccountSettingsDataValidationComponent);
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('form[aria-labelledby="expectedRange-setting-title"] input[formControlName="enabled"]');
    expect(input.closest('label')?.textContent).toContain('Warn about unusual usage, cost, or predictor values');
    expect(input.disabled).toBe(false);
    input.click();
    await fixture.componentInstance.editor.save('expectedRange');
    fixture.detectChanges();
    expect(account().expectedRangeSettings).toEqual({ enabled: false });
    expect(account().dataStalenessSettings?.enabled).toBe(true);
    expect(accountUpdate).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Saved');
    expect(fixture.nativeElement.textContent).not.toContain('Use Company Setting');
  });
});
