import { Component, afterRenderEffect, computed, inject, linkedSignal, signal, viewChild, viewChildren } from '@angular/core';
import { Router } from '@angular/router';
import type { MeterSource } from '@data/models/constantsAndTypes';
import type { UtilityVisualizationSource, VisualizationPeriod } from '@domain/visualizations/visualization-definition';
import { homeEnergyConsumption, homeEnergyFiscalYears, homeEnergyHistoryOnLimit, homeEnergyMeters } from '@domain/home/home-energy-consumption';
import type { HomeDisplayDefaults } from '@domain/home/home-dashboard';
import { homeFiscalYears, homeMeasuredRange, validHomeFiscalCalendar, type HomeMonthRange } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { indexHomeUtilityMonths } from '@domain/home/home-utility-month-index';
import { civilDate } from '@domain/visualizations/utility/utility-periods';
import { accountPortfolioRoute, homeScreenRoute } from '@app/v1/routing/workspace-route';
import { HomeContext } from '../../context/home-context.service';
import { homeBrowsePeriodLabel, type HomeFiscalYearOptions } from '../../display/display-controls/display-controls.component';
import { HomeBrowseSession, type EnergyNavigationInfo } from '../../display/home-browse-session.service';
import { HomeUtilityRequests, type HomeUtilityRequest } from '../../display/home-utility-requests.service';
import { EnergyChartComponent } from './energy-chart/energy-chart.component';
import { EnergyFacilityLinkDirective } from './energy-facility-link.directive';

@Component({
  selector: 'app-energy-consumption',
  standalone: false,
  templateUrl: './energy-consumption.component.html',
  styleUrl: './energy-consumption.component.css'
})
export class EnergyConsumptionComponent {
  private readonly home = inject(HomeContext);
  private readonly browse = inject(HomeBrowseSession);
  private readonly requests = inject(HomeUtilityRequests);
  private readonly router = inject(Router);
  private readonly annualEnergyChart = viewChild<EnergyChartComponent>('annualEnergyChart');
  private readonly facilityLinkTargets = viewChildren(EnergyFacilityLinkDirective);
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
  private readonly retry = signal(0);
  private readonly fullRequest = computed(() => this.request());
  private readonly full = this.requests.observe(this.fullRequest, this.retry);
  private readonly fullMonths = computed(() => indexHomeUtilityMonths(this.full()));
  private readonly limitedHistory = computed(() => {
    const inputs = this.inputs(), result = this.full();
    if (inputs && result?.state === 'unsupported' && result.projectionLimit?.observedHistoryByMeter) {
      return homeEnergyHistoryOnLimit(inputs.snapshot, inputs.meters, result.projectionLimit.observedHistoryByMeter);
    }
    return undefined;
  });
  private readonly boundedPeriod = computed(() => {
    const inputs = this.inputs(), history = this.limitedHistory();
    if (!inputs || !history) return;
    const period = this.display().period;
    const months = period?.kind === 'all-history' || period?.kind === 'fiscal-year' ? history.recorded : history.reporting;
    return homeMeasuredRange(inputs.record, months, this.calendarDate, period);
  });
  private readonly boundedRequest = computed(() => {
    const range = this.boundedPeriod()?.range;
    return range && this.request(range, this.energySource());
  });
  private readonly bounded = this.requests.observe(this.boundedRequest, this.retry);
  private readonly boundedMonths = computed(() => indexHomeUtilityMonths(this.bounded()));

  private readonly fiscalYearResult = computed<HomeFiscalYearOptions>(() => {
    const inputs = this.inputs(), response = this.full();
    if (!inputs) return { state: 'loading' as const };
    if (!inputs.meters.length) return homeFiscalYears(inputs.record, []);
    if (!response) return { state: 'loading' as const };
    const history = this.limitedHistory();
    if (history) return homeFiscalYears(inputs.record, history.recorded);
    return response.state === 'ready' || response.state === 'empty'
      ? homeEnergyFiscalYears(inputs.snapshot, inputs.record, inputs.meters, this.fullMonths())
      : { state: 'error' as const, message: 'Calendarized fiscal years could not be calculated.' };
  });
  readonly fiscalYears = linkedSignal<{ key: string; options: HomeFiscalYearOptions }, HomeFiscalYearOptions>({
    source: () => {
      const calendar = this.fiscalCalendar();
      const key = JSON.stringify([this.browse.key(), calendar?.fiscalYear, calendar?.fiscalYearMonth, calendar?.fiscalYearCalendarEnd]);
      return { key, options: this.fiscalYearResult() };
    },
    computation: ({ key, options }, previous) =>
      options.state === 'loading' && previous?.source.key === key && previous.value.state === 'ready'
        ? { ...previous.value, refreshing: true } : options
  });
  readonly state = computed(() => {
    const inputs = this.inputs(), full = this.full();
    if (inputs && !inputs.meters.length) return { state: 'empty' as const, message: 'Add or upload an energy meter to see measured consumption here.' };
    if (!inputs || !full) return { state: 'loading' as const, message: 'Preparing measured energy use…' };
    const period = this.display().period, source = this.energySource(), history = this.limitedHistory();
    if (history) {
      const bounded = this.boundedPeriod(), result = this.bounded();
      if (bounded?.periodIssue) return { state: 'error' as const, message: bounded.periodIssue };
      if (!bounded?.range) return { state: 'empty' as const, message: 'No usable measured energy readings are available for this view.' };
      if (!result) return { state: 'loading' as const, message: 'Preparing measured energy use for the selected dates…' };
      if (result.state !== 'ready' && result.state !== 'empty') return { state: 'error' as const,
        message: result.state === 'unsupported' && result.projectionLimit
          ? 'This date range is too large. Choose a shorter range or select one energy source in Settings.' : result.message };
      return homeEnergyConsumption(inputs.snapshot, inputs.owner, inputs.meters, this.boundedMonths(), undefined, this.calendarDate, period, source,
        { range: bounded.range, history });
    }
    if (full.state !== 'ready' && full.state !== 'empty') return { state: 'error' as const, message: full.message };
    return homeEnergyConsumption(inputs.snapshot, inputs.owner, inputs.meters, this.fullMonths(), undefined, this.calendarDate, period, source);
  });

  private readonly presented = linkedSignal<
    { readonly key: string; readonly state: ReturnType<typeof this.state> },
    { readonly key: string; readonly state: Extract<ReturnType<typeof this.state>, { state: 'ready' }>; readonly periodLabel: string;
      readonly basis: ReturnType<typeof this.energyBasis>; readonly source: MeterSource | null;
      readonly sources: readonly MeterSource[];
      readonly fiscalCalendar: ReturnType<typeof this.fiscalCalendar>; readonly fiscalYear?: number } | undefined
  >({
    source: () => ({ key: this.browse.key(), state: this.state() }),
    computation: ({ key, state }, previous) => state.state === 'ready' ? {
      key, state, periodLabel: this.periodLabel(), basis: this.energyBasis(), source: this.energySource(), fiscalCalendar: this.fiscalCalendar(),
      sources: this.availableSources(), fiscalYear: this.selectedFiscalYear()
    } : state.state === 'loading' && previous?.value?.key === key ? previous.value : undefined
  });
  readonly measured = computed(() => this.presented()?.state);
  readonly measuredPeriodLabel = computed(() => this.presented()?.periodLabel);
  readonly measuredSource = computed(() => this.presented()?.source ?? null);
  readonly measuredSources = computed(() => this.presented()?.sources ?? []);
  readonly measuredContext = computed(() => {
    const presented = this.presented();
    return presented ? `${presented.basis === 'source' ? 'Source energy' : 'Site energy'} · ${presented.source ?? 'All sources'}` : '';
  });
  readonly measuredCalendar = computed(() => this.presented()?.fiscalCalendar);
  readonly measuredYear = computed(() => this.presented()?.fiscalYear);
  readonly refreshing = computed(() => this.state().state === 'loading' && !!this.presented());
  readonly sourcePoints = computed(() => {
    const result = this.measured();
    return result ? [{ key: result.range.start, range: result.range, values: result.sourceTotals }] : [];
  });
  readonly annualChart = computed(() => {
    const presented = this.presented(), owner = this.home.owner();
    const result = presented?.state;
    const groups = result?.annualGroups ?? [], years = result?.annual ?? [];
    if (!presented || !result || owner?.kind !== 'account') return { groups, points: years, facilityLinks: [] };
    const points = years.filter(year => !year.inProgress && year.range.end < this.calendarDate);
    const latest = points.at(-1);
    const display: HomeDisplayDefaults = {
      period: { kind: 'fixed', basis: 'calendar', ...result.range },
      displaySettings: { units: { energy: { kind: 'pinned', value: result.unit } }, energyTreatment: { kind: 'pinned', value: presented.basis } }
    };
    const facilities = groups.map(group => {
      const info: EnergyNavigationInfo = { kind: 'energy-facility', facilityGuid: group.id, accountGuid: owner.guid, display, energySource: presented.source };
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
    let lastReturn = -1;
    afterRenderEffect(() => {
      const navigation = this.router.lastSuccessfulNavigation();
      const info = navigation?.extras.info as EnergyNavigationInfo | undefined;
      const state = this.state().state;
      if (!navigation || navigation.id === lastReturn || info?.kind !== 'energy-account'
        || !this.isAccount() || info.accountGuid !== this.inputs()?.snapshot.account.guid
        || state !== 'ready' && state !== 'empty') return;
      const link = this.facilityLinkTargets().find(candidate => candidate.facilityGuid() === info.facilityGuid);
      if (link) {
        link.focus();
        lastReturn = navigation.id;
      } else if (this.annualEnergyChart()?.focusDataOpener()) {
        lastReturn = navigation.id;
      }
    });
  }

  retryData(): void { this.retry.update(value => value + 1); }

  selectSource(source: MeterSource | null): void {
    if (!source || this.availableSources().includes(source)) this.browse.setEnergySource(source);
  }

  private request(range?: HomeMonthRange, sourceFilter?: MeterSource | null): HomeUtilityRequest | undefined {
    const inputs = this.inputs(), unit = this.energyUnit();
    if (!inputs?.meters.length) return;
    const { snapshot, scope, meters } = inputs;
    const selected = sourceFilter ? meters.filter(meter => meter.source === sourceFilter) : meters;
    const source: UtilityVisualizationSource = { id: 'energy', kind: 'utility', measure: 'energy', dataMode: 'calendarized', groupBy: 'meter',
      aggregation: 'none', selectionMode: 'meter', selection: { kind: 'fixed', resource: 'meter', guids: selected.map(meter => meter.guid) },
      settings: { ...(unit ? { unit: { kind: 'pinned', value: unit } } : {}), energyTreatment: { kind: 'pinned', value: this.energyBasis() } } };
    const period: VisualizationPeriod = range ? { kind: 'fixed', basis: 'calendar', ...range } : { kind: 'all-history' };
    return { feature: 'energy-consumption', accountGuid: snapshot.account.guid, scope, source, period, traceType: 'bar',
      dateContext: { calendarDate: this.calendarDate, includeObservedMonthsOnLimit: !range } };
  }
}
