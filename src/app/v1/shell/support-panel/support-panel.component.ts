import { FocusMonitor } from '@angular/cdk/a11y';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, DestroyRef, ElementRef, Injector, ViewChild, afterNextRender, computed, effect, inject, output, signal } from '@angular/core';
import { WorkspaceNavigationService } from '../workspace-navigation.service';
import { WorkspaceStatusService, canDiscardStatusWarning } from '@app/v1/status/workspace-status.service';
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
  readonly canDiscardStatusWarning = canDiscardStatusWarning;
  private readonly focusMonitor = inject(FocusMonitor);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly lastDiscard = signal<StatusItem | undefined>(undefined);
  readonly focusDestination = output<void>();
  readonly expandedTodo = signal<string | undefined>(undefined);
  readonly helpParagraphs = computed(() => {
    const isInfo = this.navigation.activeSection() === 'info';
    return this.navigation.panelContent().help.map(text => {
      if (!isInfo) return [{ text, emphasized: false }];
      // Info copy marks emphasized references with **; render every fragment as text.
      return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map(part => {
        const emphasized = part.startsWith('**') && part.endsWith('**');
        return { text: emphasized ? part.slice(2, -2) : part, emphasized };
      });
    });
  });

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

  openAction(event: MouseEvent, item: StatusItem): void {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void this.openDestination(item);
  }

  async openDestination(item: StatusItem): Promise<void> {
    const panel = this.element.nativeElement;
    const document = panel.ownerDocument;
    const hadFocus = panel.contains(document.activeElement);
    const opened = await this.status.navigateTo(item);
    if (opened && !this.destroyRef.destroyed && this.breakpoints.isMatched(SUPPORT_PANEL_OVERLAY_QUERY)) {
      const moveFocus = panel.contains(document.activeElement) || (hadFocus && document.activeElement === document.body);
      this.navigation.hideSupportPanel();
      if (moveFocus) this.focusDestination.emit();
    }
  }

  toggleDetails(id: string): void {
    this.expandedTodo.update(expanded => expanded === id ? undefined : id);
  }

  async discardWarning(item: StatusItem, button: HTMLButtonElement): Promise<void> {
    if (!this.status.canManageWarnings()) return;
    const hadFocus = button === button.ownerDocument.activeElement;
    if (await this.status.discardWarning(item) && !this.destroyRef.destroyed) {
      this.lastDiscard.set(item);
      if (this.expandedTodo() === item.id) this.expandedTodo.set(undefined);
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
