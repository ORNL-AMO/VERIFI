import { TemplatePortal } from '@angular/cdk/portal';
import { Component, ElementRef, Injector, TemplateRef, ViewChild, ViewContainerRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import type { CanDeactivateFn } from '@angular/router';
import { FinancialForm } from '@shared/settings-forms/settings-form.models';
import { IdbFacility } from '@data/models/idbModels/facility';
import { FacilityClosureCommandHandler, FacilityClosureTarget } from '@data/account-workspace/handlers/facility-closure-command-handler.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { facilityClosureMonthIndex, isFacilityClosureMonth, readingMonthIndex } from '@shared/facility-closure';
import { Months } from '@shared/form-data/months';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { FacilitySettingsDetailBase } from '../facility-settings-detail.base';

interface ClosureEditor {
  readonly target: FacilityClosureTarget;
  readonly mode: 'date' | 'clear';
}

@Component({
  selector: 'app-facility-settings-financial',
  templateUrl: './facility-settings-financial.component.html',
  styleUrl: './facility-settings-financial.component.css',
  standalone: false
})
export class FacilitySettingsFinancialComponent extends FacilitySettingsDetailBase {
  private readonly settingsForms = inject(SettingsFormService);
  private readonly modalPortal = inject(ModalPortalService);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly closureHandler = inject(FacilityClosureCommandHandler);
  private readonly unsavedChanges = inject(UnsavedChangesService);
  private readonly asOfDate = inject(WorkspaceStatusService).asOfDate;
  private readonly injector = inject(Injector);
  private reportingFacilityGuid?: string;
  private readonly closureAction = viewChild<ElementRef<HTMLButtonElement>>('closureAction');
  private readonly clearClosureAction = viewChild<ElementRef<HTMLButtonElement>>('clearClosureAction');
  private readonly closureMonthInput = viewChild<ElementRef<HTMLInputElement>>('closureMonthInput');
  private readonly cancelClosureAction = viewChild<ElementRef<HTMLButtonElement>>('cancelClosureAction');
  private readonly saveClosureAction = viewChild<ElementRef<HTMLButtonElement>>('saveClosureAction');

  readonly months = Months;
  readonly financialDiffer = computed(() => {
    const account = this.account();
    const facility = this.facility();
    return !!account && !!facility && this.settingsForms.areAccountAndFacilityFinancialReportingDifferent(account, facility);
  });
  form: FinancialForm;
  showAccountUpdateConfirm = false;
  readonly closureMonth = computed(() => {
    const month = this.facility()?.closureMonth;
    return isFacilityClosureMonth(month) ? month : undefined;
  });
  readonly closureScheduled = computed(() => {
    const closure = facilityClosureMonthIndex(this.closureMonth());
    const today = this.asOfDate();
    return closure !== undefined && closure > today.getFullYear() * 12 + today.getMonth();
  });
  readonly latestDataMonth = computed(() => {
    let latest = -1;
    for (const reading of this.workspace.facilityMeterData()) {
      const month = readingMonthIndex(reading);
      if (month > latest) latest = month;
    }
    if (latest < 0) return undefined;
    const year = String(Math.floor(latest / 12)).padStart(4, '0');
    const month = String(latest % 12 + 1).padStart(2, '0');
    return `${year}-${month}-01T00:00:00Z`;
  });
  readonly closureForm = new FormGroup({
    month: new FormControl<string | null>(null, {
      validators: control => isFacilityClosureMonth(control.value ?? undefined) ? null : { closureMonth: true }
    })
  });
  readonly closureEditor = signal<ClosureEditor | undefined>(undefined);
  readonly closureSaving = signal(false);
  readonly closureSaveError = signal('');
  readonly closureRefreshReason = signal<'committed' | 'stale' | undefined>(undefined);
  readonly closureMessage = signal('');
  private readonly unregisterClosureDraft = this.unsavedChanges.register(
    () => this.hasClosureDraft(),
    () => this.dismissClosureEditor(),
    () => this.closureSaving()
  );
  private readonly unregisterClosurePreflight = this.unsavedChanges.registerNavigationPreflight(async () => this.canLeaveClosureEditor());

  @ViewChild('accountUpdateConfirmModal') private readonly accountUpdateConfirmModal!: TemplateRef<unknown>;

  constructor() {
    super();
    effect(() => {
      const facility = this.facility();
      const closureEditor = untracked(this.closureEditor);
      if (closureEditor && facility?.guid !== closureEditor.target.guid) this.dismissClosureEditor();
      if (facility?.guid !== this.reportingFacilityGuid) this.closureMessage.set('');
      this.reportingFacilityGuid = facility?.guid;
      if (!facility || !this.shouldRefreshSettingsForm(facility.guid)) {
        return;
      }
      this.buildForm(facility);
    });
    effect(() => {
      this.applyFormAvailability(this.canWrite());
      this.setControlEnabled(this.closureForm.controls.month, this.canWrite() && !this.closureSaving() && !this.closureRefreshReason());
    });
  }

  override ngOnDestroy(): void {
    super.ngOnDestroy();
    this.unregisterClosureDraft();
    this.unregisterClosurePreflight();
    this.modalPortal.hide();
  }

  async saveFinancial(): Promise<void> {
    if (!this.form) {
      return;
    }
    this.applyFormAvailability(this.canWrite());
    await this.saveFacility(
      'Saving facility financial reporting',
      'financial',
      facility => this.settingsForms.updateFacilityFromFiscalForm(this.form, facility)
    );
  }

  openAccountUpdateConfirm(): void {
    if (!this.account() || !this.facility() || !this.financialDiffer() || !this.canWrite()) {
      return;
    }
    this.showAccountUpdateConfirm = true;
    this.saveError = '';
    this.modalPortal.show(new TemplatePortal(this.accountUpdateConfirmModal, this.viewContainerRef));
  }

  cancelAccountUpdateConfirm(): void {
    this.showAccountUpdateConfirm = false;
    this.modalPortal.hide();
  }

  async confirmAccountSettingsUpdate(): Promise<void> {
    const account = this.account();
    if (!account || !this.form) {
      return;
    }
    this.showAccountUpdateConfirm = false;
    this.modalPortal.hide();
    this.settingsForms.setAccountFinancialReporting(this.form, account);
    this.applyFormAvailability(this.canWrite());
    await this.saveFinancial();
  }

  openClosureEditor(mode: ClosureEditor['mode']): void {
    const facility = this.facility();
    const savedMonth = this.closureMonth();
    if (!facility || !this.canWrite() || this.closureSaving() || (mode === 'clear' && !savedMonth)) return;

    const { id, guid, accountId, closureMonth } = facility;
    this.closureForm.reset({ month: savedMonth ?? null }, { emitEvent: false });
    this.closureSaveError.set('');
    this.closureRefreshReason.set(undefined);
    this.closureMessage.set('');
    this.closureEditor.set({ target: { id, guid, accountId, closureMonth }, mode });
    this.focusNext(mode === 'clear' ? this.cancelClosureAction : this.closureMonthInput);
  }

  cancelClosureEditor(): void {
    if (this.closureSaving()) return;
    const mode = this.closureEditor()?.mode;
    this.dismissClosureEditor();
    this.restoreClosureFocus(mode);
  }

  canLeaveClosureEditor(): boolean {
    if (this.closureSaving()) return false;
    if (!this.hasClosureDraft()) return true;
    if (this.closureRefreshReason()) {
      this.focusNext(this.saveClosureAction);
    } else {
      this.closureSaveError.set('Save or cancel the closing month before leaving Reporting.');
      this.focusNext(this.closureMonthInput);
    }
    return false;
  }

  async saveClosure(): Promise<void> {
    const editor = this.closureEditor();
    if (!editor || this.closureSaving()) return;
    if (this.facility()?.guid !== editor.target.guid || this.account()?.guid !== editor.target.accountId) return;
    const refreshReason = this.closureRefreshReason();
    const month = editor.mode === 'clear' ? undefined : this.closureForm.controls.month.value ?? undefined;
    if (!refreshReason && (!this.canWrite() || (editor.mode === 'date' && !isFacilityClosureMonth(month)))) return;
    if (!refreshReason && month === editor.target.closureMonth) {
      this.cancelClosureEditor();
      return;
    }

    this.closureSaving.set(true);
    this.closureSaveError.set('');
    try {
      if (!refreshReason) {
        await this.commandBoundary.execute<IdbFacility>({
          entityKind: 'facility',
          entityGuid: editor.target.guid,
          changeKind: 'update',
          label: 'Saving facility closing month',
          notification: { suppressSuccessToast: true },
          publication: {
            mode: 'patch',
            buildPatch: facility => ({ collections: [{ collection: 'facilities', upsert: [facility] }] })
          }
        }, () => this.closureHandler.update(editor.target, month, editor.target.accountId));
      } else {
        await this.commandBoundary.recoverCommittedPublication(editor.target.accountId, refreshReason === 'stale');
      }
      if (this.closureEditor() === editor) {
        this.dismissClosureEditor();
        this.closureMessage.set(refreshReason === 'stale' ? 'Facility status refreshed.' : month ? 'Closing month saved.' : 'Closing month cleared.');
        this.restoreClosureFocus(editor.mode);
      }
    } catch (error) {
      if (this.closureEditor() !== editor) return;
      if (refreshReason) {
        this.closureSaveError.set('The settings could not be refreshed. Please try again.');
      } else if (error instanceof WorkspaceWriteError && error.persistenceCommitted) {
        this.closureRefreshReason.set('committed');
        this.closureSaveError.set('The closing month was saved. Refresh the settings to see the change.');
      } else if (error instanceof WorkspaceWriteError && error.code === 'stale-workspace') {
        this.closureRefreshReason.set('stale');
        this.closureSaveError.set('The facility or its closing month changed. Refresh the settings to review it.');
      } else {
        this.closureSaveError.set(editor.mode === 'clear' ? 'The closing month could not be cleared. Please try again.'
          : 'The closing month could not be saved. Please try again.');
      }
      this.focusNext(this.saveClosureAction);
    } finally {
      this.closureSaving.set(false);
    }
  }

  private dismissClosureEditor(): void {
    this.closureEditor.set(undefined);
    this.closureSaveError.set('');
    this.closureRefreshReason.set(undefined);
  }

  private hasClosureDraft(): boolean {
    const editor = this.closureEditor();
    return editor?.mode === 'date' && this.closureForm.dirty
      && this.closureForm.controls.month.value !== (editor.target.closureMonth ?? null);
  }

  private restoreClosureFocus(mode: ClosureEditor['mode'] | undefined): void {
    this.focusNext(mode === 'clear' ? () => this.clearClosureAction() ?? this.closureAction() : this.closureAction);
  }

  private focusNext(target: () => ElementRef<HTMLElement> | undefined): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  private buildForm(facility: IdbFacility): void {
    this.form = this.settingsForms.getFiscalYearForm(facility);
    this.applyFormAvailability(untracked(() => this.canWrite()));
    this.trackSettingsForm(this.form, facility.guid, () => this.saveFinancial());
  }

  private applyFormAvailability(canWrite: boolean): void {
    this.setFormEnabled(this.form, canWrite);
    this.setControlsEnabled(
      this.form,
      ['fiscalYearMonth', 'fiscalYearCalendarEnd'],
      canWrite && this.form?.controls['fiscalYear'].value === 'nonCalendarYear'
    );
  }
}

export const facilityReportingLeaveGuard: CanDeactivateFn<FacilitySettingsFinancialComponent> =
  component => component.canLeaveClosureEditor();
