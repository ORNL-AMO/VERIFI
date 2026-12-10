import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, ElementRef, HostListener, InjectionToken, Injector, NgZone, OnDestroy, afterNextRender, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationSkipped, NavigationSkippedCode, ResolveEnd, Router, type Navigation, type Params } from '@angular/router';
import { map } from 'rxjs';
import { CommandNotificationBridgeService } from '@app/v1/shared/notifications/command-notification-bridge.service';
import { VisualizationImportNotificationBridgeService } from '@app/v1/shared/notifications/visualization-import-notification-bridge.service';
import { HomeContext } from '@app/v1/home/context/home-context.service';
import { homeScreenLinks } from '@app/v1/home/navigation/home-screen-links';
import { WorkspaceNavigationService } from '../workspace-navigation.service';
import { SECTION_NAV_OVERLAY_MAX_WIDTH, WorkspaceLayoutService, WorkspacePanel } from '../workspace-layout.service';
import { PanelResizeIntent } from '../panel-resize-handle/panel-resize-handle.component';
import { dataInventoryLinks, settingsNavLinks } from '../section-nav/models';

const SECTION_NAV_OVERLAY_QUERY = `(max-width: ${SECTION_NAV_OVERLAY_MAX_WIDTH}px)`;
const SECTION_NAV_FOCUS_HANDOFF = new InjectionToken<WeakSet<Navigation>>('Section navigation focus handoff', {
  providedIn: 'root', factory: () => new WeakSet()
});

interface SectionTabLink {
  readonly id: string;
  readonly label: string;
  readonly route: readonly string[];
  readonly queryParams?: Params;
  readonly current?: 'page' | 'location';
}

@Component({
  selector: 'app-workspace-shell',
  templateUrl: './workspace-shell.component.html',
  styleUrls: ['./workspace-shell.component.css'],
  standalone: false
})
export class WorkspaceShellComponent implements OnDestroy {
  private readonly commandNotificationBridge = inject(CommandNotificationBridgeService);
  private readonly visualizationImportNotifications = inject(VisualizationImportNotificationBridgeService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly router = inject(Router);
  private readonly focusHandoff = inject(SECTION_NAV_FOCUS_HANDOFF);
  private readonly primaryRail = viewChild('primaryRail', { read: ElementRef<HTMLElement> });
  private readonly sectionNavToggle = viewChild<ElementRef<HTMLButtonElement>>('sectionNavToggle');
  private readonly sectionNav = viewChild('sectionNav', { read: ElementRef<HTMLElement> });
  private readonly sectionTabBar = viewChild<ElementRef<HTMLElement>>('sectionTabBar');
  private readonly workspaceContent = viewChild<ElementRef<HTMLElement>>('workspaceContent');
  private readonly sectionNavOpen = signal(false);
  private workspace?: HTMLElement;
  private content?: HTMLElement;
  private view?: Window;
  private resizeObserver?: ResizeObserver;
  private layoutObserver?: ResizeObserver;
  private contentObserver?: MutationObserver;
  private readonly footers = new Set<HTMLElement>();
  private clearanceFrame?: number;
  private clearance = -1;
  private destroyed = false;
  readonly navigation = inject(WorkspaceNavigationService);
  readonly layout = inject(WorkspaceLayoutService);
  readonly narrowNavigation = toSignal(
    this.breakpoints.observe(SECTION_NAV_OVERLAY_QUERY).pipe(map(state => state.matches)),
    { initialValue: this.breakpoints.isMatched(SECTION_NAV_OVERLAY_QUERY) }
  );
  private readonly activeSectionLabel = computed(() => {
    const activeSection = this.navigation.activeSection();
    return this.navigation.sections().find(section => section.id === activeSection)?.label ?? 'Section';
  });
  readonly sectionNavLabel = computed(() => `${this.activeSectionLabel()} menu`);
  readonly sectionTabsLabel = computed(() => `${this.activeSectionLabel()} sections`);
  readonly sectionTabs = computed<readonly SectionTabLink[]>(() => {
    if (!this.narrowNavigation()) return [];
    switch (this.navigation.activeSection()) {
      case 'data': return dataInventoryLinks(this.navigation).map(link => ({
        ...link, current: link.active ? 'page' : link.selected ? 'location' : undefined
      }));
      case 'settings': return settingsNavLinks(this.navigation).filter(link => !link.menuOnly).map(link => ({
        ...link, current: link.active ? 'page' : undefined
      }));
      case 'home': return homeScreenLinks(untracked(() => this.injector.get(HomeContext))).map(link => ({
        ...link, id: link.path, current: link.active ? 'page' : undefined
      }));
      default: return [];
    }
  });
  readonly showSectionMenu = computed(() => this.narrowNavigation()
    && (this.navigation.activeSection() !== 'home' || !this.sectionTabs().length || this.navigation.hasSingleSiteRecovery()));
  readonly sectionNavOverlayVisible = computed(() => this.showSectionMenu() && this.sectionNavOpen());

  constructor() {
    effect(() => {
      const open = this.navigation.isSupportPanelOpen();
      untracked(() => this.layout.setSupportOpen(open));
    });
    effect(() => {
      if (this.sectionNavOpen() && !this.showSectionMenu()) this.sectionNavOpen.set(false);
    });
    afterRenderEffect(() => {
      const tabBar = this.sectionTabBar()?.nativeElement;
      if (tabBar && this.sectionTabs().some(tab => tab.current)) {
        tabBar.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof ResolveEnd) this.rememberSectionFocus();
      if (event instanceof NavigationEnd || (event instanceof NavigationSkipped && event.code === NavigationSkippedCode.IgnoredSameUrlNavigation)) {
        this.closeSectionNavAfterNavigation();
      }
    });
    afterNextRender(() => this.zone.runOutsideAngular(() => {
      this.observeFooterClearance();
      this.observePanelLayout();
    }));
  }

  toggleSectionNav(): void {
    this.sectionNavOpen.update(open => !open);
  }

  closeSectionNav(restoreFocus = false): void {
    if (!this.sectionNavOverlayVisible()) return;
    this.sectionNavOpen.set(false);
    if (restoreFocus) this.sectionNavToggle()?.nativeElement.focus();
  }

  onSectionNavEscape(event: Event): void {
    if (!this.sectionNavOverlayVisible() || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeSectionNav(true);
  }

  @HostListener('document:click', ['$event'])
  onSectionNavOutsideClick(event: MouseEvent): void {
    if (!this.sectionNavOverlayVisible()) return;
    const [target] = event.composedPath();
    if (!(target instanceof Element) || this.isInsideSectionNav(target)) return;
    // Rail and tab routes dismiss the menu only after the navigation succeeds.
    if (this.primaryRail()?.nativeElement.contains(target) || this.sectionTabBar()?.nativeElement.contains(target)) return;
    // Shell-level route confirmation dialogs sit outside both of these regions.
    if (this.element.nativeElement.contains(target) || target.closest('app-shell-header')) {
      this.closeSectionNav();
    }
  }

  private rememberSectionFocus(): void {
    const navigation = this.router.currentNavigation();
    const active = this.element.nativeElement.ownerDocument.activeElement;
    if (!navigation || !active) return;
    if ((this.sectionNavOpen() && this.isInsideSectionNav(active)) || this.sectionTabBar()?.nativeElement.contains(active)) {
      // Account and facility routes can replace this shell before NavigationEnd.
      this.focusHandoff.add(navigation);
    }
  }

  private closeSectionNavAfterNavigation(): void {
    const document = this.element.nativeElement.ownerDocument;
    const active = document.activeElement;
    const focusWasInMenu = this.sectionNavOpen() && active && this.isInsideSectionNav(active);
    this.sectionNavOpen.set(false);
    const navigation = this.router.currentNavigation();
    const handoff = navigation && this.focusHandoff.delete(navigation);
    if (focusWasInMenu) {
      this.workspaceContent()?.nativeElement.focus({ preventScroll: true });
    } else if (handoff && active === document.body) {
      afterNextRender(() => {
        if (document.activeElement === document.body) this.workspaceContent()?.nativeElement.focus({ preventScroll: true });
      }, { injector: this.injector });
    }
  }

  private isInsideSectionNav(node: Node): boolean {
    return !!(this.sectionNavToggle()?.nativeElement.contains(node) || this.sectionNav()?.nativeElement.contains(node));
  }

  resizePanel(panel: WorkspacePanel, intent: PanelResizeIntent): void {
    switch (intent.kind) {
      case 'begin': this.layout.begin(panel); break;
      case 'preview': this.layout.preview(panel, intent.width); break;
      case 'commit': this.completeResize(panel, this.layout.commit(panel)); break;
      case 'cancel': this.layout.cancel(); break;
      case 'reset': this.layout.reset(panel); break;
      case 'set': this.completeResize(panel, this.layout.setWidth(panel, intent.width)); break;
    }
  }

  private completeResize(panel: WorkspacePanel, collapsed: boolean): void {
    if (!collapsed || panel !== 'support') return;
    this.navigation.hideSupportPanel();
    afterNextRender(() => {
      if (!this.destroyed) this.element.nativeElement.ownerDocument
        .querySelector<HTMLElement>('[aria-label="Toggle support panel"]')?.focus();
    }, { injector: this.injector });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.layout.cancel();
    this.layoutObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.contentObserver?.disconnect();
    this.content?.removeEventListener('scroll', this.scheduleFooterClearance);
    this.view?.removeEventListener('resize', this.scheduleFooterClearance);
    this.view?.removeEventListener('resize', this.measurePanelLayout);
    this.view?.removeEventListener('scroll', this.scheduleFooterClearance);
    if (this.clearanceFrame !== undefined) this.view?.cancelAnimationFrame(this.clearanceFrame);
    this.footers.clear();
  }

  private observePanelLayout(): void {
    if (this.destroyed || !this.workspace || !this.view) return;
    if (typeof ResizeObserver !== 'undefined') {
      this.layoutObserver = new ResizeObserver(this.measurePanelLayout);
      this.layoutObserver.observe(this.workspace);
      this.layoutObserver.observe(this.element.nativeElement.ownerDocument.documentElement);
    }
    this.view.addEventListener('resize', this.measurePanelLayout, { passive: true });
    this.measurePanelLayout();
  }

  private readonly measurePanelLayout = (): void => {
    if (this.destroyed || !this.workspace || !this.view) return;
    const width = this.workspace.getBoundingClientRect().width;
    const rail = this.workspace.querySelector('app-primary-rail')?.getBoundingClientRect().width ?? 0;
    const rem = Number.parseFloat(this.view.getComputedStyle(this.element.nativeElement.ownerDocument.documentElement).fontSize) || 16;
    this.zone.run(() => this.layout.updateGeometry({ width, rail, rem, viewport: this.view!.innerWidth, supportOpen: this.navigation.isSupportPanelOpen() }));
  };

  private observeFooterClearance(): void {
    if (this.destroyed) return;
    this.workspace = this.element.nativeElement.querySelector<HTMLElement>('.v1-workspace') ?? undefined;
    this.content = this.element.nativeElement.querySelector<HTMLElement>('.v1-workspace__main') ?? undefined;
    this.view = this.element.nativeElement.ownerDocument.defaultView ?? undefined;
    if (!this.workspace || !this.content || !this.view) return;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.scheduleFooterClearance);
      this.resizeObserver.observe(this.workspace);
      this.resizeObserver.observe(this.content);
    }
    if (typeof MutationObserver !== 'undefined') {
      this.contentObserver = new MutationObserver(this.scheduleFooterClearance);
      this.contentObserver.observe(this.content, { childList: true, subtree: true });
    }
    this.content.addEventListener('scroll', this.scheduleFooterClearance, { passive: true });
    this.view.addEventListener('resize', this.scheduleFooterClearance, { passive: true });
    this.view.addEventListener('scroll', this.scheduleFooterClearance, { passive: true });
    this.scheduleFooterClearance();
  }

  private readonly scheduleFooterClearance = (): void => {
    if (this.destroyed || !this.view || this.clearanceFrame !== undefined) return;
    if (typeof this.view.requestAnimationFrame !== 'function') {
      this.measureFooterClearance();
      return;
    }
    this.clearanceFrame = this.view.requestAnimationFrame(() => {
      this.clearanceFrame = undefined;
      this.measureFooterClearance();
    });
  };

  private measureFooterClearance(): void {
    if (this.destroyed || !this.workspace || !this.content || !this.view) return;
    const current = new Set(this.content.querySelectorAll<HTMLElement>('.v1-wizard-actions'));
    for (const footer of this.footers) if (!current.has(footer)) {
      this.resizeObserver?.unobserve(footer);
      this.footers.delete(footer);
    }
    for (const footer of current) if (!this.footers.has(footer)) {
      this.footers.add(footer);
      this.resizeObserver?.observe(footer);
    }
    const workspace = this.workspace.getBoundingClientRect(), content = this.content.getBoundingClientRect();
    const viewportTop = Math.max(workspace.top, content.top, 0);
    const viewportBottom = Math.min(workspace.bottom, content.bottom, this.view.innerHeight);
    let clearance = 0;
    for (const footer of current) {
      const rect = footer.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom > viewportTop && rect.top < viewportBottom) {
        clearance = Math.max(clearance, workspace.bottom - Math.max(rect.top, viewportTop));
      }
    }
    clearance = Math.max(0, Math.ceil(clearance));
    if (clearance !== this.clearance) {
      this.clearance = clearance;
      this.workspace.style.setProperty('--v1-workspace-footer-clearance', `${clearance}px`);
    }
  }
}
