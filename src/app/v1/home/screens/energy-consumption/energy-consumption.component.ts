import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { MeterSource } from '@data/models/constantsAndTypes';
import type { UtilityVisualizationSource } from '@domain/visualizations/visualization-definition';
import { homeEnergyConsumption, homeEnergyFiscalYears, homeEnergyHistoryOnLimit, homeEnergyMeters } from '@domain/home/home-energy-consumption';
import type { HomeDisplayDefaults } from '@domain/home/home-dashboard';
import { homeFiscalYears, homeMeasuredRange, validHomeFiscalCalendar, type HomeMonthRange } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import type { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import { accountPortfolioRoute, homeScreenRoute } from '@app/v1/routing/workspace-route';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { HomeContext } from '../../context/home-context.service';
import { homeBrowsePeriodLabel } from '../../display/display-controls/display-controls.component';
import { HomeBrowseSession, type EnergyNavigationInfo } from '../../display/home-browse-session.service';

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
  readonly isAccount = computed(() => this.home.owner()?.kind === 'account');
  private readonly calendarDate = civilDate(new Date());
  private readonly display = this.browse.effective;
  readonly energySource = this.browse.energySource;
  readonly periodLabel = computed(() => homeBrowsePeriodLabel(this.display().period));
  private readonly inputs = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    if (!snapshot || !owner) return;
    const record = owner.kind === 'account' ? snapshot.account : snapshot.facilities.find(facility => facility.guid === owner.guid);
    if (!record) return;
    return { snapshot, owner, record, meters: homeEnergyMeters(snapshot, owner), scope: homeUtilityScope(owner, snapshot) };
  });
  readonly availableSources = computed(() => [...new Set(this.inputs()?.meters.map(meter => meter.source))].sort());
  readonly fiscalCalendar = computed(() => {
    const record = this.inputs()?.record;
    return validHomeFiscalCalendar(record) ? record : undefined;
  });
  readonly selectedFiscalYear = computed(() => {
    const period = this.display().period;
    return period?.kind === 'fiscal-year' ? period.year : undefined;
  });
  private readonly energyUnit = computed(() => {
    const unit = this.display().displaySettings?.units?.['energy'];
    return unit?.kind === 'pinned' ? unit.value : this.inputs()?.record.energyUnit;
  });
  private readonly energyBasis = computed(() => {
    const basis = this.display().displaySettings?.energyTreatment;
    return basis?.kind === 'pinned' ? basis.value : this.inputs()?.record.energyIsSource ? 'source' : 'site';
  });
  private readonly request = computed(() => {
    const inputs = this.inputs(), unit = this.energyUnit(), basis = this.energyBasis();
    return inputs && { inputs, unit, basis, revision: this.home.workspace.revision() };
  });
  private readonly retry = signal(0);
  private readonly response = signal<{ request: NonNullable<ReturnType<typeof this.request>>;
    energy?: VisualizationSourceResolution; history?: ReturnType<typeof homeEnergyHistoryOnLimit>; error?: string } | undefined>(undefined);
  private readonly boundedPeriod = computed(() => {
    const request = this.request(), response = this.response();
    if (!request || request !== response?.request || !response.history) return;
    const period = this.display().period;
    const months = period?.kind === 'all-history' || period?.kind === 'fiscal-year' ? response.history.recorded : response.history.reporting;
    return { request, history: response.history, ...homeMeasuredRange(request.inputs.record, months, this.calendarDate, period) };
  });
  private readonly boundedRequest = computed(() => {
    const period = this.boundedPeriod();
    if (!period?.range) return;
    return { request: period.request, range: period.range, source: this.energySource() };
  });
  private readonly boundedResponse = signal<{ request: NonNullable<ReturnType<typeof this.boundedRequest>>;
    energy?: VisualizationSourceResolution; error?: string } | undefined>(undefined);
  readonly fiscalYears = computed(() => {
    const inputs = this.inputs(), response = this.response();
    if (!inputs) return { state: 'loading' as const };
    if (!inputs.meters.length) return homeFiscalYears(inputs.record, []);
    if (!response || response.request !== this.request()) return { state: 'loading' as const };
    if (response.history) return homeFiscalYears(inputs.record, response.history.recorded);
    return response.energy ? homeEnergyFiscalYears(inputs.snapshot, inputs.record, inputs.meters, response.energy)
      : { state: 'error' as const, message: 'Calendarized fiscal years could not be calculated.' };
  });
  readonly state = computed(() => {
    const inputs = this.inputs(), request = this.request(), response = this.response();
    if (inputs && !inputs.meters.length) return { state: 'empty' as const, message: 'Add or upload an energy meter to see measured consumption here.' };
    if (!request || response?.request !== request) return { state: 'loading' as const, message: 'Preparing measured energy use…' };
    if (response.history) {
      const period = this.boundedPeriod(), bounded = this.boundedRequest(), result = this.boundedResponse();
      if (period?.periodIssue) return { state: 'error' as const, message: period.periodIssue };
      if (!bounded) return { state: 'empty' as const, message: 'No usable measured energy readings are available for this view.' };
      if (result?.request !== bounded) return { state: 'loading' as const, message: 'Preparing measured energy use for the selected dates…' };
      if (!result.energy) return { state: 'error' as const, message: result.error ?? 'Measured energy use could not be prepared.' };
      return homeEnergyConsumption(request.inputs.snapshot, request.inputs.owner, request.inputs.meters, result.energy, undefined,
        this.calendarDate, this.display().period, bounded.source, { range: bounded.range, history: response.history });
    }
    if (!response.energy) return { state: 'error' as const, message: response.error ?? 'Measured energy use could not be prepared.' };
    return homeEnergyConsumption(request.inputs.snapshot, request.inputs.owner, request.inputs.meters,
      response.energy, undefined, this.calendarDate, this.display().period, this.energySource());
  });
  readonly measured = computed(() => { const state = this.state(); return state.state === 'ready' ? state : undefined; });
  readonly sourcePoints = computed(() => {
    const result = this.measured();
    return result ? [{ key: result.range.start, range: result.range, values: result.sourceTotals }] : [];
  });
  readonly annualChart = computed(() => {
    const result = this.measured(), owner = this.home.owner();
    const groups = result?.annualGroups ?? [], years = result?.annual ?? [];
    if (!result || owner?.kind !== 'account') return { groups, points: years, facilityLinks: [] };
    const points = years.filter(year => !year.inProgress && year.range.end < this.calendarDate);
    const latest = points.at(-1);
    const display: HomeDisplayDefaults = {
      period: { kind: 'fixed', basis: 'calendar', ...result.range },
      displaySettings: { units: { energy: { kind: 'pinned', value: result.unit } }, energyTreatment: { kind: 'pinned', value: this.energyBasis() } }
    };
    const energySource = this.energySource();
    const facilities = groups.map(group => {
      const info: EnergyNavigationInfo = { kind: 'energy-facility', facilityGuid: group.id, accountGuid: owner.guid, display, energySource };
      return { ...group, link: { route: homeScreenRoute({ kind: 'facility', guid: group.id }, 'energy-consumption'), info } };
    });
    if (!latest) return { groups: facilities, points, facilityLinks: facilities };

    const order = groups.map((_, index) => ({ index, usage: latest.values[index].value ?? -Infinity }))
      .sort((a, b) => a.usage === b.usage ? 0 : b.usage - a.usage);
    return {
      groups: order.map(({ index }) => facilities[index]),
      facilityLinks: [],
      points: points.map(point => ({ ...point, values: order.map(({ index }) => point.values[index]) }))
    };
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

  constructor() {
    effect(cleanup => {
      const request = this.request(), retry = this.retry();
      this.response.set(undefined);
      if (!request?.inputs.meters.length) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      void this.acquire(request, retry, controller.signal).then(energy => {
        if (controller.signal.aborted) return;
        if (energy.state === 'unsupported' && energy.projectionLimit?.observedHistoryByMeter) {
          const history = homeEnergyHistoryOnLimit(request.inputs.snapshot, request.inputs.meters, energy.projectionLimit.observedHistoryByMeter);
          this.response.set({ request, history });
        } else if (energy.state === 'ready' || energy.state === 'empty') this.response.set({ request, energy });
        else this.response.set({ request, error: energy.message });
      }).catch(error => {
        if (!controller.signal.aborted) this.response.set({ request, error: error instanceof Error ? error.message : undefined });
      });
    });
    effect(cleanup => {
      const request = this.boundedRequest(), retry = this.retry();
      this.boundedResponse.set(undefined);
      if (!request) return;
      const controller = new AbortController();
      cleanup(() => controller.abort());
      void this.acquire(request.request, retry, controller.signal, request).then(energy => {
        if (controller.signal.aborted) return;
        if (energy.state === 'ready' || energy.state === 'empty') this.boundedResponse.set({ request, energy });
        else this.boundedResponse.set({ request, error: energy.state === 'unsupported' && energy.projectionLimit
          ? 'This date range is too large. Choose a shorter range or select one energy source in Settings.' : energy.message });
      }).catch(error => {
        if (!controller.signal.aborted) this.boundedResponse.set({ request, error: error instanceof Error ? error.message : undefined });
      });
    });
    let lastReturn = -1;
    afterRenderEffect(() => {
      const navigation = this.router.lastSuccessfulNavigation();
      const info = navigation?.extras.info as EnergyNavigationInfo | undefined;
      const state = this.state().state;
      if (!navigation || navigation.id === lastReturn || info?.kind !== 'energy-account'
        || !this.isAccount() || info.accountGuid !== this.inputs()?.snapshot.account.guid
        || state !== 'ready' && state !== 'empty') return;
      const screen = this.element.nativeElement;
      const link = [...screen.querySelectorAll<HTMLElement>('[data-energy-facility]')]
        .find(candidate => candidate.dataset['energyFacility'] === info.facilityGuid);
      const target = link ?? screen.querySelector<HTMLElement>('[aria-labelledby="energy-annual-heading"] button[aria-haspopup="dialog"]');
      if (!target) return;
      lastReturn = navigation.id;
      target.focus();
    });
  }

  retryData(): void { this.retry.update(value => value + 1); }

  selectSource(source: MeterSource | null): void { this.browse.setEnergySource(source); }

  private async acquire(model: NonNullable<ReturnType<typeof this.request>>, retry: number, signal: AbortSignal,
    bounded?: { readonly range: HomeMonthRange; readonly source: MeterSource | null }): Promise<VisualizationSourceResolution> {
    const { inputs: { snapshot, scope, meters, owner }, unit, basis, revision } = model;
    const provider = this.registry.provider('utility');
    if (!provider) throw new Error('Measured energy calculations are unavailable.');
    const definitionGuid = JSON.stringify(['energy-consumption', owner, unit, basis, retry, bounded?.range, bounded?.source]);
    const selected = bounded?.source ? meters.filter(meter => meter.source === bounded.source) : meters;
    const source: UtilityVisualizationSource = { id: 'energy', kind: 'utility', measure: 'energy', dataMode: 'calendarized', groupBy: 'meter',
      aggregation: 'none', selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: selected.map(meter => meter.guid) },
      settings: { ...(unit ? { unit: { kind: 'pinned', value: unit } } : {}), energyTreatment: { kind: 'pinned', value: basis } } };
    const request: VisualizationSourceRequest = { source, identity: { accountGuid: snapshot.account.guid, workspaceRevision: revision,
      definitionGuid, definitionRevision: 1, requestId: definitionGuid, scope, sourceId: source.id },
      chart: { kind: 'time-series', interval: 'monthly', defaultTraceType: 'bar', stack: 'none' },
      period: bounded ? { kind: 'fixed', basis: 'calendar', start: bounded.range.start, end: bounded.range.end } : { kind: 'all-history' },
      comparison: { kind: 'none' }, series: [], dateContext: { calendarDate: this.calendarDate, includeObservedMonthsOnLimit: !bounded } };
    if (!selected.length) return { state: 'empty', identity: request.identity, periods: [], message: 'No meters use this energy source.' };
    return provider.resolve(request, signal);
  }
}
