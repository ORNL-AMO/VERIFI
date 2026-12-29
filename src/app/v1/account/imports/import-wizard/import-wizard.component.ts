import { EnergyUsesImportStateService } from './energy-uses-import-state.service';
import { CommonModule } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet, RouterStateSnapshot } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { HasUnsavedChanges } from '@app/v1/shared/navigation/unsaved-changes.guard';
import type { ImportFileDraft } from '@data/import/spreadsheet-import.models';
import { UnsavedChangesService } from '@app/v1/shared/navigation/unsaved-changes.service';
import { IconComponent } from '@app/v1/shared/icons/icon.component';
import { ImportSessionService } from '../import-session.service';
import { stepsForDraft } from '../import-workflow.config';
import { ImportMeterReviewStateService } from './import-meter-review-state.service';
import { ImportPredictorReviewStateService } from './import-predictor-review-state.service';
import { ImportWizardDraftStore } from './import-wizard-draft.store';
import { ImportWizardStateService } from './import-wizard-state.service';

@Component({
  selector: 'app-import-wizard',
  standalone: true,
  imports: [CommonModule, RouterOutlet, IconComponent],
  providers: [
    ImportWizardDraftStore,
    EnergyUsesImportStateService,
    ImportMeterReviewStateService,
    ImportPredictorReviewStateService,
    ImportWizardStateService
  ],
  templateUrl: './import-wizard.component.html',
  styleUrls: ['./import-wizard.component.css'],
  encapsulation: ViewEncapsulation.None
})
export class ImportWizardComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly unsaved = inject(UnsavedChangesService);
  readonly state = inject(ImportWizardStateService);
  readonly session = inject(ImportSessionService);
  readonly openingFile = signal(false);
  readonly nextReadyFile = computed(() => this.session.nextReady(this.state.draft()?.id));
  private readonly subscription = new Subscription();
  private unregisterUnsaved?: () => void;

  ngOnInit(): void {
    this.unregisterUnsaved = this.unsaved.register(
      () => this.hasUnsavedChanges(),
      () => this.session.clear(),
      () => this.isNavigationBlocked()
    );
    this.subscription.add(this.router.events.pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => this.syncChildStep()));
    this.subscription.add(this.route.paramMap.subscribe(params => {
      const draft = this.session.draft(params.get('fileId'));
      if (!draft) {
        this.redirectForMissingSession();
        return;
      }
      this.state.initialize(draft, this.route.snapshot.queryParamMap.get('facilityGuid') ?? undefined);
      if (!this.router.currentNavigation()) this.syncChildStep();
    }));
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
    this.unregisterUnsaved?.();
  }

  hasUnsavedChanges(): boolean { return this.state.hasUnsavedChanges(); }
  isNavigationBlocked(): boolean { return this.state.isNavigationBlocked(); }

  canNavigateWithoutDiscard(nextState: RouterStateSnapshot): boolean {
    const next = parseWorkspaceRoute(nextState.url);
    if (!next.accountGuid || next.accountGuid !== this.state.workspace.account()?.guid || next.section !== 'imports') return false;
    return next.detail === 'upload' || !!(next.importFileId && this.session.draft(next.importFileId));
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges() || this.isNavigationBlocked()) event.preventDefault();
  }

  back(): void {
    const previous = this.state.previousStep();
    if (previous) void this.goToStep(previous);
    else this.openUpload();
  }

  continue(): void {
    const next = this.state.completeCurrentStep();
    if (next) void this.goToStep(next);
  }

  commit(): Promise<void> {
    return this.state.commit();
  }

  restartWorkbook(): void {
    if (this.openingFile() || this.isNavigationBlocked()) return;
    const attempt = this.state.restartWorkbook();
    if (attempt) void this.openFile(attempt);
  }

  async openFile(draft: ImportFileDraft): Promise<void> {
    if (this.openingFile() || this.isNavigationBlocked()) return;
    this.openingFile.set(true);
    try {
      await this.goToStep(stepsForDraft(draft)[0].id, draft.id);
    } catch (error) {
      this.state.error.set(error instanceof Error ? error.message : String(error));
    } finally {
      this.openingFile.set(false);
    }
  }

  openUpload(): void {
    const accountGuid = this.state.workspace.account()?.guid;
    void this.router.navigate(['/v1/workspace/account', accountGuid, 'imports', 'upload'], {
      queryParamsHandling: 'preserve',
      state: this.session.uploadNavigationState()
    });
  }

  private syncChildStep(): void {
    const draft = this.state.draft();
    if (!draft) return;
    const requestedStep = this.route.firstChild?.snapshot?.data['importStep'] as string | undefined;
    const allowedStep = this.state.allowedStep(requestedStep);
    if (requestedStep !== allowedStep) {
      void this.goToStep(allowedStep);
      return;
    }
    this.state.activateStep(allowedStep);
  }

  private goToStep(stepId: string, fileId = this.state.draft()?.id): Promise<boolean> {
    const accountGuid = this.state.workspace.account()?.guid;
    return this.router.navigate(['/v1/workspace/account', accountGuid, 'imports', 'file', fileId, stepId], {
      queryParamsHandling: 'preserve'
    });
  }

  private redirectForMissingSession(): void {
    const accountGuid = this.route.snapshot.parent?.parent?.paramMap.get('accountGuid')
      ?? this.state.workspace.account()?.guid;
    void this.router.navigate(['/v1/workspace/account', accountGuid, 'imports', 'upload'], {
      queryParams: { sessionLost: 1 },
      queryParamsHandling: 'merge'
    });
  }
}
