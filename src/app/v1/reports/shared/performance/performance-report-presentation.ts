import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { AccountSavingsReportSetup } from '@data/models/overview-report';
import { PerformanceReport } from '@domain/calculations/performance-report-calculations/performanceReport';
import { AnalysisResultNumberPipe } from '@app/v1/shared/analysis-results/number/analysis-result-number.pipe';
import { finiteAnalysisResultValue } from '@app/v1/shared/analysis-results/columns/analysis-result-columns';
import { SavingsDataCellStyle, SavingsEntry } from '../savings/savings-document';
import { SavingsChart } from '../savings/savings-charts';

type Performance = Pick<PerformanceReport, 'annualFacilityData' | 'facilityTotals' | 'reportYear'>;
const number = new AnalysisResultNumberPipe();
const percent = (value: number | undefined) => Number.isFinite(value) ? value!.toLocaleString(undefined, { maximumFractionDigits: 2 }) + '%' : '\u2014';

/** Matches the legacy red/green scale, with finite, clamped CSS values at empty/zero bounds. */
export function performanceCellShading(value: number | undefined, min: number, max: number): string | undefined {
  if (!Number.isFinite(value) || !value) return undefined;
  const bound = value! > 0 ? max : min;
  const opacity = Number.isFinite(bound) && bound !== 0 ? Math.min(1, Math.abs(value! / bound)) : 1;
  return value! > 0 ? 'rgba(39, 174, 96, ' + opacity + ')' : 'rgba(236, 112, 99, ' + opacity + ')';
}

export function performanceReportEntries(performance: Performance, settings: AccountSavingsReportSetup,
  names: Readonly<Record<string, string>>, units: Readonly<Record<string, string>>, savingsGoal = 0): SavingsEntry[] {
  const entries: SavingsEntry[] = [];
  if (settings.includePerformanceResultsTable) {
    const years = performance.facilityTotals.map(row => row.year);
    const commonUnits = [...new Set(performance.annualFacilityData.map(row => units[row.facility.guid] ?? ''))];
    const mixedUnits = commonUnits.length > 1;
    const unit = mixedUnits ? 'facility units' : commonUnits[0] ?? '';
    const metrics = [
      { flag: settings.includePerformanceActual, key: 'actual', title: 'Actual (' + unit + ')' },
      { flag: settings.includePerformanceAdjusted, key: 'adjusted', title: `${ADJUSTED_BASELINE_USE_LABEL} (${unit})` },
      { flag: settings.includePerformanceSavings, key: 'savings', title: 'Savings (%)' },
      { flag: settings.includePerformanceContribution, key: 'contribution', title: 'Contribution (%)' }
    ].filter(metric => metric.flag) as { key: 'actual' | 'adjusted' | 'savings' | 'contribution'; title: string }[];
    const showUnit = mixedUnits && metrics.some(metric => metric.key === 'actual' || metric.key === 'adjusted');
    const leading = showUnit ? ['Facility', 'State', 'Unit'] : ['Facility', 'State'];
    let offset = leading.length;
    const metricColumns = new Map(metrics.map(metric => {
      const columns = years.map((_, index) => offset + index);
      offset += years.length;
      return [metric.key, columns] as const;
    }));
    const useColumns = leading.map((_, index) => index);
    const pdfBlocks = [
      ...metrics.filter(metric => years.length && (metric.key === 'actual' || metric.key === 'adjusted')).map(metric => ({
        title: 'Facility performance - ' + (metric.key === 'actual' ? 'Actual' : ADJUSTED_BASELINE_USE_LABEL),
        columns: [...useColumns, ...metricColumns.get(metric.key)!]
      })),
      { title: 'Facility performance - Savings (%)', columns: [0, 1, ...(metricColumns.get('savings') ?? []), offset] },
      { title: 'Facility performance - Contribution (%)', columns: [0, 1, ...(metricColumns.get('contribution') ?? []), offset + 1] }
    ];
    const rows: string[][] = [], sortValues: (string | number | null)[][] = [], cellStyles: SavingsDataCellStyle[][] = [];
    const latestTotal = performance.facilityTotals.find(row => row.year === performance.reportYear);
    const facilities = [...performance.annualFacilityData].sort((a, b) =>
      (names[a.facility.guid] ?? a.facility.name).localeCompare(names[b.facility.guid] ?? b.facility.name));
    for (const facility of facilities) {
      const row = [names[facility.facility.guid] ?? facility.facility.name, facility.facility.state ?? '',
        ...(showUnit ? [units[facility.facility.guid] ?? ''] : [])];
      const values: (string | number | null)[] = [...row], styles: SavingsDataCellStyle[] = row.map(() => ({}));
      for (const metric of metrics) for (const total of performance.facilityTotals) {
        const value = facility.annualData.find(data => data.year === total.year)?.[metric.key];
        const use = metric.key === 'actual' || metric.key === 'adjusted';
        row.push(use ? number.transform(value) : percent(value));
        values.push(finiteAnalysisResultValue(value));
        styles.push(use ? { fill: Number.isFinite(value) && total[metric.key] > 0
          ? Math.min(100, Math.abs(value!) / total[metric.key] * 100) : 0 }
          : { background: performanceCellShading(value, metric.key === 'savings' ? savingsGoal : total.minContribution,
            metric.key === 'savings' ? savingsGoal : total.maxContribution) });
      }
      const latest = facility.annualData.find(data => data.year === performance.reportYear);
      for (const key of ['changeInSavings', 'changeInContribution'] as const) {
        row.push(percent(latest?.[key])); values.push(finiteAnalysisResultValue(latest?.[key]));
        styles.push({ background: performanceCellShading(latest?.[key],
          (key === 'changeInSavings' ? latestTotal?.minChangeInSavings : latestTotal?.minChangeInContribution) ?? 0,
          (key === 'changeInSavings' ? latestTotal?.maxChangeInSavings : latestTotal?.maxChangeInContribution) ?? 0) });
      }
      rows.push(row); sortValues.push(values); cellStyles.push(styles);
    }
    rows.push(['Totals', '', ...(showUnit ? ['Mixed units'] : []), ...metrics.flatMap(metric => performance.facilityTotals.map(total =>
      metric.key === 'actual' || metric.key === 'adjusted' ? number.transform(total[metric.key]) : percent(total[metric.key]))),
      percent(latestTotal?.changeInSavings), percent(latestTotal?.changeInContribution)]);
    entries.push({ kind: 'data-table', id: 'performance', title: 'Facility performance', totalsRow: true, pdfBlocks,
      headerGroups: [{ label: '', span: leading.length }, ...metrics.filter(() => years.length).map(metric => ({ label: metric.title, span: years.length })),
        { label: 'Change (%)', span: 2 }],
      headers: [...leading, ...metrics.flatMap(() => years.map(String)), 'Savings', 'Contribution'], rows, sortValues, cellStyles });
  }
  if (settings.includePerformanceResultsGraph) entries.push(performanceSavingsChart(performance, settings.numberOfTopPerformers, names));
  return entries;
}

export function performanceSavingsChart(performance: Performance, count: number, names: Readonly<Record<string, string>>): SavingsChart {
  const metric = (row: Performance['annualFacilityData'][number]) => row.annualData.find(value => value.year === performance.reportYear)?.savings ?? 0;
  const ranked = [...performance.annualFacilityData].sort((a, b) => metric(b) - metric(a));
  const visible = new Set([...ranked.slice(0, count), ...(count ? ranked.slice(-count) : [])].map(row => row.facility.guid));
  const years = performance.facilityTotals.map(row => row.year);
  // ECharts legends use series names as keys. Keep distinct facilities and the account total independently selectable.
  const usedNames = new Set(['Corporate']);
  const facilityNames = new Map(performance.annualFacilityData.map(row => {
    const raw = names[row.facility.guid] ?? row.facility.name;
    const base = raw === 'Corporate' ? raw + ' (facility)' : raw;
    let label = base, suffix = 2;
    while (usedNames.has(label)) label = base + ' (' + suffix++ + ')';
    usedNames.add(label);
    return [row.facility.guid, label] as const;
  }));
  return { kind: 'chart', id: 'facility-performance', title: 'Savings by facility', type: 'line', unit: '%', labels: years.map(String),
    series: [...performance.annualFacilityData.map(row => ({ name: facilityNames.get(row.facility.guid)!,
      color: row.facility.color || 'var(--v1-chart-series-3)', selected: visible.has(row.facility.guid),
      values: years.map(year => finiteAnalysisResultValue(row.annualData.find(value => value.year === year)?.savings)) })),
      { name: 'Corporate', color: 'var(--v1-text)', values: performance.facilityTotals.map(row => finiteAnalysisResultValue(row.savings)) }] };
}
