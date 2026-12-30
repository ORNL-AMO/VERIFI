import { HomeReturnService } from '../navigation/home-return.service';
import { homeOwnerKey } from '@domain/home/home-dashboard';
import { homeViewKey } from '@domain/home/home-views';
import { HomeBrowseSession, type EnergyNavigationInfo } from '../display/home-browse-session.service';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';
import { InteractivityChecker } from '@angular/cdk/a11y';
import { TemplatePortal } from '@angular/cdk/portal';
import { Component, DestroyRef, ElementRef, TemplateRef, ViewChild, ViewContainerRef, afterRenderEffect, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import type { MeterSource } from '@data/models/constantsAndTypes';
import { inventoryScopeBreadcrumbs, type PageBreadcrumb } from '@app/v1/shared/page-identity/page-identity.component';
import { homeScreenRoute } from '@app/v1/routing/workspace-route';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { HomeContext } from '../context/home-context.service';
import { homeRouteOwner } from '../context/home-route-owner';
import { HomePrintState } from '../display/home-print-state.service';
import { HomeUtilityHistory } from '../display/home-utility-history.service';
import { EnergyConsumptionComponent } from '../screens/energy-consumption/energy-consumption.component';
import { HomeEditor } from './editing/home-editor.service';
import type { HomeBrowseDisplayDefaults, HomeFiscalYearOptions } from '../display/display-controls/display-controls.component';

@Component({ selector: 'app-home-dashboard', standalone: false, templateUrl: './dashboard.component.html', styleUrls: ['./dashboard.component.css'],
  providers: [HomeUtilityHistory] })
export class HomeDashboardComponent {
  readonly home = inject(HomeContext);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly browse = inject(HomeBrowseSession);
  readonly returns = inject(HomeReturnService);
  readonly editor = inject(HomeEditor);
  readonly printing = inject(HomePrintState);
  private readonly utilityHistory = inject(HomeUtilityHistory);
  private readonly router = inject(Router);
  readonly energyConsumption = computed(() => this.home.context.routeState().homeScreen === 'energy-consumption');
  readonly editingLayout = computed(() => !this.printing.active() && this.editor.session()?.mode === 'edit');
  readonly standardOverview = computed(() => {
    const selected = this.home.selected();
    if (selected?.record || selected?.reference.kind !== 'built-in' || selected.reference.template !== 'home') return;

    const views = this.home.widgetShells();
    const todos = views.find(view => view.widget.id === 'HOME.actions');
    if (!todos) return;
    return {
      todos,
      goals: views.filter(view => view.widget.kind === 'goal'),
      remaining: views.filter(view => view !== todos && view.widget.kind !== 'goal')
    };
  });
  readonly title = computed(() => {
    if (this.energyConsumption()) return 'Energy Consumption';
    if (this.editingLayout()) return this.editor.session()?.definition?.name || 'Home';
    const name = this.home.definition()?.name;
    const selected = this.home.selected();
    if (name === 'Home' && selected?.reference.kind === 'built-in' && selected.reference.template === 'home') {
      return this.home.ownerName() || (this.home.owner()?.kind === 'facility' ? 'Facility' : 'Account');
    }
    return name || 'Home';
  });
  readonly breadcrumbs = computed<readonly PageBreadcrumb[]>(() => {
    if (this.energyConsumption()) {
      const owner = this.home.owner();
      if (!owner) return [];
      const current = { label: this.home.ownerName() || 'Energy Consumption', icon: owner.kind };
      return owner.kind === 'facility' && !this.navigation.isSingleSiteWorkspace()
        ? [{ label: this.home.workspace.account()?.name || 'Account', action: 'energy-account', icon: 'account' }, current] : [current];
    }
    if (this.home.owner()?.kind !== 'facility') return [];
    return inventoryScopeBreadcrumbs(
      this.home.workspace.account()?.name || 'Account',
      undefined,
      this.navigation.isSingleSiteWorkspace()
    );
  });
  readonly settingsOpen = signal(false);
  private readonly energyScreen = viewChild(EnergyConsumptionComponent);
  readonly energySourceControl = new FormControl<MeterSource | null>(null);
  readonly energySourceOptions = computed(() => {
    const sources = this.energyScreen()?.availableSources() ?? [];
    const selected = this.browse.energySource();
    return selected && !sources.includes(selected) ? [...sources, selected] : sources;
  });
  readonly fiscalYears = computed<HomeFiscalYearOptions>(() => this.energyConsumption()
    ? this.energyScreen()?.fiscalYears() ?? { state: 'loading' } : this.utilityHistory.fiscalYears());
  readonly browseDefaults = computed<HomeBrowseDisplayDefaults | undefined>(() => {
    const owner = this.home.owner(), account = this.home.workspace.account();
    const record = owner?.kind === 'facility' ? this.home.workspace.facilities().find(facility => facility.guid === owner.guid) : owner ? account : undefined;
    return account && record && {
      energy: record.energyUnit, volume: record.volumeLiquidUnit, energyTreatment: record.energyIsSource ? 'source' : 'site',
      displayEmissions: !this.energyConsumption() && account.displayEmissions,
      energyOnly: this.energyConsumption()
    };
  });
  private readonly modal = inject(ModalPortalService);
  private readonly container = inject(ViewContainerRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  @ViewChild('confirmation', { static: true }) private confirmation!: TemplateRef<unknown>;
  @ViewChild('settingsPanel', { static: true }) private settingsPanel!: TemplateRef<unknown>;
  private portal?: TemplatePortal;
  private settingsPortal?: TemplatePortal;
  private settingsOpener?: HTMLElement;
  private settingsContext?: string;
  private readonly settingsIdentity = computed(() => {
    const account = this.home.workspace.account(), route = this.home.context.routeState();
    // Publication briefly clears ready-only projections; route ownership stays stable.
    return JSON.stringify([account?.guid, this.home.workspace.isSwitching(), this.home.workspace.status() === 'error',
      account && homeRouteOwner(account, this.home.workspace.facilities(), route), route]);
  });
  private readonly document = inject(DOCUMENT);
  private readonly checker = inject(InteractivityChecker);
  private modalOpener?: HTMLElement;
  private readonly restoreOpener = signal<HTMLElement | undefined>(undefined);
  constructor() {
    const release = this.editor.attach();
    inject(DestroyRef).onDestroy(() => { release(); this.closeSettings(false); this.hide(); });
    effect(() => this.energySourceControl.setValue(this.browse.energySource(), { emitEvent: false }));
    this.energySourceControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(source => this.browse.setEnergySource(source));
    effect(() => this.utilityHistory.active.set(!this.energyConsumption() && (!!this.standardOverview() || this.settingsOpen())));
    effect(() => {
      const active = this.modal.activePortal(), context = this.settingsIdentity();
      untracked(() => {
        if (this.settingsPortal && (active !== this.settingsPortal || context !== this.settingsContext)) this.closeSettings(false);
      });
    });
    effect(() => {
      const confirmation = this.editor.confirmation();
      untracked(() => {
        const previous = this.portal;
        if (confirmation && !previous) {
          this.modalOpener = this.settingsOpener
            ?? (this.document.activeElement instanceof HTMLElement ? this.document.activeElement : undefined);
          this.closeSettings(false);
        }
        this.hide();
        if (confirmation) {
          this.portal = new TemplatePortal(this.confirmation, this.container);
          this.modal.show(this.portal, { blockWorkspace: true });
        } else if (previous) this.restoreOpener.set(this.modalOpener);
      });
    });
    let lastFocus: unknown, lastDashboard: string | undefined;
    afterRenderEffect(() => {
      const opener = this.restoreOpener();
      if (opener && !this.editor.confirmation() && !this.modal.activePortal()) {
        this.restoreOpener.set(undefined);
        if (opener.isConnected && this.checker.isFocusable(opener)) opener.focus();
      }
      const homeReturn = this.returns.focus(), account = this.home.workspace.account(), owner = this.home.owner(), selected = this.home.selected();
      if (homeReturn && account && owner && homeReturn.ownerKey === homeOwnerKey(account.guid, owner)
        && (!homeReturn.reference || selected && homeViewKey(selected.reference) === homeViewKey(homeReturn.reference))) {
        this.returns.focus.set(undefined);
        lastFocus = this.editor.focusRequest(); lastDashboard = this.home.selectedGuid();
        const widget = [...this.element.nativeElement.querySelectorAll<HTMLElement>('[data-widget-id]')].find(item => item.dataset['widgetId'] === homeReturn.widgetId);
        const target = widget?.querySelector<HTMLElement>('[data-home-open], h2') ?? this.element.nativeElement.querySelector<HTMLElement>('#home-title');
        target?.focus({ preventScroll: true });
        this.returns.restoreScroll(homeReturn.scroll);
        return;
      }
      const focus = this.editor.focusRequest();
      const dashboard = this.energyConsumption() ? `energy-consumption:${owner?.guid ?? ''}` : this.home.selectedGuid();
      if (focus !== lastFocus || dashboard !== lastDashboard) {
        lastFocus = focus; lastDashboard = dashboard;
        const root = this.element.nativeElement;
        const widgetGrid = root.querySelector('.home-widget-grid--draft') ?? root;
        const widget = focus?.guid ? [...widgetGrid.querySelectorAll<HTMLElement>('[data-widget-id]')].find(card => card.dataset['widgetId'] === focus.guid) : undefined;
        const widgetTarget = focus?.target === 'widget-editor' ? widget?.querySelector<HTMLElement>('[data-note-field], [data-widget-title]')
          : focus?.target === 'widget' ? widget?.querySelector<HTMLElement>('h2') : focus?.target === 'add-widget' ? root.querySelector<HTMLElement>('#home-add-widget-title') : undefined;
        const target = widgetTarget ?? root.querySelector<HTMLElement>(focus?.target === 'recipe' && this.editor.session()?.mode === 'restore' ? '#home-recipe' : focus?.target === 'name' && this.editor.session()?.mode !== 'view' ? '#home-name' : '#home-title');
        target?.focus();
      }
    });
  }
  openSettings(): void {
    if (!this.home.owner() || this.modal.activePortal()) return;
    this.settingsOpener = this.document.activeElement instanceof HTMLElement ? this.document.activeElement : undefined;
    this.settingsContext = this.settingsIdentity();
    this.settingsOpen.set(true);
    this.settingsPortal = new TemplatePortal(this.settingsPanel, this.container);
    this.modal.show(this.settingsPortal, { blockWorkspace: true });
  }
  selectBreadcrumb(action: string): void {
    if (action !== 'energy-account') {
      void this.navigation.changeFacilityScope({ kind: 'all' });
      return;
    }
    const account = this.home.workspace.account(), owner = this.home.owner();
    if (account && owner?.kind === 'facility') {
      const info: EnergyNavigationInfo = { kind: 'energy-account', accountGuid: account.guid, facilityGuid: owner.guid };
      void this.router.navigate(homeScreenRoute({ kind: 'account', guid: account.guid }, 'energy-consumption'), { info });
    }
  }
  closeSettings(restoreFocus = true): void {
    const portal = this.settingsPortal, opener = this.settingsOpener;
    this.settingsPortal = undefined;
    this.settingsOpener = undefined;
    this.settingsOpen.set(false);
    if (portal && this.modal.activePortal() === portal) this.modal.hide();
    if (restoreFocus && opener) this.restoreOpener.set(opener);
  }
  private hide(): void { if (this.portal && this.modal.activePortal() === this.portal) this.modal.hide(); this.portal = undefined; }
}
