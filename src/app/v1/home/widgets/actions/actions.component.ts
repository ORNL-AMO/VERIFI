import { WorkspaceNavigationService } from '@app/v1/shell/workspace-navigation.service';
import { Component, ElementRef, Injector, afterNextRender, computed, inject, linkedSignal } from '@angular/core';
import type { StatusItem } from '@app/v1/status/status.models';
import { todoContext } from '@app/v1/status/status-labels';
import { WorkspaceStatusService } from '@app/v1/status/workspace-status.service';
import { HomeContext } from '../../context/home-context.service';
import { HomePrintState } from '../../display/home-print-state.service';

@Component({ selector: 'app-home-actions', standalone: false, templateUrl: './actions.component.html', styleUrl: './actions.component.css' })
export class HomeActionsComponent {
  private readonly pageSize = 5;
  readonly home = inject(HomeContext);
  private readonly status = inject(WorkspaceStatusService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  readonly navigation = inject(WorkspaceNavigationService);
  readonly printing = inject(HomePrintState);
  readonly state = computed(() => {
    const state = this.status.state();
    const accountGuid = this.home.workspace.account()?.guid;
    return state === 'ready' && (!accountGuid || this.status.evaluation()?.accountGuid !== accountGuid) ? 'evaluating' : state;
  });
  readonly items = computed(() => {
    const owner = this.home.owner(), account = this.home.workspace.account();
    if (!owner || !account || this.state() !== 'ready') return [];
    const matches = this.status.accountTodos().filter(item => item.entity.accountGuid === account.guid
      && (owner.kind === 'account' || item.entity.facilityGuid === owner.guid));
    return [...matches.filter(item => item.severity === 'error'), ...matches.filter(item => item.severity === 'warning')];
  });

  private readonly ownerKey = computed(() => {
    const owner = this.home.owner();
    return owner ? `${owner.kind}:${owner.guid}` : undefined;
  });
  readonly skipError = linkedSignal<string, string | undefined>({ source: () => this.ownerKey() ?? '', computation: () => undefined });
  readonly canSkipGoalSetup = this.status.canManageWarnings;
  private readonly requestedPage = linkedSignal({ source: this.ownerKey, computation: () => 1 });
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.items().length / this.pageSize)));
  readonly page = computed(() => Math.min(this.pageCount(), this.requestedPage()));
  readonly range = computed(() => ({
    start: (this.page() - 1) * this.pageSize + 1,
    end: Math.min(this.page() * this.pageSize, this.items().length)
  }));
  readonly rows = computed(() => {
    const { start, end } = this.range();
    const items = this.printing.active() ? this.items() : this.items().slice(start - 1, end);
    const singleFacility = this.navigation.isSingleSiteWorkspace();
    const facilities = this.home.owner()?.kind === 'account' && !singleFacility
      ? new Map(this.home.workspace.facilities().map(facility => [facility.guid, facility.name]))
      : undefined;
    return items.map(item => ({
      item,
      context: todoContext(item, singleFacility, facilities),
      href: this.status.destinationHref(item),
      skipCategory: item.code === 'goal.energy.setup' || item.code === 'goal.water.setup' ? this.status.goalSetupToSkip(item) : undefined
    }));
  });

  changePage(direction: -1 | 1): void {
    const page = this.page() + direction;
    if (page >= 1 && page <= this.pageCount()) this.requestedPage.set(page);
  }

  openAction(event: MouseEvent, item: StatusItem): void {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.openDestination(item);
  }

  openDestination(item: StatusItem): void {
    void this.status.navigateTo(item);
  }

  async skipGoalSetup(item: StatusItem): Promise<void> {
    const owner = this.ownerKey();
    this.skipError.set(undefined);
    const skipped = await this.status.skipGoalSetup(item);
    if (this.ownerKey() !== owner) return;
    if (!skipped) {
      this.skipError.set(this.status.warningActionError());
      return;
    }
    afterNextRender(() => {
      const active = this.host.ownerDocument.activeElement;
      if (this.ownerKey() === owner && active === this.host.ownerDocument.body) {
        this.host.querySelector<HTMLElement>('.todo-row, .todo-state--empty')?.focus();
      }
    }, { injector: this.injector });
  }
}
