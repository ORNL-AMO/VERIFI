import { TestBed } from '@angular/core/testing';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import { page, userEvent } from 'vitest/browser';
import { weatherUpdateRangeForm } from '../../models/weather-readings-update.models';
import { WeatherReadingsUpdateSlideoutComponent } from './weather-readings-update-slideout.component';

describe('Weather update selection cards in Chromium', () => {
  it('keeps the checkbox in the top-left corner in both keyboard-selectable steps', async () => {
    await page.viewport(390, 800);
    const fixture = TestBed.createComponent(WeatherReadingsUpdateSlideoutComponent);
    fixture.componentRef.setInput('canAct', true);
    fixture.componentRef.setInput('rangeForm', weatherUpdateRangeForm());
    fixture.componentRef.setInput('rangeLabel', '');
    fixture.componentRef.setInput('facilities', [{ guid: 'plant', name: 'Plant A', stations: [{
      key: 'plant-airport', facilityGuid: 'plant', facilityName: 'Plant A', stationId: 'airport', stationName: 'Airport station'
    }] }]);
    const root = document.createElement('main');
    root.className = 'v1-root v1-theme-dark v1-palette-blueprint';
    root.append(fixture.nativeElement);
    document.body.append(root);
    try {
      fixture.detectChanges();
      const panel = page.getByRole('dialog', { name: 'Update Weather Readings' });
      const facility = panel.getByRole('button', { name: /Plant A/ });
      expectTopLeftCheckbox(facility.element());
      await expect.element(facility).toHaveAttribute('aria-pressed', 'true');
      expectCheckmarkContrast(facility.element());

      await panel.getByRole('button', { name: 'Continue to stations' }).click();
      fixture.detectChanges();
      const station = panel.getByRole('button', { name: /Airport station/ });
      expectTopLeftCheckbox(station.element());
      await expect.element(station).toHaveAttribute('aria-pressed', 'false');
      (station.element() as HTMLButtonElement).focus();
      await userEvent.keyboard(' ');
      fixture.detectChanges();
      await expect.element(station).toHaveAttribute('aria-pressed', 'true');
      expectTopLeftCheckbox(station.element());
      expectCheckmarkContrast(station.element());

      fixture.componentRef.setInput('summary', { added: 1, updated: 0, removed: 0, warningMonths: 0 });
      fixture.detectChanges();
      const confirm = panel.getByRole('button', { name: 'Confirm update' }).element() as HTMLButtonElement;
      expect(textContrast(confirm)).toBeGreaterThanOrEqual(4.5);
    } finally {
      fixture.destroy();
      root.remove();
      await page.viewport(1100, 850);
    }
  });
});

function expectCheckmarkContrast(card: Element): void {
  const checkbox = card.querySelector<HTMLElement>('.weather-update-choice__checkbox')!;
  const icon = checkbox.querySelector<HTMLElement>('app-ui-icon')!;
  expect(textContrast(icon, checkbox)).toBeGreaterThanOrEqual(3);
}

function expectTopLeftCheckbox(card: Element): void {
  const bounds = card.getBoundingClientRect();
  const checkbox = card.querySelector('.weather-update-choice__checkbox')!.getBoundingClientRect();
  expect(checkbox.width).toBeGreaterThan(0);
  expect(checkbox.left).toBeGreaterThan(bounds.left);
  expect(checkbox.right).toBeLessThan(bounds.left + bounds.width / 2);
  expect(checkbox.top).toBeGreaterThan(bounds.top);
  expect(checkbox.bottom).toBeLessThan(bounds.top + bounds.height / 2);
}
