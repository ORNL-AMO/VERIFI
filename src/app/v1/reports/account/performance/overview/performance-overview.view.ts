import type { CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams, CustomSeriesRenderItemReturn } from 'echarts';
import { IdbFacility } from '@data/models/idbModels/facility';
import { PerformanceReportResult } from '@domain/reports/performance-report-calculation';
import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { AnalysisResultNumberPipe } from '@app/v1/shared/analysis-results/number/analysis-result-number.pipe';

type OverviewTone = 'positive' | 'negative' | 'neutral';
export interface PerformanceOverviewMetric {
  readonly id: 'savings' | 'usage' | 'change';
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly detail: string;
  readonly tone: OverviewTone;
}
export interface PerformanceContributionStep {
  readonly id: string;
  readonly label: string;
  readonly members: readonly string[];
  readonly value: number;
  readonly start: number;
  readonly end: number;
  readonly total: boolean;
}
export interface PerformanceOverviewView {
  readonly period: string;
  readonly takeaway: string;
  readonly metrics: readonly PerformanceOverviewMetric[];
  readonly steps: readonly PerformanceContributionStep[];
  readonly waterfallMessage?: string;
}
export interface OverviewContext { readonly baselineYear: number; readonly fiscal: boolean; readonly water: boolean; readonly unit: string; }
const usageNumber = new AnalysisResultNumberPipe();
const finite = (value: number | undefined): number | undefined => Number.isFinite(value) ? value : undefined;
const tone = (value: number | undefined, precision = .005): OverviewTone => value === undefined || Math.abs(value) < precision ? 'neutral' : value > 0 ? 'positive' : 'negative';

export function overviewPoints(value: number, signed = false): string {
  return (Math.abs(value) < .005 ? 0 : value).toLocaleString(undefined, { maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto' });
}

/** Present existing report-year results; do not substitute raw baseline-year consumption. */
export function performanceOverview(result: PerformanceReportResult, facilities: readonly IdbFacility[], context: OverviewContext,
  year = result.reportYear): PerformanceOverviewView {
  const current = result.facilityTotals.find(item => item.year === year);
  const previous = year > context.baselineYear ? result.facilityTotals.find(item => item.year === year - 1) : undefined;
  const savings = finite(current?.savings), priorSavings = finite(previous?.savings);
  const usage = current && finite(current.adjusted) !== undefined && finite(current.actual) !== undefined ? finite(current.adjusted - current.actual) : undefined;
  const change = savings !== undefined && priorSavings !== undefined ? finite(savings - priorSavings) : undefined;
  const changeTone = tone(change), period = (year: number) => `${context.fiscal ? 'FY ' : ''}${year}`;
  const takeaway = savings === undefined ? 'Report-year savings are unavailable.' : Math.abs(savings) < .005
    ? 'Actual usage matched the adjusted baseline to the displayed precision.'
    : `Actual usage was ${overviewPoints(Math.abs(savings))}% ${savings > 0 ? 'below' : 'above'} the adjusted baseline.`;
  return {
    period: `${period(year)} · ${context.water ? 'Water' : 'Source energy'} performance`, takeaway,
    metrics: [
      { id: 'savings', label: 'Corporate savings', value: savings === undefined ? '—' : overviewPoints(savings), unit: '%',
        detail: 'Compared with the adjusted baseline', tone: tone(savings) },
      { id: 'usage', label: 'Net usage saved', value: usageNumber.transform(usage), unit: context.unit,
        detail: 'Adjusted baseline minus actual usage', tone: tone(usage, .00001) },
      { id: 'change', label: 'Change from prior year', value: change === undefined ? '—' : overviewPoints(change, true), unit: 'pp', tone: changeTone,
        detail: change === undefined ? year === context.baselineYear ? 'No prior year in report' : 'Prior-year comparison unavailable'
          : `${changeTone === 'positive' ? 'Improved' : changeTone === 'negative' ? 'Declined' : 'Unchanged'} vs ${period(year - 1)}` }
    ],
    ...contributionWaterfall(result, facilities, savings, year)
  };
}

function contributionWaterfall(result: PerformanceReportResult, facilities: readonly IdbFacility[], savings: number | undefined, year: number): Pick<PerformanceOverviewView, 'steps' | 'waterfallMessage'> {
  const rows = result.annualFacilityData.map(row => ({ id: row.facility.guid,
    label: facilities.find(facility => facility.guid === row.facility.guid)?.name ?? row.facility.name,
    value: finite(row.annualData.find(item => item.year === year)?.contribution) }));
  const unavailable = (message: string) => ({ steps: [], waterfallMessage: message });
  if (savings === undefined || !rows.length || rows.some(row => row.value === undefined)) {
    return unavailable('The contribution breakdown is unavailable because report-year values are missing or invalid.');
  }
  const contributions = rows.map(row => ({ ...row, value: row.value! }));
  const sum = contributions.reduce((total, row) => total + row.value, 0);
  if (!Number.isFinite(sum) || Math.abs(sum - savings) > 1e-7 * Math.max(1, Math.abs(sum), Math.abs(savings))) {
    return unavailable('The facility contributions could not be reconciled with corporate savings. Review the detailed report values.');
  }
  const byMagnitude = (a: { id: string; value: number }, b: { id: string; value: number }) => Math.abs(b.value) - Math.abs(a.value) || a.id.localeCompare(b.id);
  const individual = (row: typeof contributions[number]) => ({ ...row, members: [row.label] });
  const ordered = [
    ...contributions.filter(row => row.value >= 0).sort(byMagnitude),
    ...contributions.filter(row => row.value < 0).sort(byMagnitude)
  ].map(individual);
  let running = 0;
  const steps: PerformanceContributionStep[] = ordered.map(row => {
    const start = running; running += row.value;
    return { ...row, start, end: running, total: false };
  });
  steps.push({ id: 'corporate-total', label: 'Corporate total', members: [], value: savings, start: 0, end: savings, total: true });
  return { steps };
}

export function performanceOverviewChartOption(view: PerformanceOverviewView, width = 900, filterLabel = 'All facilities'): V1EChartsOption {
  const bounds = view.steps.flatMap(step => [step.start, step.end]);
  const minimum = Math.min(0, ...bounds), maximum = Math.max(0, ...bounds), span = Math.max(1, maximum - minimum);
  const axisMin = minimum < 0 ? minimum - span * .08 : 0, axisMax = maximum + span * .08;
  const compact = width < 760, labelWidth = width < 480 ? 82 : 152;
  const gridLeft = labelWidth + 24, gridRight = compact ? 114 : 258;
  const impactX = width - (compact ? 12 : 150), runningX = width - 12;
  const headerStyle = { color: 'var(--v1-muted)', fontSize: 11, fontWeight: 500 as const, lineHeight: 17 };
  return {
    animation: false,
    // The explicit color key explains the bars; a series legend would label the whole waterfall.
    legend: { show: false },
    aria: { enabled: true, label: { description: `${view.period}. ${filterLabel}. Each facility adds to or reduces corporate savings. Impact is in percentage points; savings so far is a percentage. The highlighted corporate total is the combined result, not an additional contribution. Accessible values follow the chart.` } },
    title: [
      { id: 'waterfall-period', text: view.period, left: 'center', top: 0, padding: 0,
        textStyle: { color: 'var(--v1-text)', fontSize: 12, fontWeight: 500 } },
      { id: 'waterfall-facility-heading', text: 'Facility', left: 8, top: 36, padding: 0, textStyle: headerStyle },
      // Explicit right-aligned text needs its anchor, rather than a right-positioned title box.
      { id: 'waterfall-impact-heading', text: compact ? 'Impact (pp)\nSavings so far (%)' : 'Impact\n(percentage points)', left: impactX, top: 32, padding: 0, textAlign: 'right', textStyle: headerStyle },
      { id: 'waterfall-running-heading', show: !compact, text: 'Savings so far\n(%)', left: runningX, top: 32, padding: 0, textAlign: 'right', textStyle: headerStyle }
    ],
    grid: { left: gridLeft, right: gridRight, top: 86, bottom: 56 },
    tooltip: { trigger: 'item', renderMode: 'richText', formatter: params => {
      const item = Array.isArray(params) ? params[0] : params, step = view.steps[item.dataIndex];
      if (!step) return '';
      return `${step.label}\n` + (step.total ? `Net corporate savings: ${overviewPoints(step.end)}%\nCombined result of all included facilities`
        : `${step.value < 0 ? 'Reduces' : 'Increases'} corporate savings by ${overviewPoints(Math.abs(step.value))} percentage points\nSavings so far: ${overviewPoints(step.end)}%`)
        + (step.members.length > 1 ? `\nIncludes ${step.members.length} facilities` : '');
    } },
    xAxis: { type: 'value', min: axisMin, max: axisMax, splitNumber: compact ? 3 : 5, name: 'Running corporate savings (%)', nameLocation: 'middle', nameGap: 34,
      axisLine: { show: false }, axisTick: { show: false }, nameTextStyle: { fontSize: 11 },
      splitLine: { lineStyle: { color: 'var(--v1-border)', type: 'dotted', opacity: .6 } },
      axisLabel: { hideOverlap: true, fontSize: 11, formatter: value => `${overviewPoints(Number(value))}%` } },
    yAxis: { type: 'category', inverse: true, data: view.steps.map(step => step.label), axisTick: { show: false }, axisLine: { show: false },
      axisLabel: { interval: 0, width: labelWidth, align: 'left', margin: labelWidth + 16, color: 'var(--v1-text)',
        overflow: 'break', height: 34, lineOverflow: 'truncate', lineHeight: 17, fontSize: 12,
        formatter: (label, index) => view.steps[index]?.total ? '{total|Corporate total}' : label,
        rich: { total: { color: 'var(--v1-text)', fontWeight: 700, fontSize: 12, width: labelWidth, lineHeight: 17 } } } },
    series: [{ type: 'custom', name: 'Contribution to corporate savings', coordinateSystem: 'cartesian2d', clip: false,
      dimensions: ['step', 'start', 'end', 'contribution', 'total'], encode: { x: [1, 2], y: 0, tooltip: [3] },
      data: view.steps.map((step, index) => ({ name: step.label, value: [index, step.start, step.end, step.value, step.total ? 1 : 0],
        itemStyle: { color: step.total ? 'var(--v1-facility)' : step.value > 0 ? 'var(--v1-success)' : step.value < 0 ? 'var(--v1-danger)' : 'var(--v1-neutral)', borderColor: 'var(--v1-text)' } })),
      renderItem: (_params: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI): CustomSeriesRenderItemReturn => {
        const index = Number(api.value(0)), start = Number(api.value(1)), end = Number(api.value(2));
        const value = Number(api.value(3)), total = Boolean(api.value(4));
        const first = api.coord([start, index]), last = api.coord([end, index]);
        const rowHeight = Math.abs((api.size!([0, 1]) as number[])[1]), height = Math.min(30, rowHeight * .46);
        const textColor = api.visual('borderColor') as string, fill = api.visual('color') as string;
        const previous = api.coord([start, index - 1]);
        const zero = api.coord([0, index]), finalRow = api.coord([0, view.steps.length - 1]);
        return { type: 'group', children: [
          ...(index === 0 ? [{ type: 'line' as const, silent: true,
            shape: { x1: zero[0], y1: first[1] - rowHeight * .45, x2: zero[0], y2: finalRow[1] + rowHeight * .4 },
            style: { stroke: textColor, opacity: .25, lineWidth: 1 } }] : []),
          ...(total ? [
            { type: 'rect' as const, silent: true, shape: { x: 3, y: first[1] - rowHeight * .4, width: Math.max(0, width - 6), height: rowHeight * .8, r: 4 }, style: { fill, opacity: .07 } },
            { type: 'line' as const, silent: true, shape: { x1: 8, y1: first[1] - rowHeight * .48, x2: width - 8, y2: first[1] - rowHeight * .48 }, style: { stroke: textColor, opacity: .15, lineWidth: 1 } }
          ] : []),
          ...(index > 0 && !total ? [{ type: 'line' as const, silent: true,
            shape: { x1: first[0], y1: previous[1] + height / 2, x2: first[0], y2: first[1] - height / 2 }, style: { stroke: textColor, opacity: .4, lineWidth: 1, lineDash: [3, 4] } }] : []),
          { type: 'rect', shape: { x: Math.min(first[0], last[0]), y: first[1] - height / 2, width: Math.max(2, Math.abs(last[0] - first[0])), height, r: 4 },
            style: { fill, opacity: total ? 1 : .82 } },
          { type: 'text', silent: true, style: { x: impactX, y: first[1] + (compact ? -10 : 0),
            text: total ? compact ? 'NET SAVINGS' : '—' : `${overviewPoints(value, true)} pp`,
            fill: total ? textColor : fill, fontSize: total && compact ? 11 : 13, fontFamily: 'Arial, Helvetica, sans-serif',
            fontWeight: 600, align: 'right', verticalAlign: 'middle' } },
          { type: 'text', silent: true, style: { x: runningX, y: first[1] + (compact ? 12 : 0),
            text: `${!total && compact ? '→ ' : ''}${overviewPoints(end)}%`, fill: textColor,
            fontSize: total ? 17 : compact ? 12 : 13, fontFamily: 'Arial, Helvetica, sans-serif', fontWeight: total ? 800 : 500, align: 'right', verticalAlign: 'middle' } }
        ] };
      }
    }]
  };
}
