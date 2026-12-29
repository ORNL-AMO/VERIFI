import { ADJUSTED_BASELINE_USE_LABEL } from '@shared/shared-analysis/analysis-result-labels';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { IdbFacility } from '@data/models/idbModels/facility';
import { getCostSavingsReportSettings, IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { CostSavingsResult } from '@domain/reports/cost-savings-report';
import { SavingsChart } from '@app/v1/reports/shared/savings/savings-charts';
import { SavingsDataTable, SavingsDocument, SavingsEntry, SavingsSection } from '@app/v1/reports/shared/savings/savings-document';

type Table = Record<string, Record<string, number>>;
const currency = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rateNumber = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const useNumber = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const monthName = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
const fullMonthName = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const monthLabel = (key: string) => { const [year, month] = key.split('-').map(Number); return monthName.format(new Date(year, month, 1)); };
const fullMonthLabel = (key: string) => { const [year, month] = key.split('-').map(Number); return fullMonthName.format(new Date(year, month, 1)).replace(' ', ', '); };
const display = (value: number, kind: 'currency' | 'rate' | 'use' | 'cost', showZero = false): string =>
  !Number.isFinite(value) || value === 0 && !showZero ? '—'
    : (kind === 'currency' ? '$ ' : '') + (kind === 'rate' ? rateNumber : kind === 'use' ? useNumber : currency).format(value);

/** One projection supplies preview, Present, and PDF; calculated values stay at full precision until here. */
export function costSavingsDocument(report: IdbFacilityReport, facility: IdbFacility, analysis: IdbAnalysisItem,
  result: CostSavingsResult, names: Record<string, string>): SavingsDocument {
  const s = { ...getCostSavingsReportSettings(), ...report.costSavingsReportSettings }, t = result.tables, groups = result.groups;
  const sections: SavingsSection[] = [], entries: SavingsEntry[] = [];
  const title = (id: string) => names[id] ?? id;
  const sum = (table: Table, key: string) => groups.reduce((total, group) => total + (table[key]?.[group.idbGroupId] ?? 0), 0);
  const overview = (id: string, heading: string, table: Table, monthly = false, rates = false): SavingsDataTable => {
    const keys = monthly ? t.monthKeys.slice(12) : (rates ? result.years : result.years.slice(1)).map(String);
    return { kind: 'data-table', id, title: heading,
      shadedColumns: rates ? [0] : [0, groups.length + 1],
      headers: [monthly ? 'Month' : 'Year', ...groups.map(group => title(group.idbGroupId)), ...(!rates ? ['Total'] : [])],
      ...(rates ? { units: ['', ...groups.map(group => '$/' + (id === 'entered-rates' ? s.groupUnits?.[group.idbGroupId] ?? result.unit : result.unit))] } : {}),
      ...(monthly ? { rowGroupKeys: keys.map(key => Number(key.split('-')[0])) } : {}),
      rows: keys.map(key => [monthly ? fullMonthLabel(key) : key,
        ...groups.map(group => display(table[key]?.[group.idbGroupId], rates ? 'rate' : 'currency')),
        ...(!rates ? [display(sum(table, key), 'currency')] : [])]),
      sortValues: keys.map(key => [monthly ? new Date(...key.split('-').map(Number) as [number, number]).getTime() : Number(key),
        ...groups.map(group => table[key]?.[group.idbGroupId] ?? null), ...(!rates ? [sum(table, key)] : [])]) };
  };
  const savingsChart = (id: string, heading: string, table: Table, monthly = false): SavingsEntry => {
    // Legacy figures omit the baseline year / first twelve monthly rows.
    const keys = monthly ? t.monthKeys.slice(12) : result.years.slice(1).map(String);
    if (!keys.length) return { kind: 'notice', id, message: heading + ': no post-baseline values are available.' };
    return { kind: 'chart', id, title: heading, unit: '$', type: monthly ? 'line' : 'bar', grouping: monthly ? 'grouped' : 'total-overlay',
      labels: keys.map(key => monthly ? monthLabel(key) : key),
      series: [...groups.map((group, index) => ({ name: title(group.idbGroupId), color: `var(--v1-chart-series-${index % 6 + 1})`,
        values: keys.map(key => Number.isFinite(table[key]?.[group.idbGroupId]) ? table[key][group.idbGroupId] : null) })),
        ...(!monthly ? [{ name: 'Total', total: true, color: 'var(--v1-muted)', values: keys.map(key => sum(table, key)) }] : [])] };
  };
  if (s.includeFacility && s.includeAnnual) {
    if (s.annualSavingsTable) entries.push(overview('annual-savings', 'Annual Avoided Cost Savings', t.costSavingsTable));
    if (s.annualSavingsGraph) entries.push(savingsChart('annual-savings-chart', 'Annual Avoided Cost Savings', t.costSavingsTable));
  }
  if (s.includeFacility && s.includeMonthly) {
    if (s.monthlySavingsTable) entries.push(overview('monthly-savings', 'Monthly Avoided Cost Savings', t.monthlyCostSavingsTable, true));
    if (s.monthlySavingsGraph) entries.push(savingsChart('monthly-savings-chart', 'Monthly Avoided Cost Savings', t.monthlyCostSavingsTable, true));
  }
  if (s.includeFacility && s.includeAnnual) {
    if (s.annualCumulativeSavingsTable) entries.push(overview('annual-cumulative', 'Cumulative Annual Avoided Cost Savings', t.cumulativeCostSavingsTable));
    if (s.annualCumulativeSavingsGraph) entries.push(savingsChart('annual-cumulative-chart', 'Cumulative Annual Avoided Cost Savings', t.cumulativeCostSavingsTable));
  }
  if (s.includeFacility && s.includeMonthly) {
    if (s.monthlyCumulativeSavingsTable) entries.push(overview('monthly-cumulative', 'Cumulative Monthly Avoided Cost Savings', t.cumulativeMonthlyCostSavingsTable, true));
    if (s.monthlyCumulativeSavingsGraph) entries.push(savingsChart('monthly-cumulative-chart', 'Cumulative Monthly Avoided Cost Savings', t.cumulativeMonthlyCostSavingsTable, true));
  }
  if (s.userCostSummary) entries.push(overview('entered-rates', 'Summary of User Costs', s.unitCostTable, false, true));
  if (s.calculatedCostSummary) entries.push(overview('converted-rates', 'Summary of Calculated Costs', result.convertedRates, false, true));
  if (entries.length) sections.push({ id: 'facility', title: 'Facility results', hideTitle: true, groupRelatedContent: true, entries });
  if (s.includeGroup) for (const group of groups) {
    const id = group.idbGroupId, groupEntries: SavingsEntry[] = [];
    if (s.groupActualVsAdjustedTable) {
      groupEntries.push({ kind: 'data-table', id: 'comparison', title: 'Actual vs Adjusted Costs', shadedColumns: [0], headers: ['Year', 'Actual Cost', 'Adjusted Cost'],
        rows: result.years.map(year => [String(year), display(t.estimatedEnergyCostTable[year]?.[id], 'currency'), display(t.expectedEnergyCostTable[year]?.[id], 'currency')]),
        sortValues: result.years.map(year => [year, t.estimatedEnergyCostTable[year]?.[id] ?? null, t.expectedEnergyCostTable[year]?.[id] ?? null]) });
    }
    if (report.costSavingsReportSettings?.groupActualVsAdjustedGraph ?? s.groupActualVsAdjustedTable) {
      const chart: SavingsChart = { kind: 'chart', id: 'comparison-chart', title: 'Actual vs Adjusted Costs', unit: '$', type: 'line', scaleYAxis: true, labels: result.years.map(String),
        savingsArea: { actualSeries: 0, adjustedSeries: 1 },
        series: [{ name: 'Actual Cost', color: 'var(--v1-chart-series-1)', values: result.years.map(year => t.estimatedEnergyCostTable[year]?.[id] ?? null) },
          { name: 'Adjusted Cost', color: 'var(--v1-chart-series-2)', values: result.years.map(year => t.expectedEnergyCostTable[year]?.[id] ?? null) }] };
      groupEntries.push(chart);
    }
    for (const monthly of [false, true]) {
      if (!(monthly ? s.groupMonthlyTable : s.groupAnnualTable)) continue;
      const keys = monthly ? t.monthKeys : result.years.map(String);
      const tables = monthly ? [t.monthlyEnergyUseTable, t.estimatedMonthlyEnergyCostTable, t.monthlyAdjustedEnergyUseTable,
        t.expectedMonthlyEnergyCostTable, t.monthlyEnergySavingsTable, t.monthlyCostSavingsTable, t.cumulativeMonthlyCostSavingsTable]
        : [t.energyUseTable, t.estimatedEnergyCostTable, t.adjustedEnergyUseTable, t.expectedEnergyCostTable, t.energySavingsTable, t.costSavingsTable, t.cumulativeCostSavingsTable];
      groupEntries.push({ kind: 'data-table', id: monthly ? 'monthly-details' : 'annual-details', title: monthly ? 'Monthly Details' : 'Annual Details',
        shadedColumns: [0],
        headers: monthly ? ['Month', 'Actual Use', 'Actual Cost', ADJUSTED_BASELINE_USE_LABEL, 'Adjusted Cost',
          `${analysis.analysisCategory === 'water' ? 'Water' : 'Energy'} Savings`, 'Avoided Cost Savings', 'Cumulative Avoided Cost Savings']
          : ['Year', `Actual Use (${result.unit})`, 'Actual Cost ($)', `${ADJUSTED_BASELINE_USE_LABEL} (${result.unit})`, 'Adjusted Cost ($)',
            `${analysis.analysisCategory === 'water' ? 'Water' : 'Energy'} Savings (${result.unit})`, 'Avoided Cost Savings ($)', 'Cumulative Avoided Cost Savings ($)'],
        ...(monthly ? { units: ['', result.unit, '$', result.unit, '$', result.unit, '$', '$'], rowGroupKeys: keys.map(key => Number(key.split('-')[0])) } : {}),
        rows: keys.map(key => [monthly ? fullMonthLabel(key) : key, ...tables.map((table, index) => display(table[key]?.[id], [0, 2, 4].includes(index) ? 'use' : 'cost'))]),
        sortValues: keys.map(key => [monthly ? new Date(...key.split('-').map(Number) as [number, number]).getTime() : Number(key), ...tables.map(table => table[key]?.[id] ?? null)]) });
    }
    if (groupEntries.length) sections.push({ id, title: title(id), groupRelatedContent: true, entries: groupEntries });
  }
  const end = monthName.format(new Date(s.endYear, s.endMonth, 1));
  const introduction = 'The below cost savings are the estimated savings from avoided utility costs. They use the adjusted energy consumption (based on the selected model) and the blended utility rates provided in report setup (based on monthly data when provided). These avoided costs reflect the true energy cost savings as projects are completed.';
  return { title: report.name, facilityName: facility.name, subtitle: `${facility.name} · Through ${end}`, previewSubtitle: `${analysis.name} · ${analysis.analysisCategory === 'water' ? 'Water' : 'Site energy'}`,
    unit: result.unit, category: analysis.analysisCategory === 'water' ? 'water' : 'energy', introduction, sections };
}
