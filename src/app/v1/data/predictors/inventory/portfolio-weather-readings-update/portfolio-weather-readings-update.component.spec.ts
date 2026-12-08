import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountWorkspaceService } from '@data/account-workspace/account-workspace.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { PredictorCommandHandler, WeatherReadingRefreshChanges } from '@data/account-workspace/handlers/predictor-command-handler.service';
import { IdbFacility } from '@data/models/idbModels/facility';
import { HourlyWeatherDataService } from '@platform/weather/hourly-weather-data.service';
import { HourlyWeatherDataRequest } from '@platform/weather/hourly-weather-data.models';
import { inventoryPredictor, inventoryReading } from '../predictor-inventory.testing';
import { PortfolioWeatherReadingsUpdateComponent } from './portfolio-weather-readings-update.component';

const hour = { time: new Date(2025, 0, 1, 1), humidity: 50, dry_bulb_temp: 42 };

describe('Portfolio weather readings update', () => {
  it('selects and clears every card on each selection step and shows the matching checkbox state', () => {
    const { root, click } = setup();
    const expectSelection = (selected: readonly boolean[]): void => {
      const cards = [...root.querySelectorAll('button.weather-update-choice')];
      expect(cards.map(card => card.getAttribute('aria-pressed') === 'true')).toEqual(selected);
      expect(cards.map(card => !!card.querySelector('.weather-update-choice__checkbox app-ui-icon'))).toEqual(selected);
    };

    expectSelection([false, false]);
    click('Plant A');
    expectSelection([true, false]);
    click('Select All');
    expectSelection([true, true]);
    click('Clear All');
    expectSelection([false, false]);

    click('Select All');
    click('Continue to stations');
    expectSelection([false, false, false]);
    expect([...root.querySelectorAll('button.weather-update-choice')].map(card => card.textContent?.trim()))
      .toEqual(['Shared Airport', 'North Airport', 'Shared Airport']);
    click('Shared Airport', 0);
    click('Select All');
    expectSelection([true, true, true]);
    click('Clear All');
    expectSelection([false, false, false]);
    click('Select All');
    click('Continue to dates');
    expect(root.textContent).toContain('3 stations selected');
  });

  it('reviews selected stations across facilities and saves their in-range changes with one command', async () => {
    const { root, click, fixture, refresh, load, execute, readings } = setup();
    click('Plant A');
    click('Plant B');
    click('Continue to stations');
    expect(root.textContent).toContain('Select weather stations');
    click('Shared Airport', 0);
    click('Shared Airport', 1);
    click('Continue to dates');
    expect(root.textContent).toContain('Readings outside these dates are kept');
    setJanuary(root, fixture.detectChanges.bind(fixture));
    click('Review updates');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Review calculated changes');
    });
    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith({ stationId: 'shared', range: { start: { year: 2025, month: 1 }, end: { year: 2025, month: 1 } } });
    const table = root.querySelector('table')!;
    expect(table.textContent).toContain('Plant A');
    expect(table.textContent).toContain('Plant B');
    expect([...table.querySelectorAll('small')].map(label => label.textContent?.trim())).toEqual(['Plant A', 'Plant B']);
    expect(table.textContent).not.toContain('North Airport');
    expect(execute).not.toHaveBeenCalled();

    click('Confirm update');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Weather readings updated.');
    });
    expect(execute).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledExactlyOnceWith([
      { predictor: expect.objectContaining({ guid: 'p1' }), add: [], update: [
        { previous: readings[0], reading: expect.objectContaining({ guid: readings[0].guid, month: 1, amount: 50 }) }
      ] },
      { predictor: expect.objectContaining({ guid: 'p4' }), add: [], update: [] },
      { predictor: expect.objectContaining({ guid: 'p2' }), add: [expect.objectContaining({ predictorId: 'p2', facilityId: 'plant-b', year: 2025, month: 1, amount: 42 })], update: [] }
    ], 'account');
    expect(root.querySelector('table')).not.toBeNull();
  });

  it('keeps confirmations unavailable when any selected station fails to load', async () => {
    const { root, click, fixture, load, execute } = setup();
    load.mockImplementation(request => request.stationId === 'other'
      ? throwError(() => new Error('Source unavailable')) : of([hour]));
    click('Plant A');
    click('Plant B');
    click('Continue to stations');
    click('Shared Airport', 0);
    click('North Airport');
    click('Continue to dates');
    setJanuary(root, fixture.detectChanges.bind(fixture));
    click('Review updates');

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('Source unavailable');
    });
    expect(root.textContent).toContain('Choose a date range');
    expect(root.textContent).not.toContain('Confirm update');
    expect(execute).not.toHaveBeenCalled();
  });

  it('can dismiss a preview while hourly data is still loading and cancels the request on teardown', () => {
    const { root, click, fixture, load, execute } = setup();
    const cancelRequest = vi.fn();
    const closed = vi.fn();
    load.mockReturnValue(new Observable(() => cancelRequest));
    fixture.componentInstance.closed.subscribe(closed);
    click('Plant A');
    click('Continue to stations');
    click('Shared Airport');
    click('Continue to dates');
    setJanuary(root, fixture.detectChanges.bind(fixture));
    click('Review updates');
    expect(load).toHaveBeenCalledOnce();

    click('Cancel');
    expect(closed).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(cancelRequest).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
  });

  it('shows a committed update when publication fails and does not offer to save again', async () => {
    const { root, click, fixture, refresh, execute, recover } = setup();
    execute.mockImplementationOnce(async (_request, persist) => {
      await persist();
      throw new Error('Could not publish');
    });
    recover.mockRejectedValueOnce(new Error('Could not refresh'));
    click('Plant A');
    click('Continue to stations');
    click('Shared Airport');
    click('Continue to dates');
    setJanuary(root, fixture.detectChanges.bind(fixture));
    click('Review updates');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Confirm update');
    });
    click('Confirm update');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Weather readings were saved, but the dashboard could not refresh.');
    });
    expect(root.textContent).not.toContain('Confirm update');
    expect(recover).toHaveBeenCalledExactlyOnceWith('account');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('rehydrates the reviewed account after a stale transaction so a new review uses current readings', async () => {
    const { root, click, fixture, refresh, recover, readings, readingStore } = setup();
    refresh.mockRejectedValueOnce(new WorkspaceWriteError('stale-workspace', 'Weather readings changed after review.'));
    const changedReading = { ...readings[0], amount: 22 };
    recover.mockImplementationOnce(async () => { readingStore.set([changedReading, ...readings.slice(1)]); });
    click('Plant A');
    click('Continue to stations');
    click('Shared Airport');
    click('Continue to dates');
    setJanuary(root, fixture.detectChanges.bind(fixture));
    click('Review updates');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Confirm update');
    });
    click('Confirm update');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Weather readings changed after review.');
    });
    expect(recover).toHaveBeenCalledExactlyOnceWith('account', true);

    click('Review updates');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Confirm update');
    });
    click('Confirm update');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Weather readings updated.');
    });
    expect(refresh.mock.calls[1][0][0].update[0].previous).toEqual(changedReading);
  });
});

function setup() {
  const predictors = [
    inventoryPredictor('p1', { facilityId: 'plant-a', predictorType: 'Weather', weatherStationId: 'shared', weatherStationName: 'Shared Airport', weatherDataType: 'relativeHumidity' }),
    inventoryPredictor('p2', { facilityId: 'plant-b', predictorType: 'Weather', weatherStationId: 'shared', weatherStationName: 'Shared Airport', weatherDataType: 'dryBulbTemp' }),
    inventoryPredictor('p3', { facilityId: 'plant-b', predictorType: 'Weather', weatherStationId: 'other', weatherStationName: 'North Airport', weatherDataType: 'relativeHumidity' }),
    inventoryPredictor('p4', { facilityId: 'plant-a', predictorType: 'Weather', weatherStationId: 'shared', weatherStationName: 'Shared Airport', weatherDataType: 'relativeHumidity' })
  ];
  const readings = [
    inventoryReading('p1', { facilityId: 'plant-a' }),
    inventoryReading('p2', { facilityId: 'plant-b', year: 2024, month: 12 }),
    inventoryReading('p3', { facilityId: 'plant-b' }),
    inventoryReading('p4', { facilityId: 'plant-a', weatherOverride: true })
  ];
  const readingStore = signal(readings);
  const facilities = [{ guid: 'plant-a', name: 'Plant A', accountId: 'account' }, { guid: 'plant-b', name: 'Plant B', accountId: 'account' }] as IdbFacility[];
  const refresh = vi.fn(async (_batch: readonly WeatherReadingRefreshChanges[], _account: string) => undefined);
  const load = vi.fn((_request: HourlyWeatherDataRequest) => of([hour]));
  const execute = vi.fn(async (_request: unknown, persist: () => Promise<boolean>) => ({ value: await persist() }));
  const recover = vi.fn(async (_account: string, _hydrateWhenCurrent?: boolean): Promise<void> => {});
  TestBed.configureTestingModule({
    imports: [PortfolioWeatherReadingsUpdateComponent],
    providers: [
      { provide: AccountWorkspaceStore, useValue: {
        account: signal({ guid: 'account' }), selectedFacility: signal(undefined), facilities: signal(facilities),
        predictors: signal(predictors), predictorData: readingStore, revision: signal(1), canWrite: signal(true), hasPending: signal(false)
      } },
      { provide: HourlyWeatherDataService, useValue: { load } },
      { provide: AccountWorkspaceService, useValue: {} },
      { provide: WorkspaceCommandBoundary, useValue: { execute, recoverCommittedPublication: recover } },
      { provide: PredictorCommandHandler, useValue: { refreshWeatherReadings: refresh } }
    ]
  });
  const fixture = TestBed.createComponent(PortfolioWeatherReadingsUpdateComponent);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const click = (text: string, index = 0): void => {
    const matches = [...root.querySelectorAll('button')].filter(button => button.textContent?.trim().startsWith(text));
    expect(matches[index]?.disabled).toBe(false);
    matches[index].click();
    fixture.detectChanges();
  };
  return { fixture, root, refresh, execute, recover, load, click, readings, readingStore };
}

function setJanuary(root: HTMLElement, render: () => void): void {
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="month"]')) {
    input.value = '2025-01';
    input.dispatchEvent(new Event('input'));
  }
  render();
}
