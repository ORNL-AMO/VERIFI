import { Component, EventEmitter, Input, Output, WritableSignal, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { IdbPredictor } from '@data/models/idbModels/predictor';
import { WeatherMonth } from '@platform/weather/hourly-weather-data.models';
import { CopyTableService } from '@shared/helper-services/copy-table.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { presentFindings } from '@app/v1/status/status.catalog';
import { makeFinding } from '@app/v1/status/status.models';
import { FacilityPredictorsWorkspaceService } from '../../facility-predictors-workspace.service';
import { WeatherPredictorActionsService } from '../../weather-predictor-actions.service';
import { PredictorWeatherWorkflowService } from '../../predictor-weather-workflow.service';
import { WeatherPredictorReadingsComponent } from './weather-predictor-readings.component';
import { WeatherPredictorWorkbenchContextService } from '../weather-predictor-workbench-context.service';
import { WeatherSourceReadingsSlideoutComponent } from '../../shared/weather-source-readings/weather-source-readings-slideout.component';
import { WeatherReadingMonthEditorComponent } from './weather-reading-month-editor/weather-reading-month-editor.component';

describe('WeatherPredictorReadingsComponent', () => {
  it('tracks range and child pristine events reactively without value edits or weather work', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const component = fixture.componentInstance;
    const rangeChanges = vi.fn(); component.rangeForm.valueChanges.subscribe(rangeChanges);
    component.rangeForm.markAsDirty(); expect(component.rangeDirty()).toBe(true); expect(component.hasDraftChanges()).toBe(true);
    component.rangeForm.markAsPristine(); expect(component.rangeDirty()).toBe(false); expect(component.hasDraftChanges()).toBe(false);
    component.openEdit(component.matrix().rows[0]); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(WeatherReadingMonthEditorComponent)).componentInstance as WeatherReadingMonthEditorComponent;
    editor.form.markAsDirty(); expect(component.hasDraftChanges()).toBe(true);
    editor.form.markAsPristine(); expect(component.hasDraftChanges()).toBe(false);
    expect(rangeChanges).not.toHaveBeenCalled();
    expect(TestBed.inject(PredictorWeatherWorkflowService).previewStationGroup).not.toHaveBeenCalled();
    expect(TestBed.inject(WeatherPredictorActionsService).applyWeatherStationMonth).not.toHaveBeenCalled();
  });

  it('renders dynamic predictor columns with status icons beside their values', () => {
    const predictors = [
      { guid: 'hdd', name: 'HDD 55', predictorType: 'Weather', weatherDataType: 'HDD', accountId: 'a', facilityId: 'f' },
      { guid: 'humidity', name: 'Humidity', predictorType: 'Weather', weatherDataType: 'relativeHumidity', accountId: 'a', facilityId: 'f' }
    ];
    const fixture = setup(predictors, [{
      id: 1, guid: 'reading', predictorId: 'hdd', accountId: 'a', facilityId: 'f',
      year: 2026, month: 1, amount: 12, weatherDataWarning: true, weatherOverride: false
    }]);

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('HDD 55');
    expect(text).toContain('Humidity');
    expect(text).toContain('12');
    expect(text).toContain('—');
    expect(fixture.nativeElement.querySelector('[title="Missing weather data"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[title="Missing predictor record"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('thead th')).toHaveLength(4);
    expect(text).not.toContain('Station data');
    expect(text).not.toContain('Monthly weather readings');
    expect(text).not.toContain('Each row saves every included predictor');
  });

  it('lists grouped reading checks and explains the tab attention total', () => {
    const predictors = [
      { guid: 'hdd', name: 'HDD 55', predictorType: 'Weather', weatherDataType: 'HDD' },
      { guid: 'humidity', name: 'Humidity', predictorType: 'Weather', weatherDataType: 'relativeHumidity' }
    ];
    const entity = (predictor: any) => ({
      kind: 'predictor' as const, guid: predictor.guid, name: predictor.name,
      accountGuid: 'account-a', facilityGuid: 'facility-a'
    });
    const findings = presentFindings(predictors.flatMap(predictor => [
      makeFinding('predictor.weather.warning', 'warning', 'quality', entity(predictor)),
      makeFinding('predictor.currency.stale', 'warning', 'currency', entity(predictor), {
        latestPeriod: '2025-12', thresholdMonths: 3
      })
    ]));

    const fixture = setup(predictors, [], vi.fn(), findings);
    const status = fixture.nativeElement.querySelector('.weather-readings__status') as HTMLElement;

    expect(status.textContent).toContain('4 checks across 2 predictors');
    expect(status.textContent).toContain('Update stale predictor data');
    expect(status.textContent).toContain('Review weather data');
    expect(status.textContent).toContain('2 predictors: HDD 55, Humidity');
    expect(status.querySelectorAll('li')).toHaveLength(2);
  });

  it('paginates monthly readings in one-, two-, and three-year page sizes', () => {
    const predictors = [weatherPredictor()];
    const readings = weatherReadings(30);
    const fixture = setup(predictors, readings);
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelectorAll('tbody tr')).toHaveLength(12);
    expect(root.querySelector('app-pagination')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('app-pagination button[aria-label="Next page"]')!.click(); fixture.detectChanges();
    expect(fixture.componentInstance.currentPage()).toBe(2);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(12);

    const pageSize = root.querySelector<HTMLSelectElement>('.weather-readings__control select')!;
    expect(Array.from(pageSize.options).map(option => option.textContent?.trim())).toEqual(['12', '24', '36']);
    pageSize.value = pageSize.options[1].value;
    pageSize.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.componentInstance.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(24);
    expect(root.querySelector('app-pagination')).not.toBeNull();
  });

  it('filters the table to months that need attention and resets pagination', () => {
    const readings = weatherReadings(14).map((reading, index) => ({
      ...reading,
      weatherDataWarning: index === 1 || index === 12
    }));
    const fixture = setup([weatherPredictor()], readings);
    const root = fixture.nativeElement as HTMLElement;
    fixture.componentInstance.setCurrentPage(2);
    const filter = root.querySelectorAll<HTMLSelectElement>('.weather-readings__control select')[1];

    filter.value = 'attention';
    filter.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.componentInstance.currentPage()).toBe(1);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(root.querySelectorAll('.weather-readings__source-warning')).toHaveLength(2);
    expect(root.querySelector('app-pagination')).toBeNull();
  });

  it('copies the displayed table without the row action column', () => {
    vi.useFakeTimers();
    try {
      const copyTable = vi.fn();
      const fixture = setup([weatherPredictor()], [weatherReading(1)], copyTable);
      const root = fixture.nativeElement as HTMLElement;
      const copyButton = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
        .find(button => button.textContent?.includes('Copy Table'))!;

      copyButton.click();
      fixture.detectChanges();
      expect(root.querySelector('.weather-readings__actions')).toBeNull();

      vi.advanceTimersByTime(200);
      expect(copyTable).toHaveBeenCalledOnce();
      expect((copyTable.mock.calls[0][0] as { nativeElement: HTMLTableElement }).nativeElement.tagName).toBe('TABLE');
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads one station response for the calculated values and chart when adding or editing a month', async () => {
    const predictors = [weatherPredictor()];
    const values = [{ predictorGuid: 'hdd', amount: 18, weatherDataWarning: true }];
    const hourlyReadings = [{ time: new Date(2025, 1, 1), dry_bulb_temp: 42 }];
    const calculateStationMonth = vi.fn().mockResolvedValue({ values, hourlyReadings });
    const fixture = setup(predictors, [weatherReading(1)], vi.fn(), [], { calculateStationMonth });
    const component = fixture.componentInstance;

    component.openEdit(component.matrix().rows[0]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(calculateStationMonth).toHaveBeenNthCalledWith(1, predictors, { year: 2025, month: 1 });
    const editor = () => fixture.debugElement.query(By.directive(WeatherReadingMonthEditorComponent)).componentInstance as WeatherReadingMonthEditorComponent;
    expect(editor().values()['hdd']).toBe('1');
    expect(editor().dirty()).toBe(false);
    expect(editor().hourlyReadings).toBe(hourlyReadings);

    component.openAdd();
    fixture.detectChanges();
    editor().setMonth('2025-02');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(calculateStationMonth).toHaveBeenNthCalledWith(2, predictors, { year: 2025, month: 2 });
    expect(editor().values()['hdd']).toBe('18');
    expect(editor().hourlyReadings).toBe(hourlyReadings);
    expect(calculateStationMonth).toHaveBeenCalledTimes(2);
  });

  it('opens a source-reading chart slideout from an incomplete-data warning', () => {
    const predictor = weatherPredictor();
    const fixture = setup([predictor], [{
      ...weatherReading(1), weatherDataWarning: true
    }]);
    const root = fixture.nativeElement as HTMLElement;
    const warning = root.querySelector<HTMLButtonElement>('[aria-label="View missing weather data for HDD 55 in Jan 2025"]')!;

    warning.click();
    fixture.detectChanges();

    const slideout = fixture.debugElement.query(By.directive(WeatherSourceReadingsSlideoutStubComponent));
    expect(slideout).not.toBeNull();
    expect(slideout.componentInstance.predictor).toBe(predictor);
    expect(slideout.componentInstance.month).toEqual({ year: 2025, month: 1 });

    slideout.componentInstance.closed.emit();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-weather-source-readings-slideout')).toBeNull();
  });

  it('opens and cancels month deletion through the modal portal', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const modalPortal = TestBed.inject(ModalPortalService) as any;
    const row = fixture.componentInstance.matrix().rows[0];

    fixture.componentInstance.requestDelete(row);

    expect(fixture.componentInstance.deleteRow()).toBe(row);
    expect(modalPortal.show).toHaveBeenCalledOnce();

    fixture.componentInstance.cancelDelete();

    expect(fixture.componentInstance.deleteRow()).toBeUndefined();
    expect(modalPortal.hide).toHaveBeenCalledOnce();
  });

  it('opens a slideout with the stored range and discards draft dates on cancel', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(2), weatherReading(5)]);
    const root = fixture.nativeElement as HTMLElement;
    const action = root.querySelector<HTMLButtonElement>('.weather-readings__update-button')!;

    expect(action.textContent).toContain('Update Weather Readings');
    expect(root.querySelector('input[type="month"]')).toBeNull();
    action.click();
    fixture.detectChanges();
    const panel = root.querySelector<HTMLElement>('[role="dialog"]')!;
    const inputs = panel.querySelectorAll<HTMLInputElement>('input[type="month"]');
    expect(inputs[0].value).toBe('2025-02');
    expect(inputs[1].value).toBe('2025-05');

    inputs[1].value = '2025-01';
    inputs[1].dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(panel.textContent).toContain('The end month must be on or after the start month.');
    expect(slideoutButton(panel, 'Review updates').disabled).toBe(true);
    slideoutButton(panel, 'Cancel').click();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);

    action.click();
    fixture.detectChanges();
    expect(root.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="month"]')[1].value).toBe('2025-05');
    expect(TestBed.inject(PredictorWeatherWorkflowService).previewStationGroup).not.toHaveBeenCalled();
  });

  it('disables the update action when the workspace is read-only', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(2), weatherReading(5)], vi.fn(), [], {}, {
      canWrite: false
    });
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLButtonElement>('.weather-readings__update-button')?.disabled).toBe(true);
    fixture.componentInstance.openRangeUpdate();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('sets only the end month to the previous calendar month across a year boundary', () => {
    vi.setSystemTime(new Date(2026, 0, 15));
    try {
      const fixture = setup([weatherPredictor()], [weatherReading(2), weatherReading(5)]);
      fixture.componentInstance.openRangeUpdate();
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const panel = root.querySelector<HTMLElement>('[role="dialog"]')!;
      const [startMonth, endMonth] = panel.querySelectorAll<HTMLInputElement>('input[type="month"]');

      slideoutButton(panel, 'Set latest').click();
      fixture.detectChanges();

      expect(startMonth.value).toBe('2025-02');
      expect(endMonth.value).toBe('2025-12');
      const workflow = TestBed.inject(PredictorWeatherWorkflowService);
      expect(workflow.previewStationGroup).not.toHaveBeenCalled();
      expect(workflow.commitStationGroup).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reviews and commits a date-range reading update for the station', async () => {
    const preview = {
      workspaceRevision: 1,
      station: { ID: 'station-a', name: 'Station A' },
      range: { start: { year: 2025, month: 1 }, end: { year: 2025, month: 3 } },
      addPredictors: [], updatePredictors: [], deletePredictors: [],
      addReadings: [{}, {}], updateReadings: [{}], deleteReadings: [{}], facilityAnalyses: [], warningMonths: []
    };
    const previewStationGroup = vi.fn(async () => preview);
    const commitStationGroup = vi.fn(async () => {
      (context.readings as WritableSignal<unknown[]>).set([weatherReading(1), weatherReading(3)]);
      (workspace.revision as WritableSignal<number>).set(2);
    });
    const fixture = setup([weatherPredictor()], [weatherReading(1)], vi.fn(), [], {
      previewStationGroup, commitStationGroup
    });
    const component = fixture.componentInstance;
    const context = TestBed.inject(WeatherPredictorWorkbenchContextService);
    const workspace = TestBed.inject(FacilityPredictorsWorkspaceService);
    const root = fixture.nativeElement as HTMLElement;

    root.querySelector<HTMLButtonElement>('.weather-readings__update-button')!.click();
    fixture.detectChanges();
    const panel = root.querySelector<HTMLElement>('[role="dialog"]')!;
    const endMonth = panel.querySelectorAll<HTMLInputElement>('input[type="month"]')[1];
    endMonth.value = '2025-03';
    endMonth.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    slideoutButton(panel, 'Review updates').click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(previewStationGroup).toHaveBeenCalledWith(expect.objectContaining({
      sourceGroupKey: 'station:A',
      station: expect.objectContaining({ ID: 'station-a' }),
      range: { start: { year: 2025, month: 1 }, end: { year: 2025, month: 3 } },
      definitions: [expect.objectContaining({ predictorGuid: 'hdd', weatherDataType: 'HDD' })]
    }), [expect.objectContaining({ guid: 'hdd' })], [expect.objectContaining({ guid: 'reading-1' })]);
    expect(panel.querySelector('dl')?.textContent).toContain('Readings added2');
    expect(panel.textContent).toContain('Readings outside the selected range will be permanently removed.');
    expect(commitStationGroup).not.toHaveBeenCalled();
    expect(root.querySelector('[role="dialog"]')).toBe(panel);

    slideoutButton(panel, 'Confirm update').click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(commitStationGroup).toHaveBeenCalledWith(preview);
    expect(panel.textContent).toContain('Weather readings updated.');
    expect(panel.querySelector('dl')?.textContent).toContain('Readings added2');
    expect(component.rangeDirty()).toBe(false);
    slideoutButton(panel, 'Done').click();
    fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('allows future end months and explains how their zero readings are handled', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    fixture.componentInstance.openRangeUpdate();
    fixture.componentInstance.setEndMonth(relativeMonthInput(2));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('future months will be saved as 0');
    expect(fixture.componentInstance.canUpdateRange()).toBe(true);
  });

  it('merges independent saved range endpoints while keeping view preferences outside draft dirtiness', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const component = fixture.componentInstance;
    component.setPageSize('24'); component.setRowFilter('attention');
    expect(component.rangeDirty()).toBe(false);
    component.setEndMonth('2025-03');
    const context = TestBed.inject(WeatherPredictorWorkbenchContextService);
    (context.readings as WritableSignal<any[]>).set([{ ...weatherReading(12), year: 2024 }, weatherReading(1)]);
    fixture.detectChanges();
    expect(component.startMonth()).toBe('2024-12');
    expect(component.endMonth()).toBe('2025-03');
    expect(component.rangeConflicts()).toHaveLength(0);
    expect(component.rangeDirty()).toBe(true);
    expect(component.pageSize()).toBe(24);
    expect(TestBed.inject(PredictorWeatherWorkflowService).previewStationGroup).not.toHaveBeenCalled();
  });

  it('reviews conflicting range endpoints and invalidates reviewed updates on committed revisions', async () => {
    const preview = { workspaceRevision: 1, station: {}, addPredictors: [], updatePredictors: [], deletePredictors: [],
      addReadings: [], updateReadings: [], deleteReadings: [], warningMonths: [] };
    const fixture = setup([weatherPredictor()], [weatherReading(1)], vi.fn(), [], { previewStationGroup: vi.fn(async () => preview) });
    const component = fixture.componentInstance;
    component.openRangeUpdate();
    component.setEndMonth('2025-03');
    const context = TestBed.inject(WeatherPredictorWorkbenchContextService);
    (context.readings as WritableSignal<any[]>).set([weatherReading(1), weatherReading(5)]); fixture.detectChanges();
    expect(component.rangeConflicts()).toHaveLength(1);
    component.resolveRangeConflicts({ [component.rangeConflicts()[0].id]: 'local' }); fixture.detectChanges();
    expect(component.endMonth()).toBe('2025-03');
    await component.reviewRangeUpdate();
    expect(component.rangePreview()).toBe(preview);
    (TestBed.inject(FacilityPredictorsWorkspaceService).revision as WritableSignal<number>).set(2); fixture.detectChanges();
    expect(component.rangePreview()).toBeUndefined(); expect(component.rangeDirty()).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="dialog"]').textContent).toContain('Saved weather data changed.');
  });

  it('continues merging untouched saved range endpoints while another endpoint remains conflicted', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const component = fixture.componentInstance; component.setEndMonth('2025-03');
    const readings = TestBed.inject(WeatherPredictorWorkbenchContextService).readings as WritableSignal<any[]>;
    readings.set([{ ...weatherReading(12), year: 2024 }, weatherReading(5)]); fixture.detectChanges();
    expect(component.rangeConflicts()).toHaveLength(1);
    readings.set([{ ...weatherReading(11), year: 2024 }, weatherReading(5)]); fixture.detectChanges();
    expect(component.rangeConflicts()).toHaveLength(1);
    expect(component.startMonth()).toBe('2024-11'); expect(component.endMonth()).toBe('2025-03');
    component.resolveRangeConflicts({ [component.rangeConflicts()[0].id]: 'local' });
    expect(component.startMonth()).toBe('2024-11'); expect(component.endMonth()).toBe('2025-03');
  });

  it('asks before replacing a dirty month editor with the bulk update slideout', () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const component = fixture.componentInstance;
    component.openEdit(component.matrix().rows[0]); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(WeatherReadingMonthEditorComponent)).componentInstance as WeatherReadingMonthEditorComponent;
    editor.toggleOverride('hdd'); editor.setValue('hdd', '99');
    component.openRangeUpdate();
    expect(component.pendingReplacement()?.kind).toBe('range'); expect(component.rangeUpdateOpen()).toBe(false);
    component.cancelEditorReplacement(); expect(editor.values()['hdd']).toBe('99');
    component.openRangeUpdate(); component.confirmEditorReplacement(); fixture.detectChanges();
    expect(component.editor()).toBeUndefined();
    expect(fixture.nativeElement.querySelector('[role="dialog"]').textContent).toContain('Update Weather Readings');
    expect(TestBed.inject(PredictorWeatherWorkflowService).previewStationGroup).not.toHaveBeenCalled();
  });

  it('ignores late calculations when committed predictor definitions change', async () => {
    let complete!: (result: Awaited<ReturnType<PredictorWeatherWorkflowService['calculateStationMonth']>>) => void;
    const fixture = setup([weatherPredictor()], [], vi.fn(), [], {
      calculateStationMonth: vi.fn(() => new Promise(resolve => { complete = resolve; }))
    });
    const component = fixture.componentInstance; component.openAdd();
    const pending = component.calculateMonth({ year: 2026, month: 2 });
    const context = TestBed.inject(WeatherPredictorWorkbenchContextService);
    (context.predictors as WritableSignal<any[]>).set([{ ...weatherPredictor(), heatingBaseTemperature: 70 }]); fixture.detectChanges();
    complete({
      values: [{ predictorGuid: 'hdd', amount: 100, weatherDataWarning: false }],
      hourlyReadings: [{ time: new Date(2026, 1, 1), dry_bulb_temp: 45 }]
    }); await pending;
    expect(component.calculatedValues()).toEqual([]); expect(component.calculating()).toBe(false);
    expect(component.hourlyReadings()).toBeUndefined();
  });

  it('lets users leave an untouched editor while its chart is loading and discards the late source response', async () => {
    let complete!: (result: Awaited<ReturnType<PredictorWeatherWorkflowService['calculateStationMonth']>>) => void;
    const load = new Promise<Awaited<ReturnType<PredictorWeatherWorkflowService['calculateStationMonth']>>>(resolve => { complete = resolve; });
    const fixture = setup([weatherPredictor()], [weatherReading(1)], vi.fn(), [], {
      calculateStationMonth: vi.fn(() => load)
    });
    const component = fixture.componentInstance;
    component.openEdit(component.matrix().rows[0]); fixture.detectChanges();
    expect(component.calculating()).toBe(true);
    expect(component.isNavigationBlocked()).toBe(false);
    component.requestCloseEditor();
    component.openAdd();
    complete({
      values: [{ predictorGuid: 'hdd', amount: 100, weatherDataWarning: true }],
      hourlyReadings: [{ time: new Date(2025, 0, 1), dry_bulb_temp: 50 }]
    });
    await load;
    expect(component.editor()?.mode).toBe('add');
    expect(component.hourlyReadings()).toBeUndefined();
  });

  it('retains an externally removed month draft and prevents save from recreating it', async () => {
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    const component = fixture.componentInstance; component.openEdit(component.matrix().rows[0]); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(WeatherReadingMonthEditorComponent)).componentInstance as WeatherReadingMonthEditorComponent;
    editor.toggleOverride('hdd'); editor.setValue('hdd', '99');
    (TestBed.inject(WeatherPredictorWorkbenchContextService).readings as WritableSignal<any[]>).set([]); fixture.detectChanges();
    expect(component.editorUnavailable()).toBe(true); expect(editor.values()['hdd']).toBe('99');
    await component.saveMonth({ year: 2025, month: 1, values: [{ predictorGuid: 'hdd', amount: 99 }] });
    expect(TestBed.inject(WeatherPredictorActionsService).applyWeatherStationMonth).not.toHaveBeenCalled();
  });

  it('resets old-owner save state and ignores a late month commit completion', async () => {
    let complete!: () => void;
    const fixture = setup([weatherPredictor()], [weatherReading(1)]);
    vi.mocked(TestBed.inject(WeatherPredictorActionsService).applyWeatherStationMonth)
      .mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const component = fixture.componentInstance; component.openEdit(component.matrix().rows[0]); fixture.detectChanges();
    const pending = component.saveMonth({ year: 2025, month: 1, values: [{ predictorGuid: 'hdd', amount: 99 }] });
    expect(component.saving()).toBe(true);
    (TestBed.inject(FacilityPredictorsWorkspaceService).facility as WritableSignal<any>).set({ guid: 'other-facility' }); fixture.detectChanges();
    expect(component.saving()).toBe(false); expect(component.canAct()).toBe(true); expect(component.editor()).toBeUndefined();
    complete(); await pending;
    expect(component.saving()).toBe(false); expect(component.canAct()).toBe(true);
  });
});

function setup(
  predictors: any[],
  readings: any[],
  copyTable = vi.fn(),
  statusFindings: any[] = [],
  workflowOverrides: Record<string, unknown> = {},
  workspaceOverrides: { canWrite?: boolean; hasPending?: boolean } = {}
) {
  const group = signal({
    routeKey: 'station:A', stationId: 'station-a', stationName: 'Station A', predictors, statusFindings
  });
  TestBed.configureTestingModule({
    imports: [WeatherPredictorReadingsComponent],
    providers: [
      { provide: FacilityPredictorsWorkspaceService, useValue: {
        account: signal({ guid: 'a' }), facility: signal({ guid: 'f' }),
        canWrite: signal(workspaceOverrides.canWrite ?? true),
        hasPending: signal(workspaceOverrides.hasPending ?? false),
        revision: signal(1),
        defaultWeatherRange: signal({ start: { year: 2025, month: 1 }, end: { year: 2025, month: 12 } })
      } },
      {
        provide: WeatherPredictorWorkbenchContextService,
        useValue: {
          group, groupKey: computed(() => group()?.routeKey ?? 'station:A'), predictors: signal(predictors), readings: signal(readings),
          creating: signal(false), notFound: signal(false)
        }
      },
      { provide: WeatherPredictorActionsService, useValue: { applyWeatherStationMonth: vi.fn() } },
      { provide: PredictorWeatherWorkflowService, useValue: {
        calculateStationMonth: vi.fn(), previewStationGroup: vi.fn(), commitStationGroup: vi.fn(),
        cancel: vi.fn(), reset: vi.fn(), busy: signal(false), state: signal({ status: 'idle', message: '' }),
        ...workflowOverrides
      } },
      { provide: UnsavedChangesService, useValue: { register: vi.fn(() => vi.fn()), protectBeforeUnload: vi.fn(() => vi.fn()), confirmDiscard: vi.fn() } },
      { provide: ModalPortalService, useValue: { show: vi.fn(), hide: vi.fn() } },
      { provide: CopyTableService, useValue: { copyTable } }
    ]
  });
  TestBed.overrideComponent(WeatherPredictorReadingsComponent, {
    remove: { imports: [WeatherSourceReadingsSlideoutComponent] },
    add: { imports: [WeatherSourceReadingsSlideoutStubComponent] }
  });
  TestBed.overrideComponent(WeatherReadingMonthEditorComponent, {
    remove: { imports: [WeatherSourceReadingsSlideoutComponent] },
    add: { imports: [WeatherSourceReadingsSlideoutStubComponent] }
  });
  const fixture = TestBed.createComponent(WeatherPredictorReadingsComponent);
  fixture.detectChanges();
  return fixture;
}

@Component({
  selector: 'app-weather-source-readings-slideout',
  template: '',
  standalone: true
})
class WeatherSourceReadingsSlideoutStubComponent {
  @Input({ required: true }) predictor!: IdbPredictor;
  @Input({ required: true }) month!: WeatherMonth;
  @Input({ required: true }) monthLabel = '';
  @Input() embedded = false;
  @Input() hourlyReadings?: readonly { time: Date }[];
  @Output() readonly closed = new EventEmitter<void>();
}

function weatherPredictor() {
  return { guid: 'hdd', name: 'HDD 55', predictorType: 'Weather', weatherDataType: 'HDD', accountId: 'a', facilityId: 'f' };
}

function slideoutButton(panel: HTMLElement, label: string): HTMLButtonElement {
  return Array.from(panel.querySelectorAll('button')).find(button => button.textContent?.trim() === label)!;
}

function weatherReading(month: number) {
  return {
    id: month, guid: `reading-${month}`, predictorId: 'hdd', accountId: 'a', facilityId: 'f',
    year: 2025, month, amount: month, weatherDataWarning: false, weatherOverride: false
  };
}

function weatherReadings(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...weatherReading(index % 12 + 1),
    id: index + 1,
    guid: `reading-${index + 1}`,
    year: 2024 + Math.floor(index / 12)
  }));
}

function relativeMonthInput(offset: number): string {
  const date = new Date();
  date.setDate(1);
  date.setMonth(date.getMonth() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
