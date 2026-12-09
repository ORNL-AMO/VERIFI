import { TestBed } from '@angular/core/testing';
import { textContrast } from '@app/v1/shared/inventory/inventory-browser-test.helpers';
import { page, userEvent } from 'vitest/browser';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { FacilityPredictorsWorkspaceService } from '../../facility-predictors-workspace.service';
import { inventoryWorkspace } from '../../inventory/predictor-inventory.testing';
import { PredictorWeatherWorkflowService } from '../../predictor-weather-workflow.service';
import { WeatherPredictorActionsService } from '../../weather-predictor-actions.service';
import { WeatherPredictorWorkbenchContextService } from '../weather-predictor-workbench-context.service';
import { WeatherPredictorReadingsComponent } from './weather-predictor-readings.component';

describe('Update Weather Readings slideout in Chromium', () => {
  it('contains keyboard focus at a narrow viewport and restores it on Escape', async () => {
    await page.viewport(390, 800);
    const workspace = inventoryWorkspace();
    const [group] = workspace.weatherStationGroups();
    const previewStationGroup = vi.fn();
    TestBed.configureTestingModule({
      imports: [WeatherPredictorReadingsComponent],
      providers: [
        { provide: FacilityPredictorsWorkspaceService, useValue: workspace },
        { provide: WeatherPredictorWorkbenchContextService, useValue: {
          group: () => group,
          groupKey: () => group.routeKey,
          predictors: () => group.predictors,
          readings: () => workspace.predictorReadings().filter(reading => reading.predictorId === group.predictors[0].guid)
        } },
        { provide: WeatherPredictorActionsService, useValue: {} },
        { provide: PredictorWeatherWorkflowService, useValue: {
          busy: () => false, state: () => ({ status: 'idle', message: '' }), reset: vi.fn(), previewStationGroup
        } },
        { provide: UnsavedChangesService, useValue: { register: () => () => undefined, protectBeforeUnload: () => () => undefined } }
      ]
    });
    const fixture = TestBed.createComponent(WeatherPredictorReadingsComponent);
    const root = document.createElement('main');
    root.className = 'v1-root v1-theme-dark v1-palette-blueprint';
    root.append(fixture.nativeElement);
    document.body.append(root);
    try {
      fixture.detectChanges();
      const opener = page.getByRole('button', { name: 'Update Weather Readings' });
      expect(textContrast(opener.element() as HTMLButtonElement)).toBeGreaterThanOrEqual(4.5);
      (opener.element() as HTMLButtonElement).focus();
      await userEvent.keyboard('{Enter}');
      fixture.detectChanges();
      const panel = page.getByRole('dialog', { name: 'Update Weather Readings' });
      const startMonth = panel.getByLabelText('Start month');
      await expect.element(startMonth).toHaveFocus();
      expect(panel.element().getBoundingClientRect().width).toBeLessThanOrEqual(390);
      const endMonth = panel.getByLabelText('End month').element() as HTMLInputElement;
      const setLatest = panel.getByRole('button', { name: 'Set latest' }).element();
      const shortcutBounds = setLatest.getBoundingClientRect();
      expect(shortcutBounds.left).toBeGreaterThan(endMonth.labels![0].getBoundingClientRect().right);
      expect(shortcutBounds.bottom).toBeLessThanOrEqual(endMonth.getBoundingClientRect().top);
      expect(getComputedStyle(setLatest).textDecorationLine).toBe('underline');

      (panel.getByRole('button', { name: 'Review updates' }).element() as HTMLButtonElement).focus();
      await userEvent.keyboard('{Tab}');
      await expect.element(panel.getByRole('button', { name: 'Close panel' })).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      fixture.detectChanges();
      await expect.element(panel).not.toBeInTheDocument();
      await expect.element(opener).toHaveFocus();
      expect(previewStationGroup).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      root.remove();
      await page.viewport(1100, 850);
    }
  });
});
