import { TemplatePortal } from '@angular/cdk/portal';
import { Component, TemplateRef, ViewChild, ViewContainerRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl } from '@angular/forms';
import { FinancialForm } from '@shared/settings-forms/settings-form.models';
import { IdbFacility } from '@data/models/idbModels/facility';
import { FacilityClosureCommandHandler, FacilityClosureTarget } from '@data/account-workspace/handlers/facility-closure-command-handler.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';
import { isFacilityClosureMonth } from '@shared/facility-closure';
import { Months } from '@shared/form-data/months';
import { SettingsFormService } from '@shared/settings-forms/settings-form.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { FacilitySettingsDetailBase } from '../facility-settings-detail.base';

interface ClosureDialog {
  readonly target: FacilityClosureTarget;
  readonly mode: 'close' | 'change' | 'clear';
}

@Component({
  selector: 'app-facility-settings-financial',
  templateUrl: './facility-settings-financial.component.html',
  host: { style: 'display: block;' },
  standalone: false
})
export class FacilitySettingsFinancialComponent extends FacilitySettingsDetailBase {
  private readonly settingsForms = inject(SettingsFormService);
  private readonly modalPortal = inject(ModalPortalService);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly closureHandler = inject(FacilityClosureCommandHandler);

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
  readonly closureMonthControl = new FormControl<string | null>(null, {
    validators: control => isFacilityClosureMonth(control.value ?? undefined) ? null : { closureMonth: true }
  });
  readonly closureDialog = signal<ClosureDialog | undefined>(undefined);
  readonly closureSaving = signal(false);
  readonly closureSaveError = signal('');
  readonly closureRefreshReason = signal<'committed' | 'stale' | undefined>(undefined);

  @ViewChild('accountUpdateConfirmModal') private readonly accountUpdateConfirmModal!: TemplateRef<unknown>;
  @ViewChild('closureModal') private readonly closureModal!: TemplateRef<unknown>;

  constructor() {
    super();
    effect(() => {
      const facility = this.facility();
      const closureDialog = untracked(this.closureDialog);
      if (closureDialog && facility?.guid !== closureDialog.target.guid) this.dismissClosureDialog();
      if (!facility || !this.shouldRefreshSettingsForm(facility.guid)) {
        return;
      }
      this.buildForm(facility);
    });
    effect(() => {
      this.applyFormAvailability(this.canWrite());
      this.setControlEnabled(this.closureMonthControl, this.canWrite() && !this.closureSaving() && !this.closureRefreshReason());
    });
  }

  override ngOnDestroy(): void {
    super.ngOnDestroy();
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

  openClosureDialog(clear = false): void {
    const facility = this.facility();
    const savedMonth = this.closureMonth();
    if (!facility || !this.canWrite() || (clear && !savedMonth)) return;

    const { id, guid, accountId, closureMonth } = facility;
    this.closureMonthControl.reset(savedMonth ?? null, { emitEvent: false });
    this.closureSaveError.set('');
    this.closureRefreshReason.set(undefined);
    this.closureDialog.set({ target: { id, guid, accountId, closureMonth }, mode: clear ? 'clear' : savedMonth ? 'change' : 'close' });
    this.modalPortal.show(new TemplatePortal(this.closureModal, this.viewContainerRef), { blockWorkspace: true });
  }

  cancelClosureDialog(): void {
    if (!this.closureSaving()) this.dismissClosureDialog();
  }

  async confirmClosure(): Promise<void> {
    const dialog = this.closureDialog();
    if (!dialog || this.closureSaving()) return;
    if (this.facility()?.guid !== dialog.target.guid || this.account()?.guid !== dialog.target.accountId) return;
    const refreshReason = this.closureRefreshReason();
    const month = dialog.mode === 'clear' ? undefined : this.closureMonthControl.value ?? undefined;
    if (!refreshReason && (!this.canWrite() || (dialog.mode !== 'clear' && !isFacilityClosureMonth(month)))) return;
    if (!refreshReason && month === dialog.target.closureMonth) {
      this.dismissClosureDialog();
      return;
    }

    this.closureSaving.set(true);
    this.closureSaveError.set('');
    try {
      if (!refreshReason) {
        await this.commandBoundary.execute<IdbFacility>({
          entityKind: 'facility',
          entityGuid: dialog.target.guid,
          changeKind: 'update',
          label: 'Saving facility closing month',
          notification: { suppressSuccessToast: true },
          publication: {
            mode: 'patch',
            buildPatch: facility => ({ collections: [{ collection: 'facilities', upsert: [facility] }] })
          }
        }, () => this.closureHandler.update(dialog.target, month, dialog.target.accountId));
      } else {
        await this.commandBoundary.recoverCommittedPublication(dialog.target.accountId, refreshReason === 'stale');
      }
      if (this.closureDialog() === dialog) this.dismissClosureDialog();
    } catch (error) {
      if (this.closureDialog() !== dialog) return;
      if (refreshReason) {
        this.closureSaveError.set('The settings could not be refreshed. Please try again.');
      } else if (error instanceof WorkspaceWriteError && error.persistenceCommitted) {
        this.closureRefreshReason.set('committed');
        this.closureSaveError.set('The closing month was saved. Refresh the settings to see the change.');
      } else if (error instanceof WorkspaceWriteError && error.code === 'stale-workspace') {
        this.closureRefreshReason.set('stale');
        this.closureSaveError.set('The facility or its closing month changed. Refresh the settings to review it.');
      } else {
        this.closureSaveError.set('The closing month could not be saved. Please try again.');
      }
    } finally {
      this.closureSaving.set(false);
    }
  }

  private dismissClosureDialog(): void {
    this.closureDialog.set(undefined);
    this.modalPortal.hide();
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
