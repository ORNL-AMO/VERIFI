import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { presentFinding } from '@app/v1/status/status.catalog';
import { makeFinding } from '@app/v1/status/status.models';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { FacilityPredictorsWorkspaceService } from '../../facility-predictors-workspace.service';
import { StandardPredictorActionsService } from '../../standard-predictor-actions.service';
import { PredictorWeatherWorkflowService } from '../../predictor-weather-workflow.service';
import { PredictorWorkbenchContextService } from '../predictor-workbench-context.service';
import { PredictorReadingEditorComponent } from './predictor-reading-editor/predictor-reading-editor.component';
import { PredictorWorkbenchReadingsComponent } from './predictor-workbench-readings.component';

describe('PredictorWorkbenchReadingsComponent', () => {
  it('limits automatic predictor gap fills to historical gaps through closure', async () => {
    const fill = vi.fn(async () => []);
    const fixture = createFixture({}, { fillMissingPredictorMonths: fill }, {}, '2026-06');
    fixture.selectedReadings.set([2, 4, 10].map(month => ({ year: 2026, month, amount: 1 })));

    fixture.componentInstance.requestFillMissing();
    await fixture.componentInstance.confirmPendingAction();

    expect(fill).toHaveBeenCalledExactlyOnceWith('predictor-a', [3, 5, 6].map(month => expect.objectContaining({ year: 2026, month })));
  });

  it('does not move focus into the readings region during initialization', async () => {
    const focusTarget = document.createElement('button');
    document.body.appendChild(focusTarget);
    focusTarget.focus();

    const fixture = createFixture();
    try {
      await fixture.whenStable();
      expect(document.activeElement).toBe(focusTarget);
    } finally {
      fixture.destroy();
      focusTarget.remove();
    }
  });

  it('renders the empty state and opens an add-reading editor', () => {
    const fixture = createFixture();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.textContent).toContain('No readings found for Production.');
    Array.from(root.querySelectorAll('button'))
      .find(button => button.textContent?.includes('Add Reading'))?.click();
    fixture.detectChanges();

    expect(root.textContent).toContain('Add predictor reading');
    expect(fixture.componentInstance.editorPanel()?.mode).toBe('add');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('saves through workspace actions and closes the editor', async () => {
    const addPredictorReading = vi.fn(async (value: any) => ({ ...value, id: 10 }));
    const fixture = createFixture({}, { addPredictorReading });
    fixture.componentInstance.openAddReading();
    const reading = fixture.componentInstance.editorPanel()!.reading;
    reading.amount = 12;

    await fixture.componentInstance.saveReading({ reading, addAnother: false });

    expect(addPredictorReading).toHaveBeenCalledWith(reading);
    expect(fixture.componentInstance.editorPanel()).toBeUndefined();
    expect(fixture.componentInstance.actionStatus()).toBe('Predictor reading saved.');
  });

  it('keeps failed reading changes open for correction or retry', async () => {
    const fixture = createFixture({}, { addPredictorReading: vi.fn(async () => { throw new Error('save failed'); }) });
    fixture.componentInstance.openAddReading();
    const reading = fixture.componentInstance.editorPanel()!.reading;
    reading.amount = 12;

    await fixture.componentInstance.saveReading({ reading, addAnother: false });

    expect(fixture.componentInstance.editorPanel()).toBeDefined();
    expect(fixture.componentInstance.actionError()).toBe('save failed');
  });

  it('keeps the editor open on the following month after Save and Add Another', async () => {
    const fixture = createFixture();
    fixture.componentInstance.openAddReading();
    const first = fixture.componentInstance.editorPanel()!.reading;
    first.amount = 12;

    await fixture.componentInstance.saveReading({ reading: first, addAnother: true });

    const next = fixture.componentInstance.editorPanel();
    expect(next?.mode).toBe('add');
    expect(next?.reading.guid).not.toBe(first.guid);
    expect(next!.reading.year * 12 + next!.reading.month).toBe(first.year * 12 + first.month + 1);
  });

  it('reports dirty editor state to the route guard contract', () => {
    const fixture = createFixture();
    fixture.componentInstance.openAddReading();
    fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(PredictorReadingEditorComponent)).componentInstance as PredictorReadingEditorComponent;
    editor.form?.controls.notes.setValue('Changed');

    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    expect(fixture.componentInstance.dirty()).toBe(true);
    editor.form?.controls.notes.setValue('');
    expect(fixture.componentInstance.dirty()).toBe(false);
  });

  it('requires discard confirmation before closing or replacing a dirty reading', () => {
    const fixture = createFixture();
    fixture.componentInstance.openAddReading(); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(PredictorReadingEditorComponent)).componentInstance as PredictorReadingEditorComponent;
    editor.form!.controls.notes.setValue('Keep this draft');
    const panel = fixture.componentInstance.editorPanel();
    const changes = TestBed.inject(UnsavedChangesService);
    vi.mocked(changes.confirmDiscard).mockReturnValue(false);
    fixture.componentInstance.openAddReading();
    fixture.componentInstance.requestCloseEditor();
    expect(fixture.componentInstance.editorPanel()).toBe(panel);
    vi.mocked(changes.confirmDiscard).mockReturnValue(true);
    fixture.componentInstance.requestCloseEditor();
    expect(fixture.componentInstance.editorPanel()).toBeUndefined();
  });

  it('preserves the reading editor through a committed record refresh', () => {
    const fixture = createFixture();
    const source = { id: 20, guid: 'reading-a', accountId: 'account-a', facilityId: 'facility-a', predictorId: 'predictor-a',
      year: 2026, month: 1, amount: 12, notes: '', weatherDataWarning: false, weatherOverride: false,
      createdDate: new Date('2026-01-01'), modifiedDate: new Date('2026-01-01') };
    fixture.selectedReadings.set([source]); fixture.detectChanges();
    fixture.componentInstance.openEditReading(source); fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(PredictorReadingEditorComponent)).componentInstance as PredictorReadingEditorComponent;
    editor.form!.controls.notes.setValue('Local note');
    fixture.selectedReadings.set([{ ...source, amount: 22 }]); fixture.detectChanges();
    expect(editor.form!.getRawValue()).toMatchObject({ amount: 22, notes: 'Local note' });
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('rejects a stale or wrong editor save request', async () => {
    const addPredictorReading = vi.fn();
    const fixture = createFixture({}, { addPredictorReading });
    fixture.componentInstance.openAddReading();
    const reading = fixture.componentInstance.editorPanel()!.reading;
    await fixture.componentInstance.saveReading({ reading: { ...reading, guid: 'another', amount: 12 }, addAnother: false });
    expect(addPredictorReading).not.toHaveBeenCalled();
    expect(fixture.componentInstance.editorPanel()).toBeDefined();
    expect(fixture.componentInstance.actionError()).toContain('no longer matches');
  });

  it('discards active Predictor warnings through workspace status', async () => {
    const warning = presentFinding(makeFinding(
      'predictor.weather.warning',
      'warning',
      'quality',
      { kind: 'predictor', guid: 'predictor-a', name: 'Production', accountGuid: 'account-a', facilityGuid: 'facility-a' },
      { count: 1 }
    ));
    const qualityWarning = presentFinding(makeFinding(
      'predictor.quality.outlier',
      'warning',
      'quality',
      warning.entity,
      { count: 1, periods: ['2026-01'] }
    ));
    const discardWarning = vi.fn(async () => true);
    const fixture = createFixture({}, {}, {
      predictorFindings: vi.fn(() => [warning, qualityWarning]),
      discardWarning
    });

    expect(fixture.nativeElement.textContent).not.toContain('Review predictor outliers');
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[aria-label="Discard Review weather data"]')?.click();
    await fixture.whenStable();

    expect(discardWarning).toHaveBeenCalledWith(warning);
  });
});

function createFixture(
  predictorOverrides: Record<string, unknown> = {},
  actionOverrides: Record<string, unknown> = {},
  statusOverrides: Record<string, unknown> = {},
  closureMonth?: string
) {
  const predictor = {
    id: 1, guid: 'predictor-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Production',
    unit: 'tons', predictorType: 'Standard', canBeNegative: false, ...predictorOverrides
  } as any;
  const selectedReadings = signal<any[]>([]);
  const selectedPredictor = signal(predictor);
  TestBed.configureTestingModule({
    imports: [PredictorWorkbenchReadingsComponent],
    providers: [
      { provide: FacilityPredictorsWorkspaceService, useValue: {
        account: signal({ guid: 'account-a' }), facility: signal({ guid: 'facility-a', closureMonth }),
        canWrite: signal(true), hasPending: signal(false),
        isLoading: signal(false), defaultWeatherRange: signal(undefined)
      } },
      {
        provide: PredictorWorkbenchContextService,
        useValue: {
          predictor: selectedPredictor,
          predictorGuid: signal(predictor.guid),
          readings: selectedReadings,
          findings: signal(
            typeof statusOverrides['predictorFindings'] === 'function'
              ? statusOverrides['predictorFindings']()
              : []
          )
        }
      },
      { provide: PredictorWeatherWorkflowService, useValue: {
        state: signal({ status: 'idle', message: '' }), busy: signal(false), reset: vi.fn(), cancel: vi.fn(),
        previewMaintenance: vi.fn(), previewRestore: vi.fn(), commitMaintenance: vi.fn()
      } },
      { provide: WorkspaceStatusService, useValue: {
        state: signal('ready'), predictorFindings: vi.fn(() => []), warningActionError: signal(undefined),
        canManageWarnings: signal(true), discardWarning: vi.fn(async () => true), ...statusOverrides
      } },
      { provide: StandardPredictorActionsService, useValue: {
        addPredictorReading: vi.fn(async (value: any) => ({ ...value, id: 10 })),
        updatePredictorReading: vi.fn(async (value: any) => value), deletePredictorReading: vi.fn(),
        deletePredictorReadings: vi.fn(), fillMissingPredictorMonths: vi.fn(async () => []), ...actionOverrides
      } },
      { provide: UnsavedChangesService, useValue: { register: vi.fn(() => vi.fn()), protectBeforeUnload: vi.fn(() => vi.fn()), confirmDiscard: vi.fn(() => true) } },
      { provide: ModalPortalService, useValue: { show: vi.fn(), hide: vi.fn() } }
    ]
  });
  const fixture = TestBed.createComponent(PredictorWorkbenchReadingsComponent);
  fixture.detectChanges();
  return Object.assign(fixture, { selectedPredictor, selectedReadings });
}
