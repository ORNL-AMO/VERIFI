import { V1EChartsOption } from '@app/v1/shared/charts/echarts';
import { overviewPoints, PerformanceContributionStep } from '../overview/performance-overview.view';

export function rankedContributionOption(rows: readonly PerformanceContributionStep[], allRows: readonly PerformanceContributionStep[],
  period: string, summary: string, offset: number, width = 900,
  labels = { description: 'Ranked facility contributions to corporate savings', axis: 'Impact on corporate savings (percentage points)', impact: 'Corporate savings impact', unit: 'pp', series: 'Facility impact' }): V1EChartsOption {
  // Keep the scale consistent across pages, searches and contribution filters.
  const extent = allRows.reduce((maximum, row) => row.total ? maximum : Math.max(maximum, Math.abs(row.value)), .01);
  const compact = width < 600, limit = extent * (compact ? 2 : 1.3), labelWidth = compact ? 102 : 200;
  return {
    animation: false, legend: { show: false },
    aria: { enabled: true, label: { description: `${labels.description}. ${summary}. Each bar starts at zero. Positive values add savings and negative values reduce savings. Values are ${labels.unit === 'pp' ? 'percentage points' : labels.unit}. Accessible values follow.` } },
    title: { text: period, left: 'center', top: 0, padding: 0,
      textStyle: { color: 'var(--v1-text)', fontSize: 13, fontWeight: 500 } },
    grid: { left: labelWidth + 22, right: 76, top: 42, bottom: 60 },
    tooltip: { trigger: 'item', renderMode: 'richText', formatter: params => {
      const item = Array.isArray(params) ? params[0] : params, row = rows[item.dataIndex];
      return row ? `${row.label}\n${labels.impact}: ${overviewPoints(row.value, true)} ${labels.unit === 'pp' ? 'percentage points' : labels.unit}` : '';
    } },
    xAxis: { type: 'value', min: -limit, max: limit, splitNumber: 4, name: compact && labels.series === 'Facility impact' ? 'Corporate savings impact (pp)' : labels.axis, nameLocation: 'middle', nameGap: 36,
      nameTextStyle: { fontSize: compact ? 11 : 12 }, axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { hideOverlap: true, fontSize: 12, formatter: value => overviewPoints(Number(value), true) },
      splitLine: { lineStyle: { color: 'var(--v1-border)', type: 'dotted' } } },
    yAxis: { type: 'category', inverse: true, data: rows.map((row, index) => `${offset + index + 1}. ${row.label}`),
      axisLine: { show: false }, axisTick: { show: false }, axisLabel: { width: labelWidth, overflow: 'break', height: 40,
        lineOverflow: 'truncate', lineHeight: 20, fontSize: 14, align: 'left', margin: labelWidth + 14 } },
    series: [{ type: 'bar', name: labels.series, barMaxWidth: 24, barMinHeight: 2,
      label: { show: true, fontSize: 14, fontWeight: 600, color: 'var(--v1-text)', formatter: params => `${overviewPoints(Number(params.value), true)} ${labels.unit}` },
      data: rows.map(row => ({ name: row.label, value: row.value,
        label: { position: row.value < 0 ? 'left' as const : 'right' as const },
        itemStyle: { color: row.value > 0 ? 'var(--v1-success)' : row.value < 0 ? 'var(--v1-danger)' : 'var(--v1-neutral)',
          opacity: .82, borderRadius: row.value < 0 ? [4, 0, 0, 4] : [0, 4, 4, 0] } })) }]
  };
}
