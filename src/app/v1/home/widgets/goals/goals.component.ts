import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { HomeWidget, HomeAnalysisBinding } from '@domain/home/home-dashboard';
import { homeGoalContext, homeGoalResult } from '@domain/home/home-goals';
import { AnalysisDataSession } from '@app/v1/visualizations/analysis/analysis-data-session.service';
import { CalculationQueue } from '@platform/web-workers/calculation-queue';
import { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
import { accountAnalysisRoute, accountAnalysisWorkbenchRoute, facilityAnalysisWorkbenchRoute, accountSettingsRoute, facilitySettingsRoute } from '@app/v1/routing/workspace-route';
import { HomeContext } from '../../context/home-context.service';

type Result = ReturnType<typeof homeGoalResult> | { state: 'loading' | 'error'; message: string };
const ANALYSIS_ERROR = { state: 'error', message: 'There was an error calculating results for this analysis.' } as const;
const ANALYSIS_LOADING = { state: 'loading', message: 'Calculating current reporting results…' } as const;

@Component({ selector: 'app-home-goals', standalone: false, templateUrl: './goals.component.html', styleUrl: './goals.component.css',
  host: { '[class.home-goal-progress]': 'progressBar()' } })
export class HomeGoalsComponent {
  readonly widget = input.required<HomeWidget>();
  readonly active = input(true);
  readonly progressBar = input(false);
  readonly home = inject(HomeContext);
  private readonly data = inject(AnalysisDataSession);
  private readonly facilityQueue = new CalculationQueue(1);
  readonly results = signal<Readonly<Record<string, Result>>>({});
  private readonly resultVersion = signal<{ contexts: ReturnType<typeof this.contexts>; revision: number } | undefined>(undefined);
  readonly contexts = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner(), widget = this.widget();
    if (!snapshot || !owner) return [];
    const bindings: HomeAnalysisBinding[] = widget.kind === 'goal' ? [widget.binding]
      : widget.kind === 'table' && widget.settings.view === 'facility-progress' && owner.kind === 'account'
        ? snapshot.facilities.filter(f => f.accountId === snapshot.account.guid).flatMap(f =>
          (widget.settings.categories ?? (widget.settings.measure === 'energy' || widget.settings.measure === 'water' ? [widget.settings.measure] : []))
            .map(category => ({ kind: 'reporting' as const, owner: { kind: 'facility' as const, guid: f.guid }, category }))) : [];
    return bindings.map(binding => {
      const context = homeGoalContext(binding, snapshot), scoped = context.owner;
      const analysisRoute = accountAnalysisRoute(snapshot.account.guid);
      const selectedAnalysisRoute = context.analysis && scoped
        ? scoped.kind === 'facility' ? facilityAnalysisWorkbenchRoute(scoped.guid, context.analysis.guid) : accountAnalysisWorkbenchRoute(snapshot.account.guid, context.analysis.guid)
        : undefined;
      return { ...context, bindingKind: binding.kind, key: JSON.stringify(binding), settingsRoute: scoped?.kind === 'facility' ? facilitySettingsRoute(scoped.guid, 'goals') : accountSettingsRoute(snapshot.account.guid, 'goals'),
        analysisRoute: binding.kind === 'exact' ? selectedAnalysisRoute ?? analysisRoute : analysisRoute,
        selectedAnalysisRoute, query: scoped?.kind === 'facility' && !snapshot.account.isSingleFacilityCompany ? { facility: scoped.guid } : {} };
    });
  });
  readonly progressView = computed(() => {
    if (!this.progressBar()) return undefined;
    const contexts = this.contexts();
    const context = contexts[0];
    if (!context) return undefined;
    const version = this.resultVersion();
    const result = version?.contexts === contexts && version.revision === this.home.workspace.revision() ? this.results()[context.key] : undefined;
    const ready = result?.state === 'ready' ? result : undefined;
    const baselineMismatch = context.goal.state === 'ready' && !!context.analysis && context.goal.baseline !== context.analysis.baselineYear;
    const laterMonths = !!ready?.horizon && ready.horizon.getTime() > ready.through.getTime();
    const statusMessage = context.resolved.state === 'setup-required' ? undefined : context.message ?? (result?.state === 'ready' ? undefined : result?.message);
    const attainment = baselineMismatch ? undefined : ready?.towardTarget;
    const fill = attainment === undefined ? undefined : Math.min(100, Math.max(0, attainment));
    return { context, result, ready, baselineMismatch, laterMonths, statusMessage, fill, goalMet: fill === 100 };
  });
  private previousSnapshot?: object;
  private previousIntent = '';
  constructor() {
    effect(cleanup => {
      const contexts = this.contexts(), snapshot = this.home.workspace.snapshot(), revision = this.home.workspace.revision();
      const active = this.active();
      const widget = this.widget();
      const progressBar = this.progressBar();
      const intent = JSON.stringify([widget.kind === 'goal' ? widget.binding : widget.kind === 'table' ? widget.settings : null, this.home.owner(), this.home.selectedGuid(), progressBar]);
      const abort = new AbortController(); cleanup(() => abort.abort());
      if (snapshot !== this.previousSnapshot || intent !== this.previousIntent) this.results.set({});
      this.previousSnapshot = snapshot; this.previousIntent = intent;
      if (!active || !snapshot || !this.home.workspace.isReady()) return;
      this.resultVersion.set({ contexts, revision });
      const pending = contexts.flatMap(context => context.message || !context.analysis || !context.owner
        ? [] : [{ context, analysis: context.analysis, owner: context.owner }]);
      this.results.set(Object.fromEntries(pending.map(({ context }) => [context.key, ANALYSIS_LOADING])));
      for (const { context, owner, analysis } of pending) {
        const source = { id: 'goal', kind: 'analysis' as const, mode: 'result' as const, analysisGuid: analysis.guid, measure: 'rolling-improvement' as const, aggregation: 'none' as const };
        const request: VisualizationSourceRequest = { identity: { accountGuid: snapshot.account.guid, workspaceRevision: revision,
          definitionGuid: JSON.stringify(['home-goal', this.home.selectedGuid(), this.widget(), context.key]), definitionRevision: 1,
          sourceId: source.id, requestId: context.key, scope: owner.kind === 'facility' ? { kind: 'facility', facilityGuid: owner.guid, facilityGuids: [owner.guid] }
            : { kind: 'portfolio', facilityGuids: snapshot.facilities.filter(f => f.accountId === snapshot.account.guid).map(f => f.guid) } },
          source, chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'line', stack: 'none' },
          period: { kind: 'all-history' }, comparison: { kind: 'none' }, series: [], dateContext: { calendarDate: new Date().toISOString().slice(0, 10) } };
        const acquire = () => this.data.acquire(request, abort.signal);
        // Limit preparation as well as worker demand when a table has many facilities.
        const calculation = widget.kind === 'table' ? this.facilityQueue.run(abort.signal, acquire) : acquire();
        void calculation.then(result => {
          if (abort.signal.aborted || snapshot !== this.home.workspace.snapshot()) return;
          this.results.update(values => ({ ...values, [context.key]: result.state === 'ready'
            ? homeGoalResult(result.value, context.goal.state === 'ready' ? context.goal.target : undefined, progressBar)
            : ANALYSIS_ERROR }));
        }).catch(() => {
          if (!abort.signal.aborted) this.results.update(values => ({ ...values, [context.key]: ANALYSIS_ERROR }));
        });
      }
    });
  }
}
