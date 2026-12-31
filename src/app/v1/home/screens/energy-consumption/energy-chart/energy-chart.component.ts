import { FocusMonitor } from '@angular/cdk/a11y';
import { formatDate, formatNumber } from '@angular/common';
import { TemplatePortal } from '@angular/cdk/portal';
import { ChangeDetectorRef, Component, ElementRef, HostListener, Injector, TemplateRef, ViewContainerRef, afterNextRender, afterRenderEffect, computed, effect, inject, input, output, signal, viewChild, viewChildren } from '@angular/core';
import { Router } from '@angular/router';
import type { MeterSource } from '@data/models/constantsAndTypes';
import type { EnergyPoint } from '@domain/home/home-energy-consumption';
import type { HomeMonthRange } from '@domain/home/home-measured-period';
import { fiscalYear, type UtilityCalendar } from '@domain/visualizations/utility/utility-periods';
import { MONTHLY_PATTERN_MONTHS } from '@domain/visualizations/visualization-monthly-patterns';
import { civilMonthIndex } from '@domain/visualizations/visualization-periods';
import { ModalPortalService } from '@app/v1/shell/modal-portal.service';
import type { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import type { V1EChartsAxisLabelClickEvent, V1EChartsPointClickEvent } from '@app/v1/shared/charts/echarts-chart.directive';
import { buildInventoryChartStyles } from '@app/v1/shared/charts/inventory-chart-styles';
import { heatmapOption, type HeatmapCell } from '@app/v1/visualizations/exploration/exploration-options';
import type { EnergyNavigationInfo } from '../../../display/home-browse-session.service';
import { HomePrintState } from '../../../display/home-print-state.service';
import { EnergyFacilityLinkDirective } from '../energy-facility-link.directive';

const formatEnergyValue = (value: number) => formatNumber(value, 'en-US', '1.0-0');
const tableMonth = (date: string) => formatDate(date, 'MMM yyyy', 'en-US', 'UTC');
const sourceColor = (index: number) => `var(--v1-chart-series-${index % 4 + 1})`;
const heatmapRowHeight = 16;

type ChartTotal = { readonly value?: number; readonly closed?: boolean; readonly includesAnnualAllocation?: boolean };
type FacilityChartLink = { readonly route: readonly string[]; readonly info: EnergyNavigationInfo };
interface ChartTableRow {
  readonly id: string;
  readonly label: string;
  readonly values: readonly (ChartTotal | undefined)[];
  readonly period?: string;
  readonly inProgress?: boolean;
  readonly link?: FacilityChartLink;
}
interface ChartTable {
  readonly heading: string;
  readonly columns: readonly { readonly id: string; readonly label: string; readonly total?: true }[];
  readonly rows: readonly ChartTableRow[];
  readonly footer?: ChartTableRow;
}

function clipboardAmount(amount: ChartTotal | undefined): string {
  if (amount?.value !== undefined) return formatEnergyValue(amount.value).replaceAll(',', '');
  return amount?.closed ? 'No reporting expected' : '';
}

function clipboardLabel(label: string): string {
  const text = /^[=+@-]/.test(label.trimStart()) ? `'${label}` : label;
  return /["\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

@Component({
  selector: 'app-energy-chart',
  standalone: false,
  templateUrl: './energy-chart.component.html',
  styleUrl: './energy-chart.component.css'
})
export class EnergyChartComponent {
  readonly kind = input.required<'monthly' | 'annual' | 'source' | 'monthly-by-year'>();
  readonly points = input.required<readonly EnergyPoint[]>();
  readonly groups = input.required<readonly { id: string; label: string; link?: FacilityChartLink }[]>();
  readonly unit = input.required<string>();
  readonly availableSources = input<readonly MeterSource[]>([]);
  readonly selectedSource = input<MeterSource | null>(null);
  readonly appliedSource = input<MeterSource | null>();
  readonly sourceSelected = output<MeterSource | null>();
  readonly facilityHeatmap = input(false);
  readonly fiscalCalendar = input<UtilityCalendar>();
  readonly selectedFiscalYear = input<number>();
  readonly selectedPeriod = input<HomeMonthRange>();
  readonly dataAvailable = input(true);
  readonly previousContext = input<string>();
  readonly usesSourceLegend = computed(() => this.kind() === 'monthly' || (this.kind() === 'annual' && this.points().length > 0 && !this.facilityHeatmap()));
  readonly emptyChartMessage = computed(() => {
    if (this.facilityHeatmap()) return 'No measured values for closed fiscal years.';
    if (this.kind() === 'annual' && !this.points().length) return 'No annual energy data available.';
    return 'No measured values for these dates.';
  });
  readonly printing = inject(HomePrintState);
  readonly preparingPrint = signal(false);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly focusMonitor = inject(FocusMonitor);
  private readonly modal = inject(ModalPortalService);
  private readonly router = inject(Router);
  private readonly container = inject(ViewContainerRef);
  private readonly injector = inject(Injector);
  private readonly dataOpener = viewChild<ElementRef<HTMLButtonElement>>('dataOpener');
  private readonly emptyChart = viewChild<ElementRef<HTMLElement>>('emptyChart');
  private readonly facilityLinks = viewChildren(EnergyFacilityLinkDirective);
  private dataPortal?: TemplatePortal;
  private readonly focusedSheetRow = signal<{ id: string; rows: readonly ChartTableRow[] } | undefined>(undefined);
  readonly dataSheetId = computed(() => {
    if (this.facilityHeatmap()) return 'energy-facility-data-sheet';
    if (this.kind() === 'annual') return 'energy-annual-source-data-sheet';
    return this.kind() === 'monthly-by-year' ? 'energy-monthly-by-year-data-sheet' : 'energy-monthly-data-sheet';
  });
  readonly dataSheetOpen = computed(() => this.modal.activePortal() === this.dataPortal);
  readonly copyStatus = signal<'idle' | 'copying' | 'copied' | 'error'>('idle');

  constructor() {
    effect(() => {
      if (this.dataSheetOpen() && !this.hasDataTable()) this.closeDataSheet();
    });
    afterRenderEffect(() => {
      const focused = this.focusedSheetRow();
      if (!focused || !this.dataSheetOpen()) return;
      const rows = this.chartTable().rows;
      if (rows === focused.rows) return;

      const link = this.facilityLinks().find(item => item.facilityGuid() === focused.id);
      this.focusedSheetRow.set(link ? { id: focused.id, rows } : undefined);
      // Reordering can blur a keyed link even though Angular reuses it.
      if (link && (rows.length !== focused.rows.length || rows.some((row, index) => row.id !== focused.rows[index]?.id))) {
        link.focus({ preventScroll: true });
      }
    });
  }

  rememberSheetRow(id: string): void {
    this.focusedSheetRow.set({ id, rows: this.chartTable().rows });
  }

  leaveSheetRow(event: FocusEvent): void {
    const focused = this.focusedSheetRow();
    if (focused && (event.relatedTarget || focused.rows === this.chartTable().rows)) this.focusedSheetRow.set(undefined);
  }

  @HostListener('window:beforeprint')
  renderPrintTable(): void {
    if (!this.dataAvailable() || !this.hasDataTable()) return;
    // Chromium can capture the page before a media-query signal schedules a render.
    this.preparingPrint.set(true);
    this.changeDetector.detectChanges();
  }

  @HostListener('window:afterprint')
  releasePrintTable(): void {
    this.preparingPrint.set(false);
  }

  openDataSheet(template: TemplateRef<unknown>): void {
    if (!this.dataAvailable() || !this.hasDataTable() || this.modal.activePortal()) return;
    this.copyStatus.set('idle');
    this.dataPortal = new TemplatePortal(template, this.container);
    this.modal.show(this.dataPortal, { blockWorkspace: true });
  }
  closeDataSheet(restoreFocus = true): void {
    const active = this.modal.activePortal() === this.dataPortal;
    this.dataPortal = undefined;
    this.focusedSheetRow.set(undefined);
    if (!active) return;
    this.modal.hide();
    if (restoreFocus) afterNextRender(() => {
      if (!this.modal.activePortal() && !this.focusDataOpener({ preventScroll: true })) {
        const empty = this.emptyChart();
        if (empty) this.focusMonitor.focusVia(empty, 'program', { preventScroll: true });
      }
    }, { injector: this.injector });
  }

  focusDataOpener(options?: FocusOptions): boolean {
    const opener = this.dataOpener();
    if (!opener) return false;
    this.focusMonitor.focusVia(opener, 'program', options);
    return true;
  }
  ngOnDestroy(): void { this.closeDataSheet(false); }
  openFacilityFromChart(event: V1EChartsAxisLabelClickEvent): void {
    if (!this.dataAvailable() || !this.facilityHeatmap() || event.axis !== 'y' || event.axisIndex !== 0) return;
    const link = this.groups()[event.dataIndex]?.link;
    if (link) void this.router.navigate(link.route, { info: link.info });
  }
  selectSource(id: string | undefined): void {
    const source = this.availableSources().find(item => item === id);
    if (source) this.sourceSelected.emit(this.selectedSource() === source ? null : source);
  }
  selectSourceFromChart(event: V1EChartsPointClickEvent): void {
    if (this.usesSourceLegend()) {
      this.selectSource(event.seriesId);
    } else if (this.kind() === 'source' && event.dataIndex !== undefined) {
      this.selectSource(this.sourceSlices()[event.dataIndex]?.id);
    }
  }
  async copyDataTable(): Promise<void> {
    const portal = this.dataPortal;
    if (!portal || !this.dataAvailable() || !this.hasDataTable() || this.copyStatus() === 'copying') return;
    this.copyStatus.set('copying');
    try {
      const { heading, columns, rows, footer } = this.chartTable();
      const unit = this.unit();
      const header = [heading, ...columns.map(column => clipboardLabel(`${column.label} (${unit})`))];
      const body = (footer ? [...rows, footer] : rows).map(row => {
        const label = row.period ? `${row.label} (${row.period})${row.inProgress ? ' · In progress' : ''}` : row.label;
        return [clipboardLabel(label), ...row.values.map(clipboardAmount)];
      });
      await navigator.clipboard.writeText([header, ...body].map(row => row.join('\t')).join('\n'));
      if (this.dataPortal === portal) this.copyStatus.set('copied');
    } catch {
      if (this.dataPortal === portal) this.copyStatus.set('error');
    }
  }

  readonly hasDataTable = computed(() => this.kind() !== 'source' && this.points().length > 0
    && (this.kind() !== 'monthly-by-year' || this.hasValues()));
  readonly tableTitle = computed(() => {
    const title = this.kind() === 'monthly-by-year' ? 'Monthly consumption by fiscal year'
      : this.kind() === 'annual' ? 'Energy use by fiscal year' : 'Monthly energy use';
    return `${title} (${this.unit()})`;
  });
  readonly chartTable = computed<ChartTable>(() => {
    if (this.kind() === 'monthly-by-year') {
      const years = this.yearTraces();
      return {
        heading: 'Month',
        columns: years.map(year => ({ id: String(year.year), label: year.label })),
        rows: this.fiscalMonths().map((month, index) => ({ id: month, label: month, values: years.map(year => year.values[index]) }))
      };
    }
    const periods = this.rows();
    const groups = this.groups();
    if (this.facilityHeatmap()) {
      return {
        heading: 'Facility',
        columns: periods.map(period => ({ id: period.key, label: period.label })),
        rows: groups.map((group, index) => ({ id: group.id, label: group.label, link: group.link,
          values: periods.map(period => period.values[index]) })),
        footer: { id: 'total', label: 'Total', values: this.periodTotals() }
      };
    }
    const columns: ChartTable['columns'][number][] = groups.map(({ id, label }) => ({ id, label }));
    if (this.kind() === 'annual') {
      return {
        heading: 'Period',
        columns,
        rows: periods.map(period => ({
          id: period.key,
          label: period.label,
          period: `${tableMonth(period.range.start)} – ${tableMonth(period.range.end)}`,
          inProgress: period.inProgress,
          values: period.values
        }))
      };
    }
    const totals = this.periodTotals();
    columns.push({ id: 'total', label: 'Total', total: true });
    return {
      heading: 'Month',
      columns,
      rows: periods.map((period, index) => ({ id: period.key, label: tableMonth(period.range.start),
        values: [...period.values, totals[index]] }))
    };
  });

  readonly rows = computed(() => this.points().map(point => {
    const label = this.kind() === 'annual' ? 'FY ' + point.key : formatDate(point.range.start, 'MMM yy', 'en-US', 'UTC');
    return { ...point, label };
  }));
  readonly periodTotals = computed(() => this.points().map(point => {
    const measured = point.values.filter(amount => amount.value !== undefined);
    const total = measured.reduce((sum, amount) => sum + (amount.value ?? 0), 0);
    return {
      value: measured.length > 0 && Number.isFinite(total) ? total : undefined,
      includesAnnualAllocation: measured.some(amount => amount.includesAnnualAllocation),
      closed: point.values.some(amount => amount.closed) && point.values.every(amount => amount.expected === 0)
    };
  }));
  private readonly fiscalStartMonth = computed(() => {
    const calendar = this.fiscalCalendar();
    return calendar?.fiscalYear === 'nonCalendarYear' ? calendar.fiscalYearMonth ?? 0 : 0;
  });
  readonly fiscalMonths = computed(() => {
    const start = this.fiscalStartMonth();
    return MONTHLY_PATTERN_MONTHS.map((_, index) => MONTHLY_PATTERN_MONTHS[(start + index) % 12]);
  });
  readonly yearTraces = computed(() => {
    const calendar = this.fiscalCalendar();
    if (!calendar) return [];
    const totals = this.periodTotals(), start = this.fiscalStartMonth();
    const years = new Map<number, (ChartTotal | undefined)[]>();
    this.points().forEach((point, index) => {
      const year = fiscalYear(point.range.start, calendar);
      const month = (civilMonthIndex(point.range.start) % 12 - start + 12) % 12;
      let values = years.get(year);
      if (!values) {
        values = Array<ChartTotal | undefined>(12).fill(undefined);
        years.set(year, values);
      }
      values[month] = totals[index];
    });
    return [...years].filter(([, values]) => values.some(value => value?.value !== undefined))
      .map(([year, values]) => ({ year, label: `FY ${year}`, values }));
  });
  readonly selectedMonths = computed(() => {
    const period = this.selectedPeriod(), points = this.points(), first = points[0];
    if (!period || !first || this.kind() !== 'monthly') return;
    const firstMonth = civilMonthIndex(first.range.start);
    const start = Math.max(0, civilMonthIndex(period.start) - firstMonth);
    const end = Math.min(points.length - 1, civilMonthIndex(period.end) - firstMonth);
    return start <= end ? { start, end } : undefined;
  });
  readonly hasValues = computed(() => this.kind() === 'monthly-by-year' ? this.yearTraces().length > 0
    : this.points().some(point => point.values.some(value => value.value !== undefined)));
  readonly sourceChoices = computed(() => this.availableSources().map((id, index) => ({ id, color: sourceColor(index) })));
  readonly sourceTableRows = computed(() => {
    const point = this.points()[0];
    if (!point) return [];
    const amounts = new Map(this.groups().map((group, index) => [group.id, point.values[index]]));
    return this.sourceChoices().map(source => ({ ...source, amount: amounts.get(source.id) }));
  });
  readonly sourceColors = computed(() => {
    const palette = new Map<string, string>(this.sourceChoices().map(source => [source.id, source.color]));
    return this.groups().map((group, index) => palette.get(group.id) ?? sourceColor(index));
  });
  private readonly sourceSlices = computed(() => {
    const values = this.points()[0]?.values, colors = this.sourceColors();
    return this.groups().flatMap((group, index) => {
      const value = values?.[index]?.value;
      if (value === undefined || !Number.isFinite(value) || value <= 0) return [];
      return [{ id: group.id, name: group.label, value, itemStyle: { color: colors[index] } }];
    });
  });
  readonly hasSourceSlices = computed(() => this.sourceSlices().length > 0);
  readonly hasNegativeSourceTotals = computed(() => this.kind() === 'source'
    && this.points()[0]?.values.some(amount => amount.value !== undefined && amount.value < 0));
  readonly includesAnnualAllocation = computed(() => this.points().some(point => point.values.some(value => value.includesAnnualAllocation)));
  readonly closed = computed(() => this.points().some(point => point.values.some(value => value.closed))
    && this.points().every(point => point.values.every(value => value.expected === 0)));
  readonly openYear = computed(() => this.rows().find(row => row.inProgress));
  private readonly heatmapLayout = computed(() => {
    const showYearSlider = this.points().length > 12;
    const top = 8, bottom = showYearSlider ? 78 : 46;
    const yearLabelSpace = 20;
    return { top, bottom, showYearSlider, height: top + bottom + yearLabelSpace + this.groups().length * heatmapRowHeight };
  });
  readonly chartHeight = computed(() => {
    if (this.facilityHeatmap()) return this.heatmapLayout().height;
    return this.kind() === 'monthly-by-year' ? 330 : 275;
  });
  readonly option = computed<V1EChartsOption>(() => {
    const unit = this.unit();
    if (this.kind() === 'source') return this.sourceOption(unit);
    if (this.kind() === 'monthly-by-year') return this.yearComparisonOption(unit);
    const rows = this.rows(), groups = this.groups();
    if (this.facilityHeatmap()) return this.annualFacilityOption(rows, groups, unit);
    const monthly = this.kind() === 'monthly';
    const categories = rows.map(row => row.label), selected = this.selectedMonths(), colors = this.sourceColors();
    const valueAxis = { type: 'value' as const, name: unit, nameGap: 12, minInterval: 1, axisLabel: { formatter: formatEnergyValue } };
    const categoryAxis = { type: 'category' as const, data: categories,
      ...(selected ? { axisTick: { interval: 0, show: false } } : {}),
      axisLabel: { width: 56, overflow: 'truncate' as const, showMinLabel: true, showMaxLabel: true } };
    const zoom = categories.length > 24;
    const series: V1EChartsOption['series'] = groups.map((group, index) => ({ id: group.id, name: group.label,
      type: 'bar', ...(monthly ? { stack: 'energy', stackStrategy: 'samesign' as const } : {}),
      barMaxWidth: 38, itemStyle: { color: colors[index] },
      data: rows.map(row => ({ value: row.values[index].value ?? null })) }));
    if (selected) {
      // Keep the band visible as the displayed sources change.
      series.push({ id: 'selected-period', type: 'bar', stack: 'energy', data: [], silent: true,
        markArea: { silent: true, z: 1, label: { show: false }, itemStyle: { color: 'var(--v1-neutral)', opacity: .12 },
          data: [[{ xAxis: selected.start }, { xAxis: selected.end }]] } });
    }
    return {
      tooltip: { trigger: 'axis', confine: true, valueFormatter: value => typeof value === 'number' ? formatEnergyValue(value) : '—' },
      legend: { show: false },
      grid: { left: 57, right: 36, top: 27, bottom: zoom ? 60 : 40 },
      xAxis: categoryAxis,
      yAxis: valueAxis,
      ...(zoom ? { dataZoom: [{ type: 'slider' as const, startValue: monthly ? 0 : categories.length - 24,
        endValue: categories.length - 1, bottom: 7, height: 17 }] } : {}),
      series
    };
  });

  private yearComparisonOption(unit: string): V1EChartsOption {
    const years = this.yearTraces(), selected = this.selectedFiscalYear();
    const styles = buildInventoryChartStyles(years.map(year => year.label));
    return {
      legend: { type: 'scroll', bottom: 2, left: 0, right: 0 },
      grid: { left: 76, right: 26, top: 30, bottom: 61 },
      xAxis: { type: 'category', data: this.fiscalMonths(), boundaryGap: false, axisLabel: { hideOverlap: true } },
      yAxis: { type: 'value', name: unit, scale: true, minInterval: 1, axisLabel: { formatter: formatEnergyValue } },
      tooltip: { trigger: 'axis', confine: true,
        valueFormatter: value => typeof value === 'number' ? `${formatEnergyValue(value)} ${unit}` : '—' },
      series: years.map(year => {
        const style = styles.get(year.label)!;
        return { id: year.label, name: year.label, type: 'line', connectNulls: false, showSymbol: true, symbolSize: 5,
          data: year.values.map(value => value?.value ?? null), itemStyle: { color: style.color },
          lineStyle: { color: style.color, width: year.year === selected ? 3 : 1.8,
            type: style.lineStyle === 'solid' ? 'solid' : [...style.lineStyle] } };
      })
    };
  }

  private sourceOption(unit: string): V1EChartsOption {
    return {
      legend: { show: false },
      tooltip: { trigger: 'item', renderMode: 'richText', confine: true,
        valueFormatter: value => typeof value === 'number' ? `${formatEnergyValue(value)} ${unit}` : '—' },
      series: [{ type: 'pie', startAngle: 180, endAngle: 0, center: ['50%', '92%'], radius: ['108%', '175%'],
        stillShowZeroSum: false, label: { show: false }, labelLine: { show: false }, emphasis: { scale: false },
        itemStyle: { borderColor: 'var(--v1-surface)', borderWidth: 1 }, data: this.sourceSlices() }]
    };
  }

  private annualFacilityOption(rows: ReturnType<typeof this.rows>, groups: ReturnType<typeof this.groups>, unit: string): V1EChartsOption {
    const cells = rows.flatMap((period, column) => {
      const start = formatDate(period.range.start, 'MMM yyyy', 'en-US', 'UTC');
      const end = formatDate(period.range.end, 'MMM yyyy', 'en-US', 'UTC');
      return period.values.map<HeatmapCell>((amount, row) => {
        const value = amount.value ?? null;
        const usage = value === null ? amount.closed ? 'No reporting expected' : 'No measured value'
          : `${formatEnergyValue(value)} ${unit}${amount.includesAnnualAllocation ? '\nIncludes annual allocation after closure' : ''}`;
        return {
          column, row, value,
          marker: value === null ? '—' : '',
          text: `${groups[row].label} · ${period.label} (${start} – ${end})\n${usage}`
        };
      });
    });
    const option = heatmapOption({
      id: 'annual-facility', title: 'Annual use by facility', columns: rows.map(row => row.label),
      rows: groups.map(group => group.label), cells, unit, legend: true, diverging: cells.some(cell => cell.value !== null && cell.value < 0),
      formatScaleValue: formatEnergyValue, sequentialColors: ['#d5eeea', '#92d1ca', '#4aaea6', '#20847f', '#125b5a']
    });
    const { top, bottom, showYearSlider } = this.heatmapLayout();
    const yAxis = Array.isArray(option.yAxis) ? option.yAxis[0] : option.yAxis;
    const facilityAxis = yAxis?.type === 'category' ? yAxis : undefined;
    const linksAvailable = this.dataAvailable() && groups.some(group => group.link);
    return {
      ...option,
      grid: { ...option.grid, top, bottom },
      yAxis: { ...facilityAxis, type: 'category', inverse: true, triggerEvent: linksAvailable,
        axisLabel: { ...facilityAxis?.axisLabel, interval: 0, lineHeight: heatmapRowHeight,
          ...(linksAvailable ? { color: 'var(--v1-link)', fontWeight: 600 } : {}) } },
      dataZoom: showYearSlider
        ? [{ type: 'slider', xAxisIndex: 0, startValue: rows.length - 12, endValue: rows.length - 1, bottom: 50, height: 14 }]
        : []
    };
  }
}
