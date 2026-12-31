import { Component, DestroyRef, Input, computed, inject, output, signal } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConvertValue } from '@domain/calculations/conversions/convertValue';
import type { HomeDisplayDefaults, HomeDisplayKey } from '@domain/home/home-dashboard';

export interface HomeDisplayRaw {
  period: 'base' | 'all-history' | 'fixed' | 'fiscal-year' | 'retained' | 'rolling-latest' | 'rolling-calendar';
  start: string; end: string; fiscalYear: number | null;
  energy: string; volume: string; energyTreatment: '' | 'owner' | 'site' | 'source'; emissionsTreatment: '' | 'market' | 'location';
  inheritPeriod: boolean; inheritUnits: boolean; inheritEnergy: boolean; inheritEmissions: boolean;
}
export interface HomeDisplayDraft { readonly raw: HomeDisplayRaw; readonly valid: boolean; readonly value: HomeDisplayDefaults; readonly inherit: readonly HomeDisplayKey[]; }
export type HomeBrowseDisplayDefaults = Pick<HomeDisplayRaw, 'energy' | 'volume'> & {
  readonly energyTreatment: 'site' | 'source';
  readonly displayEmissions: boolean;
  readonly energyOnly?: boolean;
};
export type HomeFiscalYearOptions = { readonly state: 'loading' } | { readonly state: 'error'; readonly message: string }
  | { readonly state: 'ready'; readonly years: readonly number[]; readonly refreshing?: boolean };
export interface HomeDisplayControlContext {
  readonly key: string; readonly value: HomeDisplayDefaults; readonly inherit?: readonly HomeDisplayKey[];
  readonly draft?: HomeDisplayDraft; readonly disabled: boolean; readonly browseDefaults?: HomeBrowseDisplayDefaults; readonly fiscalYears?: HomeFiscalYearOptions;
}
const latestMonths = { value: 'rolling-latest', label: 'Last 12 months' } as const;
const customDates = [{ value: 'all-history', label: 'All history' }, { value: 'fixed', label: 'Selected months' }] as const;
const browseDates = [latestMonths, { value: 'fiscal-year', label: 'By Fiscal Year' }, ...customDates] as const;
const currentDateRange = { value: 'retained', label: 'Current date range' } as const;
const widgetDates = [latestMonths, { value: 'rolling-calendar', label: 'Last 12 completed calendar months' }, ...customDates] as const;
let nextControl = 0;
@Component({ selector: 'app-home-display-controls', standalone: false, templateUrl: './display-controls.component.html', styleUrl: './display-controls.component.css' })
export class HomeDisplayControlsComponent {
  readonly changed = output<HomeDisplayDraft>();
  readonly id = `home-display-${++nextControl}`;
  readonly state = signal<HomeDisplayControlContext | undefined>(undefined);
  readonly feedback = signal('');
  readonly unitOptions = (['energy', 'volume'] as const).map(quantity => {
    const converter = new ConvertValue(undefined, '', '');
    const measure = converter._measures[quantity] as Record<string, Record<string, unknown>> | undefined;
    return { quantity, values: [...new Set(Object.values(measure ?? {}).flatMap(system => Object.keys(system)))].filter(unit => converter.getUnit(unit)?.measure === quantity) };
  });
  readonly visibleUnitOptions = computed(() => this.state()?.browseDefaults?.energyOnly
    ? this.unitOptions.filter(option => option.quantity === 'energy') : this.unitOptions);
  readonly form = new FormGroup({
    period: new FormControl<HomeDisplayRaw['period']>('base', { nonNullable: true }), start: new FormControl('', { nonNullable: true }), end: new FormControl('', { nonNullable: true }),
    fiscalYear: new FormControl<number | null>(null),
    energy: new FormControl('', { nonNullable: true }), volume: new FormControl('', { nonNullable: true }),
    energyTreatment: new FormControl<HomeDisplayRaw['energyTreatment']>('', { nonNullable: true }), emissionsTreatment: new FormControl<HomeDisplayRaw['emissionsTreatment']>('', { nonNullable: true }),
    inheritPeriod: new FormControl(false, { nonNullable: true }), inheritUnits: new FormControl(false, { nonNullable: true }),
    inheritEnergy: new FormControl(false, { nonNullable: true }), inheritEmissions: new FormControl(false, { nonNullable: true })
  });
  readonly raw = signal(this.form.getRawValue());
  readonly availableFiscalYears = computed(() => {
    const options = this.state()?.fiscalYears;
    return options?.state === 'ready' ? options.years : [];
  });
  readonly unavailableFiscalYear = computed(() => {
    const context = this.state(), period = context?.value.period;
    return context?.fiscalYears?.state === 'ready' && period?.kind === 'fiscal-year' && !context.fiscalYears.years.includes(period.year)
      ? period.year : undefined;
  });
  readonly dateOptions = computed(() => {
    const context = this.state(), period = context?.value.period;
    const dates = context?.browseDefaults ? browseDates : widgetDates;
    const represented = period && (period.kind === 'fixed' || period.kind === 'all-history'
      || (context?.browseDefaults && browsingPeriod(period) !== 'retained'));
    return period && !represented
      ? [...dates, context?.browseDefaults ? currentDateRange : { value: 'retained' as const, label: 'Retain existing period' }] : dates;
  });
  readonly displayed = computed(() => {
    const raw = this.raw(), context = this.state();
    return context?.browseDefaults ? {
      ...browsingRaw(raw, context.browseDefaults, context.value.period),
      fiscalYear: raw.fiscalYear !== null && this.availableFiscalYears().includes(raw.fiscalYear) ? raw.fiscalYear : null
    } : raw;
  });
  @Input({ required: true }) set context(context: HomeDisplayControlContext) {
    this.state.set(context);
    const raw = context.draft?.raw ?? homeDisplayRaw(context.value, context.inherit, !!context.browseDefaults);
    this.raw.set(raw);
    this.form.setValue(this.displayed(), { emitEvent: false });
    this.feedback.set(context.draft?.valid === false ? invalidDatesMessage(raw) : '');
    context.disabled ? this.form.disable({ emitEvent: false }) : this.form.enable({ emitEvent: false });
  }
  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => {
      const context = this.state(); if (!context || context.disabled) return;
      const input = this.form.getRawValue();
      const previous = this.raw(), displayed = this.displayed();
      // Changing one visible choice must not turn untouched live defaults into pinned overrides.
      const raw = context.browseDefaults ? { ...input,
        period: input.period === displayed.period ? previous.period : input.period,
        fiscalYear: input.period === displayed.period && input.fiscalYear === displayed.fiscalYear ? previous.fiscalYear : input.fiscalYear,
        energy: input.energy === displayed.energy ? previous.energy : input.energy,
        volume: input.volume === displayed.volume ? previous.volume : input.volume,
        energyTreatment: input.energyTreatment === displayed.energyTreatment ? previous.energyTreatment : input.energyTreatment,
        emissionsTreatment: input.emissionsTreatment === displayed.emissionsTreatment ? previous.emissionsTreatment : input.emissionsTreatment
      } : input;
      const draft = homeDisplayDraft(raw, context.value, this.availableFiscalYears());
      this.raw.set(raw); this.feedback.set(draft.valid ? '' : invalidDatesMessage(raw));
      this.changed.emit(draft);
    });
  }
}
function browsingPeriod(period: HomeDisplayDefaults['period']): HomeDisplayRaw['period'] {
  if (!period) return 'rolling-latest';
  if (period.kind === 'fiscal-year') return 'fiscal-year';
  return period.kind === 'rolling' && period.anchor === 'latest-data' && period.unit === 'month' && period.count === 12 && period.basis === 'calendar' && !period.includeIncomplete
    ? 'rolling-latest'
    : 'retained';
}
export function homeBrowsePeriodLabel(period: HomeDisplayDefaults['period']): string {
  if (period?.kind === 'fiscal-year') return `FY ${period.year}`;
  const selection = period?.kind === 'fixed' || period?.kind === 'all-history' ? period.kind : browsingPeriod(period);
  return browseDates.find(date => date.value === selection)?.label ?? currentDateRange.label;
}
function browsingRaw(raw: HomeDisplayRaw, defaults: HomeBrowseDisplayDefaults, period: HomeDisplayDefaults['period']): HomeDisplayRaw {
  return { ...raw,
    period: raw.period === 'base' || raw.period === 'retained' ? browsingPeriod(period) : raw.period,
    energy: !raw.energy || raw.energy === 'owner' ? defaults.energy : raw.energy,
    volume: !raw.volume || raw.volume === 'owner' ? defaults.volume : raw.volume,
    energyTreatment: !raw.energyTreatment || raw.energyTreatment === 'owner' ? defaults.energyTreatment : raw.energyTreatment,
    emissionsTreatment: raw.emissionsTreatment || 'market'
  };
}
function invalidDatesMessage(raw: HomeDisplayRaw): string {
  return raw.period === 'fixed' ? 'Choose a valid start and end month in order. The last valid chart request remains active.' : '';
}
export function homeDisplayRaw(value: HomeDisplayDefaults, inherit: readonly HomeDisplayKey[] = [], browsing = false): HomeDisplayRaw {
  const unit = (key: string) => { const binding = value.displaySettings?.units?.[key]; return binding?.kind === 'pinned' ? binding.value : binding ? 'owner' : ''; };
  const energy = value.displaySettings?.energyTreatment;
  const fiscalYear = browsing && value.period?.kind === 'fiscal-year' ? value.period.year : null;
  return { period: value.period?.kind === 'fixed' ? 'fixed' : value.period?.kind === 'all-history' ? 'all-history'
    : fiscalYear !== null ? 'fiscal-year' : value.period ? 'retained' : 'base', fiscalYear,
    start: value.period?.kind === 'fixed' ? value.period.start.slice(0, 7) : '', end: value.period?.kind === 'fixed' ? value.period.end.slice(0, 7) : '',
    energy: unit('energy'), volume: unit('volume'), energyTreatment: energy?.kind === 'pinned' ? energy.value : energy ? 'owner' : '', emissionsTreatment: value.emissionsTreatment ?? '',
    inheritPeriod: inherit.includes('period'), inheritUnits: inherit.includes('units'), inheritEnergy: inherit.includes('energyTreatment'), inheritEmissions: inherit.includes('emissionsTreatment') };
}
export function homeDisplayDraft(raw: HomeDisplayRaw, retained: HomeDisplayDefaults, availableFiscalYears: readonly number[] = []): HomeDisplayDraft {
  const validMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1;
  const year = raw.fiscalYear;
  const validYear = year !== null && availableFiscalYears.includes(year);
  const valid = raw.period === 'fiscal-year' ? validYear : raw.period !== 'fixed' || validMonth(raw.start) && validMonth(raw.end) && raw.start <= raw.end;
  const { period: _period, displaySettings: _settings, emissionsTreatment: _emissions, ...rest } = retained;
  const units = { ...retained.displaySettings?.units };
  for (const key of ['energy', 'volume'] as const) { const value = raw[key]; if (!value) delete units[key]; else units[key] = value === 'owner' ? { kind: 'owner' } : { kind: 'pinned', value }; }
  const treatment = raw.energyTreatment;
  const unchangedFixed = raw.period === 'fixed' && retained.period?.kind === 'fixed' && raw.start === retained.period.start.slice(0, 7) && raw.end === retained.period.end.slice(0, 7);
  const period = raw.period === 'fiscal-year' && validYear ? { kind: 'fiscal-year' as const, year }
    : unchangedFixed ? retained.period : raw.period === 'rolling-latest' || raw.period === 'rolling-calendar' ? { kind: 'rolling' as const, count: 12, unit: 'month' as const, anchor: raw.period === 'rolling-latest' ? 'latest-data' as const : 'calendar' as const, basis: 'calendar' as const, includeIncomplete: false } : raw.period === 'retained' ? retained.period : raw.period === 'all-history' ? { kind: 'all-history' as const } : raw.period === 'fixed' && valid
    ? { kind: 'fixed' as const, start: `${raw.start}-01`, end: `${raw.end}-${new Date(Date.UTC(Number(raw.end.slice(0, 4)), Number(raw.end.slice(5)), 0)).getUTCDate()}`, basis: 'calendar' as const } : undefined;
  const inherit: HomeDisplayKey[] = [];
  if (raw.inheritPeriod) inherit.push('period'); if (raw.inheritUnits) inherit.push('units'); if (raw.inheritEnergy) inherit.push('energyTreatment'); if (raw.inheritEmissions) inherit.push('emissionsTreatment');
  const displaySettings = { ...(Object.keys(units).length ? { units } : {}),
    ...(treatment ? { energyTreatment: treatment === 'owner' ? { kind: 'owner' as const } : { kind: 'pinned' as const, value: treatment } } : {}) };
  return { raw, valid, inherit, value: { ...rest, ...(period ? { period } : {}),
    ...(Object.keys(displaySettings).length ? { displaySettings } : {}),
    ...(raw.emissionsTreatment ? { emissionsTreatment: raw.emissionsTreatment } : {}) } };
}
