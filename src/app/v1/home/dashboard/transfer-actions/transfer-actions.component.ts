import { TemplatePortal } from '@angular/cdk/portal';
import {
  Component, DestroyRef, Injector, TemplateRef, ViewChild, ViewContainerRef,
  afterRenderEffect, computed, effect, inject, signal, untracked
} from '@angular/core';
import { FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import { presentedHomeOwner } from '@domain/home/home-dashboard';
import { BrowserBackupDownloadService } from '@data/backup/browser-backup-download.service';
import { IdbFacility } from '@data/models/idbModels/facility';
import { ExportToExcelTemplateV3Service } from '@shared/helper-services/export-to-excel-template-v3.service';
import { ImportFacilityBackupComponent } from '@app/v1/facility/settings/backup/import-facility-backup.component';
import { homeOwnerRoute, RouteState } from '@app/v1/routing/workspace-route';
import { ManualBackupDownloadService } from '@app/v1/shared/backup/manual-backup-download.service';
import { NotificationService } from '@app/v1/shared/notifications/notification.service';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { HomeContext } from '../../context/home-context.service';
import { HomeEditor } from '../editing/home-editor.service';

interface TransferPanel {
  readonly kind: 'export' | 'import' | 'facility-backup';
  readonly route: RouteState;
  readonly accountGuid: string;
  readonly sessionRevision: number;
  readonly ownerName: string;
  readonly facility?: IdbFacility;
}

@Component({
  selector: 'app-home-transfer-actions',
  standalone: false,
  templateUrl: './transfer-actions.component.html',
  styleUrl: './transfer-actions.component.css'
})
export class HomeTransferActionsComponent {
  private readonly home = inject(HomeContext);
  private readonly editor = inject(HomeEditor);
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly notifications = inject(NotificationService);
  private readonly restoreFocus = signal<HTMLButtonElement | undefined>(undefined);
  private opener?: HTMLButtonElement;
  private portal?: TemplatePortal;
  private exportController?: AbortController;

  @ViewChild('transferPanel', { static: true }) private transferPanel!: TemplateRef<unknown>;
  @ViewChild(ImportFacilityBackupComponent) private backupImport?: ImportFacilityBackupComponent;

  readonly panel = signal<TransferPanel | undefined>(undefined);
  readonly includeWeather = new FormControl(false, { nonNullable: true });
  readonly error = signal('');
  readonly exporting = signal(false);
  readonly available = computed(() => !!this.home.owner() && this.editor.canStart());
  readonly facility = computed(() => {
    const owner = this.home.owner();
    return owner?.kind === 'facility' ? this.home.workspace.facilities().find(facility => facility.guid === owner.guid) : undefined;
  });

  get backups(): ManualBackupDownloadService {
    return this.injector.get(ManualBackupDownloadService);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close(false));
    effect(() => {
      const panel = this.panel();
      const activePortal = this.modal.activePortal();
      if (!panel) return;
      // Refreshing a conflicted import can rehydrate the same account while its slideout stays open.
      const ownerChanged = panel.kind === 'import'
        ? this.home.workspace.account()?.guid !== panel.accountGuid
        : this.home.workspace.sessionRevision() !== panel.sessionRevision;
      const contextChanged = this.home.context.routeState() !== panel.route
        || ownerChanged || this.home.workspace.isSwitching();
      untracked(() => {
        if (activePortal !== this.portal || contextChanged && !this.backupImport?.isImporting()) this.close(false);
      });
    });
    afterRenderEffect(() => {
      const opener = this.restoreFocus();
      if (!opener || this.modal.activePortal()) return;
      this.restoreFocus.set(undefined);
      if (opener.isConnected && !opener.disabled) opener.focus({ preventScroll: true });
    });
  }

  open(kind: TransferPanel['kind'], opener: HTMLButtonElement): void {
    const owner = this.home.owner();
    const account = this.home.workspace.account();
    if (!owner || !account || !this.available() || this.modal.activePortal()) return;
    const facility = this.facility();
    if (kind === 'facility-backup' && (!facility || !this.backups.available())) return;
    this.includeWeather.reset(false);
    this.error.set('');
    this.opener = opener;
    this.panel.set({
      kind, route: this.home.context.routeState(), accountGuid: account.guid, sessionRevision: this.home.workspace.sessionRevision(),
      ownerName: facility?.name ?? account.name, facility
    });
    this.portal = new TemplatePortal(this.transferPanel, this.container);
    this.modal.show(this.portal, { blockWorkspace: true });
  }

  close(restoreFocus = true): void {
    if (restoreFocus) this.restoreFocus.set(this.opener);
    this.opener = undefined;
    this.exportController?.abort();
    this.exportController = undefined;
    this.exporting.set(false);
    this.includeWeather.enable();
    this.panel.set(undefined);
    if (this.portal && this.modal.activePortal() === this.portal) this.modal.hide();
    this.portal = undefined;
  }

  async download(): Promise<void> {
    const panel = this.panel();
    if (panel?.kind !== 'export' || this.exporting() || !this.available()) return;
    const controller = new AbortController();
    this.exportController = controller;
    this.exporting.set(true);
    this.error.set('');
    this.includeWeather.disable();
    try {
      const exporter = this.injector.get(ExportToExcelTemplateV3Service);
      const file = await exporter.createExport(this.includeWeather.getRawValue(), panel.facility?.guid, controller.signal);
      controller.signal.throwIfAborted();
      this.injector.get(BrowserBackupDownloadService).downloadBlob(file.blob, file.fileName);
      this.notifications.success('Excel download started.');
      this.close();
    } catch (error) {
      if (!controller.signal.aborted) this.error.set(error instanceof Error ? error.message : 'The workbook could not be exported. Try again.');
    } finally {
      if (this.exportController === controller) {
        this.exportController = undefined;
        this.exporting.set(false);
        this.includeWeather.enable();
      }
    }
  }

  async downloadFacility(): Promise<void> {
    const panel = this.panel();
    if (panel?.kind !== 'facility-backup' || !panel.facility || panel.facility.guid !== this.facility()?.guid
      || !this.available() || !this.backups.available()) return;

    await this.backups.download({
      scope: 'facility', accountGuid: panel.accountGuid, facilityGuid: panel.facility.guid, format: 'json'
    });
    if (this.panel() === panel) this.close();
  }

  async openImportedAccount(guid: string): Promise<void> {
    const workspace = this.home.workspace;
    const account = workspace.account();
    if (account?.guid !== guid) return;
    const owner = presentedHomeOwner(account, workspace.facilities()) ?? { kind: 'account', guid };
    this.close(false);
    await this.injector.get(Router).navigate(homeOwnerRoute(owner));
  }

  async openImportedFacility(facility: IdbFacility): Promise<void> {
    const accountGuid = this.panel()?.accountGuid;
    this.close(false);
    if (accountGuid === facility.accountId && accountGuid === this.home.workspace.account()?.guid) {
      await this.injector.get(WorkspaceNavigationService).openFacility(facility.guid);
    }
  }
}
