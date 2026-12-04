import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { vi } from 'vitest';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { WeatherReadingMonthEditorComponent } from './weather-reading-month-editor.component';

describe('Weather month draft controls in Chromium', () => {
  it('charts the flagged predictor and lets users choose recalculated values on a narrow screen', async () => {
    await page.viewport(390, 800);
    const load = vi.fn();
    const fixture = TestBed.configureTestingModule({
      imports: [WeatherReadingMonthEditorComponent],
      providers: [
        { provide: AccountWorkspaceStore, useValue: { account: () => undefined, selectedFacility: () => undefined } },
        { provide: HourlyWeatherDataService, useValue: { load } }
      ]
    }).createComponent(WeatherReadingMonthEditorComponent);
    fixture.componentRef.setInput('mode', 'edit');
    fixture.componentRef.setInput('columns', [column('heating', 'Heating'), column('humidity', 'Humidity')]);
    fixture.componentRef.setInput('row', {
      year: 2026, month: 2, cells: [
        { predictorGuid: 'heating', reading: { amount: 12 } },
        { predictorGuid: 'humidity', weatherWarning: true, reading: { amount: 50, weatherOverride: true } }
      ]
    });
    fixture.componentRef.setInput('calculatedMonth', '2026-02');
    fixture.componentRef.setInput('calculatedValues', [
      { predictorGuid: 'heating', amount: 18, weatherDataWarning: false },
      { predictorGuid: 'humidity', amount: 45, weatherDataWarning: true }
    ]);
    fixture.componentRef.setInput('hourlyReadings', [
      { time: new Date(2026, 1, 1), dry_bulb_temp: 55, humidity: 45 },
      { time: new Date(2026, 1, 4), dry_bulb_temp: 61, humidity: 46 }
    ]);
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const root = document.createElement('main'); root.className = 'v1-root'; document.body.append(root); root.append(fixture.nativeElement);
    try {
      fixture.detectChanges(); await fixture.whenStable();
      const dialog = page.getByRole('dialog', { name: 'Edit weather month' });
      await expect.element(dialog.getByRole('heading', { name: 'Current hourly weather source data' })).toBeVisible();
      const chart = dialog.getByRole('img', { name: /Relative humidity readings over time for Humidity/ });
      await expect.element(chart).toBeInTheDocument();
      await expect.poll(() => chart.element().querySelector('canvas')).not.toBeNull();
      await expect.element(dialog.getByRole('list', { name: 'Periods with missing weather data' })).toBeVisible();
      await dialog.getByLabelText('Weather predictor to chart').selectOptions('heating');
      await expect.element(dialog.getByRole('img', { name: /Dry bulb temperature readings over time for Heating/ })).toBeInTheDocument();
      const panel = root.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
      expect(load).not.toHaveBeenCalled();

      const update = dialog.getByRole('button', { name: 'Use updated value for Heating' });
      await expect.element(update).toHaveAccessibleDescription('Saved: 12 days Current calculation: 18 days');
      await update.click();
      await expect.element(dialog.getByRole('spinbutton', { name: /Heating/ })).toHaveValue(18);
      await dialog.getByRole('button', { name: 'Save month' }).click();
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({ values: [
        expect.objectContaining({ predictorGuid: 'heating', amount: 18, calculated: true }),
        expect.objectContaining({ predictorGuid: 'humidity', amount: 50, calculated: false })
      ] }));
    } finally { fixture.destroy(); root.remove(); await page.viewport(1100, 850); }
  });

  it('preserves a manual value and focus as source values and column order refresh', async () => {
    await page.viewport(1100, 850);
    const fixture = TestBed.configureTestingModule({ imports: [WeatherReadingMonthEditorComponent] }).createComponent(WeatherReadingMonthEditorComponent);
    fixture.componentRef.setInput('contextKey', 'account-a/facility-a/station-a');
    fixture.componentRef.setInput('sessionKey', 'add-month-1');
    fixture.componentRef.setInput('columns', [column('heating', 'Heating'), column('humidity', 'Humidity')]);
    const root = document.createElement('main'); root.className = 'v1-root'; document.body.append(root); root.append(fixture.nativeElement);
    try {
      fixture.detectChanges(); await fixture.whenStable();
      fixture.componentInstance.setMonth('2026-02');
      fixture.componentRef.setInput('calculatedMonth', '2026-02');
      fixture.componentRef.setInput('calculatedValues', [
        { predictorGuid: 'heating', amount: 12, weatherDataWarning: false },
        { predictorGuid: 'humidity', amount: 50, weatherDataWarning: false }
      ]);
      fixture.detectChanges();
      const input = root.querySelector<HTMLInputElement>('input[type="number"]')!;
      const override = root.querySelector<HTMLButtonElement>('.weather-month-editor__override')!;
      expect(input.disabled).toBe(true);
      override.click(); fixture.detectChanges();
      input.value = '42'; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus();
      fixture.componentRef.setInput('columns', [column('humidity', 'Humidity renamed'), column('heating', 'Heating')]);
      fixture.componentRef.setInput('calculatedValues', [
        { predictorGuid: 'heating', amount: 18, weatherDataWarning: false },
        { predictorGuid: 'humidity', amount: 55, weatherDataWarning: true }
      ]);
      fixture.detectChanges();
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe('42');
      expect(fixture.componentInstance.values()).toEqual({ heating: '42', humidity: '55' });
      await userEvent.keyboard('{Tab}'); expect(document.activeElement).toBe(override);
      await page.viewport(390, 800); fixture.detectChanges();
      const panel = root.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    } finally { fixture.destroy(); root.remove(); await page.viewport(1100, 850); }
  });
});

function column(guid: string, name: string) {
  return {
    predictor: { guid, name, weatherDataType: guid === 'humidity' ? 'relativeHumidity' : 'HDD', weatherStationId: 'station-a' },
    typeLabel: name, unit: guid === 'humidity' ? '%' : 'days'
  };
}
