import { Component, computed, inject, viewChildren } from '@angular/core';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { HomeEditor } from '../home-editor.service';
import { HomePrintState } from '../home-print-state.service';
import { HomeWidget } from '@domain/home/home-dashboard';
import { homeWidgetView } from '../home-widget-view';
import { HomeGoalsComponent } from '../goals/goals.component';

@Component({ selector: 'app-home-widget-board', standalone: false, templateUrl: './widget-board.component.html', styleUrls: ['./widget-board.component.css'] })
export class HomeWidgetBoardComponent {
  readonly editor = inject(HomeEditor);
  readonly home = this.editor.home;
  readonly printing = inject(HomePrintState);
  readonly editing = computed(() => !this.printing.active() && this.editor.session()?.mode === 'edit');
  readonly builtInHome = computed(() => {
    const selected = this.home.selected();
    return !this.editing() && !selected?.record && selected?.reference.kind === 'built-in' && selected.reference.template === 'home';
  });
  readonly shortcuts = this.home.shortcutChoices;
  readonly views = computed(() => {
    const session = this.editor.session(), snapshot = this.home.workspace.snapshot();
    if (this.editing() && session?.definition && snapshot)
      return session.definition.widgets.map(widget => homeWidgetView(session.baseline ?? { accountId: session.accountGuid }, widget, snapshot, session.repairPaths, this.shortcuts()));
    return this.home.widgetShells();
  });
  readonly landing = computed(() => {
    if (!this.builtInHome()) return undefined;
    const views = this.views();
    const todos = views.find(view => view.widget.id === 'HOME.actions');
    if (!todos) return undefined;
    return {
      todos,
      goals: views.filter(view => view.widget.kind === 'goal'),
      remaining: views.filter(view => view !== todos && view.widget.kind !== 'goal')
    };
  });
  private readonly goalCards = viewChildren(HomeGoalsComponent);
  readonly utilityReportingThrough = computed(() => {
    const goalCount = this.landing()?.goals.length ?? 0;
    const cards = this.goalCards();
    if (cards.length < goalCount) return 'pending' as const;
    // Home presents the energy goal first, with water as the fallback reporting period.
    for (const card of cards) {
      const through = card.reportingThrough();
      if (through !== undefined) return through;
    }
    return undefined;
  });
  drop(event: CdkDragDrop<unknown>): void { if (this.editing() && this.editor.canEdit()) this.editor.moveWidget(event.item.data as string, event.currentIndex); }
  change(value: { readonly widget: HomeWidget; readonly repairPaths?: readonly string[] }): void { this.editor.updateWidget(value.widget, value.repairPaths); }
}
