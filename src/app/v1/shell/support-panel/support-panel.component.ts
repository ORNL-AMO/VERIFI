import { FocusMonitor } from '@angular/cdk/a11y';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, DestroyRef, ElementRef, Injector, ViewChild, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { WorkspaceNavigationService } from '../workspace-navigation.service';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { StatusItem } from '@app/v1/status/status.models';
import { todoContext } from '@app/v1/status/status-labels';
import { statusFindingEvidenceSignature } from '@app/v1/status/status.dismissals';
import { SUPPORT_PANEL_OVERLAY_QUERY } from './workspace-support-panel.view';

@Component({
  selector: 'app-support-panel',
  templateUrl: './support-panel.component.html',
  styleUrls: ['./support-panel.component.css'],
  standalone: false,
  host: { '[class.is-requested]': 'navigation.supportPanelRequested()' }
})
export class SupportPanelComponent {
  readonly navigation = inject(WorkspaceNavigationService);
  readonly status = inject(WorkspaceStatusService);
  private readonly focusMonitor = inject(FocusMonitor);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly lastDiscard = signal<StatusItem | undefined>(undefined);

  @ViewChild('todoRegion', { read: ElementRef }) private readonly todoRegion?: ElementRef<HTMLElement>;
  @ViewChild('undoButton', { read: ElementRef }) private readonly undoButton?: ElementRef<HTMLButtonElement>;

  private readonly facilityNames = computed(() => this.navigation.contextMode() === 'account' && !this.navigation.isSingleSiteWorkspace()
    ? new Map(this.navigation.facilities().map(facility => [facility.guid, facility.name]))
    : undefined);
  readonly todoRows = computed(() => this.navigation.panelContent().todos.map(item => ({
    item,
    context: todoContext(item, this.navigation.isSingleSiteWorkspace(), this.facilityNames()),
    href: this.status.destinationHref(item)
  })));
  readonly discardedRows = computed(() => this.navigation.panelContent().discardedWarnings.map(item => ({
    item,
    context: todoContext(item, this.navigation.isSingleSiteWorkspace(), this.facilityNames())
  })));
  readonly undoRow = computed(() => {
    const last = this.lastDiscard();
    if (!last) return undefined;
    return this.discardedRows().find(({ item }) => item.id === last.id
      && item.entity.accountGuid === last.entity.accountGuid
      && statusFindingEvidenceSignature(item) === statusFindingEvidenceSignature(last));
  });

  constructor() {
    effect(() => {
      if (this.navigation.todosFocusRequested()) this.focusTodoRegion();
    });
  }

  async openAction(event: MouseEvent, item: StatusItem): Promise<void> {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const navigated = await this.status.navigateTo(item);
    if (navigated && !this.destroyRef.destroyed && this.breakpoints.isMatched(SUPPORT_PANEL_OVERLAY_QUERY)) {
      this.navigation.hideSupportPanel();
    }
  }

  async discardWarning(item: StatusItem, button: HTMLButtonElement): Promise<void> {
    if (!this.status.canManageWarnings()) return;
    const hadFocus = button === button.ownerDocument.activeElement;
    if (await this.status.discardWarning(item) && !this.destroyRef.destroyed) {
      this.lastDiscard.set(item);
      if (hadFocus) this.focusAfterWarningAction(button, true);
    }
  }

  async restoreWarning(item: StatusItem, button: HTMLButtonElement): Promise<void> {
    if (!this.status.canManageWarnings()) return;
    const hadFocus = button === button.ownerDocument.activeElement;
    if (await this.status.restoreWarning(item) && !this.destroyRef.destroyed) {
      const last = this.lastDiscard();
      if (last?.id === item.id && last.entity.accountGuid === item.entity.accountGuid) {
        this.lastDiscard.set(undefined);
      }
      if (hadFocus) this.focusAfterWarningAction(button);
    }
  }

  private focusAfterWarningAction(button: HTMLButtonElement, offerUndo = false): void {
    afterNextRender(() => {
      const { activeElement, body } = button.ownerDocument;
      if ((activeElement !== button && activeElement !== body) || !this.navigation.isSupportPanelOpen()) return;
      const target = (offerUndo ? this.undoButton : undefined) ?? this.todoRegion;
      if (target) this.focusMonitor.focusVia(target, 'program');
    }, { injector: this.injector });
  }

  private focusTodoRegion(): void {
    afterNextRender(() => {
      if (this.todoRegion && this.navigation.todosFocusRequested()) {
        this.navigation.completeTodosFocus();
        this.focusMonitor.focusVia(this.todoRegion, 'program');
      }
    }, { injector: this.injector });
  }
}
