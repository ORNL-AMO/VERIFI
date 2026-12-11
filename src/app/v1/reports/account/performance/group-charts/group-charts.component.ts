import { AfterViewInit, Component, computed, ElementRef, inject, input, linkedSignal, NgZone, OnDestroy, signal, ViewChild } from '@angular/core';
import { FormControl, FormGroup } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { EChartsChartDirective } from '@app/v1/shared/charts/echarts-chart.directive';
import { rankedContributionOption } from '../ranked-contribution-chart/ranked-contribution-chart.view';
import { overviewPoints } from '../overview/performance-overview.view';
import { groupChartData, GroupChartMetric, GroupChartsInput, groupWaterfall, groupWaterfallOption } from './group-charts.view';

@Component({ selector: 'app-group-performance-charts', standalone: false, templateUrl: './group-charts.component.html', styleUrls: ['./group-charts.component.css'] })
export class GroupChartsComponent implements AfterViewInit, OnDestroy {
  readonly view = input.required<GroupChartsInput>();
  readonly pageSize = input(5);
  readonly form = new FormGroup({ metric: new FormControl<GroupChartMetric>('savings', { nonNullable: true }),
    graph: new FormControl<'breakdown' | 'ranked'>('breakdown', { nonNullable: true }),
    search: new FormControl('', { nonNullable: true }), direction: new FormControl<'all' | 'positive' | 'negative'>('all', { nonNullable: true }),
    sort: new FormControl<'magnitude' | 'highest' | 'lowest'>('magnitude', { nonNullable: true }) });
  private readonly selections = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly width = signal(900);
  private observer?: ResizeObserver;
  @ViewChild('waterfall', { read: EChartsChartDirective }) waterfallChart?: EChartsChartDirective;
  @ViewChild('ranked', { read: EChartsChartDirective }) rankedChart?: EChartsChartDirective;
  readonly metric = computed(() => this.view().metrics.includes(this.selections().metric!) ? this.selections().metric! : this.view().metrics[0] ?? 'savings');
  readonly metricLabel = computed(() => this.metric() === 'savings' ? 'Savings' : 'Contribution');
  readonly graphs = computed(() => this.view().graphs ?? ['breakdown', 'ranked'] as const);
  readonly graph = computed(() => this.graphs().includes(this.selections().graph!) ? this.selections().graph : this.graphs()[0]);
  readonly data = computed(() => groupChartData(this.view(), this.metric()));
  readonly filtered = computed(() => {
    const { search = '', direction, sort } = this.selections();
    return this.data().rows.filter(row => row.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) &&
      (direction === 'all' || (direction === 'positive' ? row.value > 0 : row.value < 0)))
      .sort((a, b) => (sort === 'highest' ? b.value - a.value : sort === 'lowest' ? a.value - b.value : Math.abs(b.value) - Math.abs(a.value)) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  });
  readonly page = linkedSignal(() => { this.filtered(); this.pageSize(); return 1; });
  readonly pageRows = computed(() => this.filtered().slice((this.page() - 1) * this.pageSize(), this.page() * this.pageSize()));
  readonly steps = computed(() => groupWaterfall(this.data().rows, this.filtered(), this.data().total));
  readonly waterfallOption = computed(() => groupWaterfallOption(this.steps(), this.data().period, this.data().waterfallUnit, this.width()));
  readonly rankedOption = computed(() => {
    const step = (row: { id: string; label: string; value: number }) => ({ ...row, members: [row.label], start: 0, end: row.value, total: false });
    return rankedContributionOption(this.pageRows().map(step), this.data().rows.map(step), this.data().period, 'Group performance', (this.page() - 1) * this.pageSize(), this.width(),
      { description: `Ranked group ${this.metricLabel().toLowerCase()}`, axis: `${this.metricLabel()} (${this.data().rankUnit})`, impact: this.metricLabel(), unit: this.data().rankUnit, series: 'Group performance' });
  });
  readonly waterfallHeight = computed(() => Math.max(320, this.steps().length * 58 + 105));
  readonly rankedHeight = computed(() => Math.max(296, this.pageRows().length * 58 + 105));
  readonly accessibleSteps = computed(() => this.steps().map(row => ({ ...row,
    impact: `${overviewPoints(row.value, true)} ${row.total && this.metric() === 'contribution' ? '%' : this.data().waterfallUnit}`,
    cumulative: `${overviewPoints(row.end)} ${this.metric() === 'contribution' ? '%' : this.data().waterfallUnit}` })));
  readonly accessibleRanks = computed(() => this.pageRows().map(row => ({ ...row, reading: `${overviewPoints(row.value, true)} ${this.data().rankUnit}` })));
  readonly exportContext = computed(() => `${this.metricLabel()} by group - ${this.data().period} - ${this.selections().direction} - ${this.selections().sort}${this.selections().search?.trim() ? ' - Search ' + this.selections().search!.trim() : ''}`);
  clearFilters() { this.form.patchValue({ search: '', direction: 'all', sort: 'magnitude' }); }
  downloadWaterfall() { this.waterfallChart?.downloadPng(`Waterfall ${this.exportContext()}`); }
  downloadRanked() { this.rankedChart?.downloadPng(`Ranked ${this.exportContext()} - page ${this.page()}`); }
  ngAfterViewInit() {
    if (typeof ResizeObserver === 'undefined') return;
    this.observer = new ResizeObserver(entries => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width()) this.zone.run(() => this.width.set(width));
    });
    this.observer.observe(this.host.nativeElement);
  }
  ngOnDestroy() { this.observer?.disconnect(); }
}
