import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { DataValidationSettingsEditor } from '../data-validation-settings-editor.service';
import { configureDataValidationSettingsTest } from '../data-validation-settings.testing';
import { DataValidationSettingsPanelComponent } from './data-validation-settings-panel.component';

describe('Data Validation company inheritance', () => {
  it('portals the confirmation and changes only the confirmed group', async () => {
    const { account, facility, facilityUpdate } = configureDataValidationSettingsTest();
    account.set({ ...account(), expectedRangeSettings: { enabled: false } });
    facility.set({ ...facility(), expectedRangeSettings: { enabled: true, useAccountSettings: false } });
    const portal = { show: vi.fn(), hide: vi.fn() };
    TestBed.configureTestingModule({ imports: [DataValidationSettingsPanelComponent], providers: [{ provide: ModalPortalService, useValue: portal }] });
    const editor = TestBed.inject(DataValidationSettingsEditor);
    editor.initialize(true);
    const fixture = TestBed.createComponent(DataValidationSettingsPanelComponent);
    fixture.componentRef.setInput('editor', editor);
    fixture.componentRef.setInput('facilityContext', true);
    fixture.detectChanges();
    const range: HTMLFormElement = fixture.nativeElement.querySelector('form[aria-labelledby="expectedRange-setting-title"]');
    const button = range.querySelector('button')!;
    expect(button.textContent).toContain('Use Company Setting');
    button.click();
    expect(portal.show).toHaveBeenCalledTimes(1);
    expect(facilityUpdate).not.toHaveBeenCalled();
    fixture.componentInstance.cancelAccountUpdateConfirm();
    expect(facilityUpdate).not.toHaveBeenCalled();
    button.click();
    fixture.componentInstance.confirmAccountSettingsUpdate();
    await editor.save('expectedRange');
    fixture.detectChanges();
    expect(range.querySelector('[formControlName="enabled"]')).toBeNull();
    expect(range.textContent).toContain('Alerts off');
    expect(facility().expectedRangeSettings).toEqual({ enabled: false, useAccountSettings: true });
    expect(facility().dataStalenessSettings).toEqual({ enabled: true, thresholdMonths: 3, useAccountSettings: true });
    expect(portal.hide).toHaveBeenCalledTimes(2);
  });

  it('shows a readable save error and retries the same edit through the panel', async () => {
    const { account, accountUpdate } = configureDataValidationSettingsTest();
    accountUpdate.mockRejectedValueOnce(new Error('Storage write failed'));
    TestBed.configureTestingModule({ imports: [DataValidationSettingsPanelComponent] });
    const editor = TestBed.inject(DataValidationSettingsEditor);
    editor.initialize(false);
    TestBed.tick();
    const fixture = TestBed.createComponent(DataValidationSettingsPanelComponent);
    fixture.componentRef.setInput('editor', editor);
    fixture.detectChanges();

    editor.expectedRangeForm.controls.enabled.setValue(false);
    await editor.save('expectedRange');
    expect(editor.saveState()).toBe('error');
    fixture.detectChanges();
    const error = fixture.nativeElement.querySelector('.data-validation-settings__save-feedback');
    expect(error.getAttribute('role')).toBe('status');
    expect(error.querySelector('strong').textContent).toBe('Settings couldn’t be saved');
    expect(error.querySelector('p').textContent).toBe(editor.saveError());

    const retry: HTMLButtonElement = error.querySelector('button');
    expect(retry.textContent?.trim()).toBe('Try again');
    retry.click();
    await vi.waitFor(() => expect(editor.saveState()).toBe('saved'));
    expect(account().expectedRangeSettings).toEqual({ enabled: false });
  });

  it.each([true, false, undefined])('edits effective single-facility values with stored inheritance %s and no writes on entry', async inherit => {
    const { account, facility, execute, compoundUpdate } = configureDataValidationSettingsTest();
    account.set({ ...account(), isSingleFacilityCompany: true, dataStalenessSettings: { enabled: true, thresholdMonths: 6 }, expectedRangeSettings: { enabled: false } });
    facility.set({ ...facility(), dataStalenessSettings: { enabled: true, thresholdMonths: 12, useAccountSettings: inherit }, expectedRangeSettings: { enabled: true, useAccountSettings: inherit } });
    const before = structuredClone(facility());
    TestBed.configureTestingModule({ imports: [DataValidationSettingsPanelComponent] });
    const editor = TestBed.inject(DataValidationSettingsEditor); editor.initialize(true);
    const fixture = TestBed.createComponent(DataValidationSettingsPanelComponent);
    fixture.componentRef.setInput('editor', editor); fixture.componentRef.setInput('facilityContext', true); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.data-validation-settings__company')).toBeNull();
    expect(editor.stalenessForm.controls.thresholdMonths.enabled).toBe(true);
    expect(editor.stalenessForm.controls.thresholdMonths.value).toBe(inherit ? 6 : 12);
    expect(editor.expectedRangeForm.controls.enabled.enabled).toBe(true);
    expect(execute).not.toHaveBeenCalled(); expect(facility()).toEqual(before);
    editor.stalenessForm.controls.thresholdMonths.setValue(3); await editor.save('staleness');
    expect(compoundUpdate).toHaveBeenCalledWith(account(), facility(), { group: 'staleness', settings: { enabled: true, thresholdMonths: 3, useAccountSettings: inherit ?? true } }, 'account-a');
  });

});
