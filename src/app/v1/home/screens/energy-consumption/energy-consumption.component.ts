import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { HomeWidget } from '@domain/home/home-dashboard';
import type { UtilityVisualizationSource } from '@domain/visualizations/visualization-definition';
import { homeEnergyConsumption, homeEnergyMeters } from '@domain/home/home-energy-consumption';
import { homeFiscalYears, homeObservedUtilityMonths } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { resolveReportingAnalysis } from '@domain/visualizations/analysis/reporting-analysis';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import { accountPortfolioRoute, facilityMeterRoute, homeScreenRoute } from '@app/v1/routing/workspace-route';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { HomeContext } from '../../context/home-context.service';
import { HomeBrowseSession, type EnergyNavigationInfo } from '../../display/home-browse-session.service';
import { HomePrintState } from '../../display/home-print-state.service';
import { homeWidgetView } from '../../widgets/home-widget-view';

type Measures = { readonly energy: VisualizationSourceResolution; readonly cost?: VisualizationSourceResolution };

@Component({
  selector: 'app-energy-consumption',
  standalone: false,
  templateUrl: './energy-consumption.component.html',
  styleUrl: './energy-consumption.component.css'
})
export class EnergyConsumptionComponent {
  private readonly home = inject(HomeContext);
  private readonly browse = inject(HomeBrowseSession);
  private readonly registry = inject(PreviewRegistry);
  private readonly router = inject(Router);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly printing = inject(HomePrintState);
  readonly isAccount = computed(() => this.home.owner()?.kind === 'account');
  private readonly calendarDate = civilDate(new Date());
  private readonly display = this.browse.effective;
  private readonly inputs = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    if (!snapshot || !owner) return;
    const record = owner.kind === 'account' ? snapshot.account : snapshot.facilities.find(facility => facility.guid === owner.guid);
    if (!record) return;
    return { snapshot, owner, record, meters: homeEnergyMeters(snapshot, owner), scope: homeUtilityScope(owner, snapshot) };
  });
  private readonly energyUnit = computed(() => {
    const unit = this.display().displaySettings?.units?.['energy'];
    return unit?.kind === 'pinned' ? unit.value : this.inputs()?.record.energyUnit;
  });
  private readonly energyBasis = computed(() => {
    const basis = this.display().displaySettings?.energyTreatment;
    return basis?.kind === 'pinned' ? basis.value : this.inputs()?.record.energyIsSource ? 'source' : 'site';
  });
  readonly basisLabel = computed(() => this.energyBasis() === 'source' ? 'Source energy' : 'Site energy');
  private readonly request = computed(() => {
    const inputs = this.inputs(), unit = this.energyUnit(), basis = this.energyBasis();
    return inputs && { inputs, unit, basis, revision: this.home.workspace.revision() };
  });
  private readonly retry = signal(0);
  private readonly response = signal<{ request: NonNullable<ReturnType<typeof this.request>>; values?: Measures; error?: string } | undefined>(undefined);
  readonly fiscalYears = computed(() => {
    const inputs = this.inputs(), response = this.response();
    if (!inputs) return { state: 'loading' as const };
    if (!inputs.meters.length) return homeFiscalYears(inputs.record, []);
    if (!response || response.request !== this.request()) return { state: 'loading' as const };
    return response.values ? homeFiscalYears(inputs.record, homeObservedUtilityMonths([response.values.energy]))
      : { state: 'error' as const, message: 'Calendarized fiscal years could not be calculated.' };
  });
  readonly state = computed(() => {
    const inputs = this.inputs(), request = this.request(), response = this.response();
    if (inputs && !inputs.meters.length) return { state: 'empty' as const, message: 'Add or upload an energy meter to see measured consumption here.' };
    if (!request || response?.request !== request) return { state: 'loading' as const, message: 'Preparing measured energy use…' };
    if (!response.values) return { state: 'error' as const, message: response.error ?? 'Measured energy use could not be prepared.' };
    return homeEnergyConsumption(request.inputs.snapshot, request.inputs.owner, request.inputs.meters,
      response.values.energy, response.values.cost, this.calendarDate, this.display().period);
  });
  readonly measured = computed(() => { const state = this.state(); return state.state === 'ready' ? state : undefined; });
  private readonly reportingOwner = computed(() => {
    const owner = this.home.owner();
    return owner && JSON.stringify([this.home.workspace.sessionRevision(), owner.kind, owner.guid]);
  });
  private readonly startedReportingFor = signal<string | undefined>(undefined);
  readonly reportingActive = computed(() => {
    const owner = this.reportingOwner();
    return !!owner && this.startedReportingFor() === owner;
  });
  readonly costUnavailable = computed(() => this.response()?.values?.cost?.state === 'error' || this.response()?.values?.cost?.state === 'unsupported');
  readonly sourcePoints = computed(() => {
    const result = this.measured();
    return result ? [{ key: result.range.start, range: result.range, values: result.sourceTotals }] : [];
  });
  readonly detailRows = computed(() => {
    const inputs = this.inputs(), result = this.measured();
    if (!inputs || !result) return [];
    const { snapshot, owner } = inputs;
    return result.details.map(row => {
      if (owner.kind === 'facility') return { ...row, route: facilityMeterRoute(owner.guid, row.id, 'readings'), info: undefined };
      const info: EnergyNavigationInfo = { kind: 'energy-facility', facilityGuid: row.id, accountGuid: snapshot.account.guid,
        display: { period: { kind: 'fixed', basis: 'calendar', ...result.range },
          displaySettings: { units: { energy: { kind: 'pinned', value: result.unit } }, energyTreatment: { kind: 'pinned', value: this.energyBasis() } } } };
      return { ...row, route: homeScreenRoute({ kind: 'facility', guid: row.id }, 'energy-consumption'), info };
    });
  });
  readonly meterSetup = computed(() => {
    const inputs = this.inputs();
    if (!inputs) return;
    const { snapshot, owner } = inputs;
    return { route: accountPortfolioRoute(snapshot.account.guid, 'meters'),
      query: owner.kind === 'facility' && !snapshot.account.isSingleFacilityCompany ? { facility: owner.guid } : {} };
  });
  readonly facilityLinks = computed(() => {
    const inputs = this.inputs();
    if (inputs?.owner.kind !== 'account') return [];
    return inputs.snapshot.facilities.filter(facility => facility.accountId === inputs.snapshot.account.guid).map(facility => ({
      id: facility.guid, name: facility.name, route: homeScreenRoute({ kind: 'facility', guid: facility.guid }, 'energy-consumption')
    }));
  });
  readonly analysis = computed(() => {
    const inputs = this.inputs();
    if (!inputs) return;
    const { owner, snapshot } = inputs;
    const binding = { kind: 'reporting' as const, owner, category: 'energy' as const };
    const goal: HomeWidget = { id: 'energy-consumption-goal', kind: 'goal', visibility: 'always', size: 'half', binding };
    const facilities: HomeWidget = { id: 'energy-consumption-facility-progress', kind: 'table', visibility: 'always', size: 'full',
      settings: { view: 'facility-progress', measure: 'energy', period: 'latest-result' } };
    const selected = resolveReportingAnalysis(binding, snapshot);
    const chart: HomeWidget = { id: 'energy-consumption-reporting-use', kind: 'built-in-chart', visibility: 'always', size: 'full', inherit: [], overrides: {},
      reference: { kind: 'built-in', recipe: 'reporting-energy-actual-calculated', version: 1, owner } };
    return { goal, facilities: owner.kind === 'account' && snapshot.facilities.length ? facilities : undefined,
      selected: selected.state === 'ready' ? selected.analysis : undefined,
      use: selected.state === 'ready' ? homeWidgetView({ accountId: snapshot.account.guid }, chart, snapshot) : undefined };
  });

  constructor() {
    effect(cleanup => {
      const request = this.request(), retry = this.retry();
      this.response.set(undefined);
      if (!request?.inputs.meters.length) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      void this.acquire(request, retry, controller.signal).then(values => {
        if (!controller.signal.aborted) this.response.set({ request, values });
      }).catch(error => {
        if (!controller.signal.aborted) this.response.set({ request, error: error instanceof Error ? error.message : undefined });
      });
    });
    afterRenderEffect(cleanup => {
      const owner = this.reportingOwner();
      if (!owner || this.reportingActive() || this.state().state === 'loading') return;
      // Yield after rendering measured energy before starting preparation for the reporting workers.
      const start = setTimeout(() => this.startedReportingFor.set(owner), 0);
      cleanup(() => clearTimeout(start));
    });
    let lastReturn = -1;
    afterRenderEffect(() => {
      const navigation = this.router.lastSuccessfulNavigation();
      const info = navigation?.extras.info as EnergyNavigationInfo | undefined;
      const state = this.state().state;
      if (!navigation || navigation.id === lastReturn || info?.kind !== 'energy-account'
        || !this.isAccount() || info.accountGuid !== this.inputs()?.snapshot.account.guid
        || state !== 'ready' && state !== 'empty') return;
      const link = [...this.element.nativeElement.querySelectorAll<HTMLElement>('[data-energy-facility]')]
        .find(candidate => candidate.dataset['energyFacility'] === info.facilityGuid);
      if (!link) return;
      lastReturn = navigation.id;
      link.focus();
    });
  }

  retryData(): void { this.retry.update(value => value + 1); }

  private async acquire(model: NonNullable<ReturnType<typeof this.request>>, retry: number, signal: AbortSignal): Promise<Measures> {
    const { inputs: { snapshot, scope, meters, owner }, unit, basis, revision } = model;
    const provider = this.registry.provider('utility');
    if (!provider) throw new Error('Measured energy calculations are unavailable.');
    const definitionGuid = JSON.stringify(['energy-consumption', owner, unit, basis, retry]);
    const resolve = (measure: 'energy' | 'cost') => {
      const source: UtilityVisualizationSource = { id: measure, kind: 'utility', measure, dataMode: 'calendarized', groupBy: 'meter',
        aggregation: 'none', selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: meters.map(meter => meter.guid) },
        ...(measure === 'energy' ? { settings: { ...(unit ? { unit: { kind: 'pinned', value: unit } } : {}), energyTreatment: { kind: 'pinned', value: basis } } } : {}) };
      const request: VisualizationSourceRequest = { source, identity: { accountGuid: snapshot.account.guid, workspaceRevision: revision,
        definitionGuid, definitionRevision: 1, requestId: definitionGuid, scope, sourceId: source.id },
        chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'bar', stack: 'none' },
        period: { kind: 'all-history' }, comparison: { kind: 'none' }, series: [], dateContext: { calendarDate: this.calendarDate } };
      return provider.resolve(request, signal);
    };
    const [energy, cost] = await Promise.all([resolve('energy'), resolve('cost')]);
    if (energy.state !== 'ready' && energy.state !== 'empty') throw new Error(energy.message);
    return { energy, cost };
  }
}
