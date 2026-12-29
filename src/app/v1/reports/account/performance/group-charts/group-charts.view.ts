import type { CustomSeriesRenderItemAPI, CustomSeriesRenderItemParams } from 'echarts';
import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { PerformanceRow } from '../performance-report.view';
import { overviewPoints, PerformanceContributionStep } from '../overview/performance-overview.view';

export type GroupChartMetric = 'savings' | 'contribution';
export interface GroupChartsInput {
  readonly graphs?: readonly ('breakdown' | 'ranked')[];
  readonly rows: readonly PerformanceRow[];
  readonly totals: readonly { year: number; actual: number; adjusted: number; savings: number }[];
  readonly reportYear: number;
  readonly fiscal: boolean;
  readonly unit: string;
  readonly metrics: readonly GroupChartMetric[];
}
export interface GroupChartRow {
  readonly id: string; readonly label: string; readonly value: number; readonly impact: number;
}

/** Group savings rates are independent; only saved usage and corporate contributions are additive. */
export function groupChartData(input: GroupChartsInput, metric: GroupChartMetric) {
  const annual = input.totals.find(row => row.year === input.reportYear);
  const total = annual && (metric === 'savings' ? annual.adjusted - annual.actual : annual.savings);
  const rows = input.rows.map(row => {
    const data = row.annualData.find(item => item.year === input.reportYear);
    return { id: row.id, label: row.name, value: data?.[metric],
      impact: metric === 'savings' ? data && data.adjusted - data.actual : data?.contribution };
  });
  const ranked = rows.filter((row): row is GroupChartRow => Number.isFinite(row.value) && Number.isFinite(row.impact));
  const sum = ranked.reduce((sum, row) => sum + row.impact, 0);
  const message = !rows.length ? 'No included group data is available.'
    : ranked.length !== rows.length || !Number.isFinite(total) ? 'The group breakdown is unavailable because report-year values are missing or invalid.'
    : !Number.isFinite(sum) || Math.abs(sum - total!) > 1e-7 * Math.max(1, Math.abs(sum), Math.abs(total!))
      ? 'Group values could not be reconciled with the corporate total. Review the detailed report values.' : undefined;
  return { rows: ranked, total: total ?? 0, message, incomplete: ranked.length !== rows.length,
    period: `${input.fiscal ? 'FY ' : ''}${input.reportYear}`, waterfallUnit: metric === 'savings' ? input.unit : 'pp', rankUnit: metric === 'savings' ? '%' : 'pp' };
}

export function groupWaterfall(rows: readonly GroupChartRow[], visible: readonly GroupChartRow[], total: number): readonly PerformanceContributionStep[] {
  const selected = new Set(visible.map(row => row.id)), hidden = rows.filter(row => !selected.has(row.id));
  const entries = visible.map(row => ({ id: row.id, label: row.label, value: row.impact, members: [row.label] }));
  if (hidden.length) entries.push({ id: 'other-groups', label: `Other groups (${hidden.length})`,
    value: hidden.reduce((sum, row) => sum + row.impact, 0), members: hidden.map(row => row.label) });
  let running = 0;
  return [...entries.map(row => { const start = running; running += row.value; return { ...row, start, end: running, total: false }; }),
    { id: 'corporate-total', label: 'Corporate total', members: [], value: total, start: 0, end: total, total: true }];
}

export function groupWaterfallOption(steps: readonly PerformanceContributionStep[], period: string, unit: string, width: number): V1EChartsOption {
  const labelWidth = width < 600 ? 100 : 210;
  return {
    animation: false, legend: { show: false }, title: { text: period, left: 'center', textStyle: { color: 'var(--v1-text)', fontSize: 13 } },
    aria: { enabled: true, label: { description: `Group waterfall in ${unit}. Floating bars accumulate to the corporate total. Accessible values follow.` } },
    grid: { left: labelWidth + 20, right: 80, top: 42, bottom: 58 },
    xAxis: { type: 'value', name: `Cumulative savings (${unit === 'pp' ? '%' : unit})`, nameLocation: 'middle', nameGap: 34,
      splitLine: { lineStyle: { color: 'var(--v1-border)', type: 'dotted' } }, axisLabel: { hideOverlap: true } },
    yAxis: { type: 'category', inverse: true, data: steps.map(row => row.label), axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { width: labelWidth, overflow: 'break', height: 40, lineHeight: 18, lineOverflow: 'truncate', align: 'left', margin: labelWidth + 12 } },
    tooltip: { trigger: 'item', renderMode: 'richText', formatter: params => {
      const item = Array.isArray(params) ? params[0] : params, step = steps[item.dataIndex];
      return step ? `${step.label}\n${step.total ? 'Net savings' : 'Savings impact'}: ${overviewPoints(step.value, true)} ${step.total && unit === 'pp' ? '%' : unit}\nCumulative savings: ${overviewPoints(step.end)} ${unit === 'pp' ? '%' : unit}` : '';
    } },
    series: [{ type: 'custom', coordinateSystem: 'cartesian2d', clip: false,
      dimensions: ['row', 'start', 'end'], encode: { x: [1, 2], y: 0 },
      data: steps.map((step, index) => ({ value: [index, step.start, step.end],
        itemStyle: { color: step.total ? 'var(--v1-facility)' : step.value < 0 ? 'var(--v1-danger)' : 'var(--v1-success)', borderColor: 'var(--v1-text)' } })),
      renderItem: (_params: CustomSeriesRenderItemParams, api: CustomSeriesRenderItemAPI) => {
        const index = Number(api.value(0)), step = steps[index], first = api.coord([step.start, index]), last = api.coord([step.end, index]);
        const height = Math.min(26, Math.abs((api.size!([0, 1]) as number[])[1]) * .5);
        const color = api.visual('borderColor') as string;
        return { type: 'group' as const, children: [
          ...(index > 0 && !step.total ? [{ type: 'line' as const, shape: { x1: first[0], y1: api.coord([step.start, index - 1])[1] + height / 2, x2: first[0], y2: first[1] - height / 2 }, style: { stroke: color, opacity: .4, lineDash: [3, 3] }, silent: true }] : []),
          { type: 'rect' as const, shape: { x: Math.min(first[0], last[0]), y: first[1] - height / 2, width: Math.max(2, Math.abs(last[0] - first[0])), height, r: 3 }, style: { fill: api.visual('color') as string } },
          { type: 'text' as const, silent: true, style: { x: width - 8, y: first[1], text: `${overviewPoints(step.value, !step.total)} ${step.total && unit === 'pp' ? '%' : unit}`, fill: color, align: 'right' as const, verticalAlign: 'middle' as const, fontWeight: step.total ? 700 : 500, fontSize: 12 } }
        ] };
      }
    }]
  };
}
