import { AnalysisGroup, AnalysisTableColumns, AnnualAnalysisSummary, MonthlyAnalysisSummaryData } from '@data/models/analysis';
import { IdbFacility } from '@data/models/idbModels/facility';
import { SavingsSummary } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { ANALYSIS_RESULT_COLUMNS, analysisResultCell, finiteAnalysisResultValue } from '@app/v1/shared/analysis-results/columns/analysis-result-columns';
import { AnalysisResultMarker, annualResultMarkers, monthlyResultMarkers, orderedUniqueResultMarkers } from '@app/v1/shared/analysis-results/result-markers/analysis-result-markers';
import { AnalysisResultsTableCell, AnalysisResultsTableRow, AnalysisResultsTableView } from '@app/v1/shared/analysis-results/results-table/analysis-results-table.models';
import { SavingsChart, monthlySavingsCharts, rollingSavingsChart } from './savings-charts';

export interface SavingsDocument {
  readonly title: string;
  readonly accountName?: string;
  readonly facilityName?: string;
  readonly subtitle: string;
  readonly previewSubtitle: string;
  readonly unit: string;
  readonly category: 'energy' | 'water';
  readonly introduction?: string;
  readonly sections: readonly SavingsSection[];
  readonly modelIssues?: readonly SavingsModelIssues[];
}

export interface SavingsModelIssues {
  readonly facility: string;
  readonly group: string;
  readonly moderate: readonly string[];
  readonly minor: readonly string[];
}

export interface SavingsSection {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly hideTitle?: boolean;
  readonly groupRelatedContent?: boolean;
  readonly entries: readonly SavingsEntry[];
}

export type SavingsEntry = SavingsTable | SavingsChart | SavingsDataTable | { readonly kind: 'notice'; readonly id: string; readonly message: string };

/** Already formatted at the shared preview/file presentation boundary. */
export interface SavingsDataTable {
  readonly kind: 'data-table';
  readonly id: string;
  readonly title: string;
  readonly headers: readonly string[];
  readonly units?: readonly string[];
  /** Stable group identities travel with rows when the displayed order changes. */
  readonly rowGroupKeys?: readonly (string | number)[];
  readonly rows: readonly (readonly string[])[];
  readonly headerGroups?: readonly { readonly label: string; readonly span: number }[];
  readonly sortValues?: readonly (readonly (string | number | null)[])[];
  readonly cellStyles?: readonly (readonly SavingsDataCellStyle[])[];
  readonly totalsRow?: boolean;
  readonly shadedColumns?: readonly number[];
  /** PDF-specific column blocks; preview and PowerPoint retain the combined table. */
  readonly pdfBlocks?: readonly { readonly title: string; readonly columns: readonly number[] }[];
}

/** Opt-in grouping preserves each independently selected table/chart and its export identity. */
export function savingsEntryGroups(section: SavingsSection): readonly { id: string; title?: string; entries: SavingsEntry[] }[] {
  const groups: { id: string; title?: string; entries: SavingsEntry[] }[] = [];
  for (const entry of section.entries) {
    const title = section.groupRelatedContent && entry.kind !== 'notice' ? entry.title : undefined;
    const previous = groups.at(-1);
    if (title && previous?.title === title) previous.entries.push(entry);
    else groups.push({ id: entry.id, title, entries: [entry] });
  }
  return groups;
}

export interface SavingsDataCellStyle {
  readonly background?: string;
  readonly fill?: number;
}

export interface SavingsTable {
  readonly kind: 'table';
  readonly id: string;
  readonly title: string;
  readonly period: 'annual' | 'monthly';
  readonly view: AnalysisResultsTableView;
  readonly note?: string;
}

export interface SavingsSectionOptions {
  readonly annualTable: boolean;
  readonly monthlyTable: boolean;
  readonly monthlyCharts: boolean;
  readonly rollingConsumption: boolean;
  readonly rollingSavings: boolean;
}

interface SavingsDisplayContext {
  readonly category: SavingsDocument['category'];
  readonly unit: string;
  readonly columns: AnalysisTableColumns;
  readonly banking: boolean;
  readonly calendar: Pick<IdbFacility, 'fiscalYear' | 'fiscalYearMonth' | 'fiscalYearCalendarEnd'>;
  readonly group?: AnalysisGroup;
}

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' });
const annualTransitionUnavailable = new Set(['annualSavingsPercentImprovement', 'newSavings']);
const latestMonthUnavailable = new Set(['bankedSavings', 'savingsUnbanked', 'newSavings', 'annualSavingsPercentImprovement', 'cummulativeSavings']);

export function savingsSection(id: string, title: string, summary: SavingsSummary, options: SavingsSectionOptions,
  context: SavingsDisplayContext): SavingsSection | undefined {
  const entries: SavingsEntry[] = [];
  if (options.annualTable) entries.push(savingsTable(summary, 'annual', context));
  if (options.monthlyTable) entries.push(savingsTable(summary, 'monthly', context));
  if (options.monthlyCharts) {
    if (summary.monthly.length) {
      entries.push(...monthlySavingsCharts(summary.monthly, context.category, context.unit, context.banking && !!context.group));
    } else entries.push({ kind: 'notice', id: 'monthly-empty', message: 'No monthly values are available for the charts.' });
  }
  for (const kind of ['rollingConsumption', 'rollingSavings'] as const) {
    if (!options[kind]) continue;
    const chart = rollingSavingsChart(summary.monthly, kind, context.category, context.unit);
    entries.push(chart ?? { kind: 'notice', id: kind, message: kind === 'rollingConsumption'
      ? 'There is too little history to chart trailing 12-month consumption.'
      : 'There is too little history to chart trailing 12-month savings.' });
  }
  return entries.length ? { id, title, entries } : undefined;
}

function savingsTable(summary: SavingsSummary, period: SavingsTable['period'], context: SavingsDisplayContext): SavingsTable {
  const { columns, group, calendar } = context;
  const selected = ANALYSIS_RESULT_COLUMNS.filter(column => columns[column.id] && (!column.period || column.period === period)
    && (column.id !== 'modeledEnergy' || !!group));
  const consumption = selected.filter(column => column.section === 'use');
  const improvement = selected.filter(column => column.section === 'improvement');
  const predictors = columns.predictors.filter(item => item.display).map(item => item.predictor);
  const groupPredictors = group && new Map((group.predictorVariables ?? []).map(variable => [variable.id, variable] as const));
  const fiscalYearPrefix = calendar.fiscalYear === 'nonCalendarYear' ? 'FY - ' : '';
  const headers = [
    ...(period === 'monthly' ? [{ id: 'fiscal-year', label: 'Period', section: 'period' as const }] : []),
    ...consumption.map(column => ({ id: column.id, label: column.label, section: column.section })),
    ...predictors.map(variable => ({ id: variable.id, label: variable.name, unit: variable.unit, section: 'predictors' as const,
      usedInAnalysis: groupPredictors ? !!groupPredictors.get(variable.id)?.productionInAnalysis
        : period === 'annual' && !!variable.productionInAnalysis })),
    ...improvement.map(column => ({ id: column.id, label: column.label, section: column.section }))
  ];

  const cells = (row: AnnualAnalysisSummary | MonthlyAnalysisSummaryData, latest = false): AnalysisResultsTableCell[] => [
    ...(period === 'monthly' && 'fiscalYear' in row ? [{ value: row.fiscalYear, text: fiscalYearPrefix + row.fiscalYear }] : []),
    ...consumption.map(column => {
      const cell = analysisResultCell(row, column, !!row.isIntermediateBanked);
      const showZero = period === 'monthly' && (column.id === 'actualEnergy' || column.id === 'modeledEnergy');
      return showZero ? cell : withSavingsDash(cell);
    }),
    ...predictors.map(variable => {
      const groupVariable = groupPredictors?.get(variable.id);
      const missing = !!row.missingPredictors?.includes(variable.id);
      const available = !group || (groupVariable && (period === 'annual' || groupVariable.productionInAnalysis));
      return withSavingsDash({
        value: available && !missing ? finiteAnalysisResultValue(row.predictorUsage?.find(item => item.predictorId === variable.id)?.usage) : null,
        missing: !!available && missing
      });
    }),
    ...improvement.map(column => {
      if (latest) {
        const month = row as MonthlyAnalysisSummaryData;
        if (column.id === 'savings') return withSavingsDash({ value: finiteAnalysisResultValue(month.rollingSavings) });
        if (column.id === 'totalSavingsPercentImprovement') return { value: finiteAnalysisResultValue(month.rolling12MonthImprovement), percent: true };
        if (latestMonthUnavailable.has(column.id)) return { value: null };
      }
      return withSavingsDash(analysisResultCell(row, column, !!row.isIntermediateBanked,
        column.hideDuringTransition || (period === 'annual' && annualTransitionUnavailable.has(column.id))));
    })
  ];

  const rows: AnalysisResultsTableRow[] = period === 'annual'
    ? summary.annual.map(row => ({
        key: String(row.year), label: (calendar.fiscalYear === 'nonCalendarYear' ? 'FY ' : '') + row.year,
        ...savingsRowMarkers(annualResultMarkers(row, group, calendar)), missing: row.missingPredictorValue, cells: cells(row)
      }))
    : summary.monthly.map((row, index) => ({
        key: String(new Date(row.date).getTime()), label: monthLabel.format(new Date(row.date)),
        ...savingsRowMarkers(monthlyResultMarkers(row, group)), missing: row.missingValueWarning,
        fiscalYearEnd: index < summary.monthly.length - 1 && summary.monthly[index + 1].fiscalYear !== row.fiscalYear,
        cells: cells(row)
      }));

  const latest = period === 'annual' ? summary.latestMonth : undefined;
  if (latest) rows.push({ key: 'latest-month', label: monthLabel.format(new Date(latest.date)), latestMonth: true,
    ...savingsRowMarkers(monthlyResultMarkers(latest, group)), missing: latest.missingValueWarning, cells: cells(latest, true) });
  return { kind: 'table', id: period, title: period === 'annual' ? 'Annual results' : 'Monthly results', period, view: { headers, rows },
    note: latest ? 'This represents the rolling 12-month energy use and savings for the last month of the report' : undefined };
}

function savingsRowMarkers(markers: readonly AnalysisResultMarker[]): Pick<AnalysisResultsTableRow, 'leadingMarkers' | 'markers'> {
  return markers.includes('model') ? { leadingMarkers: ['model'], markers: markers.filter(marker => marker !== 'model') } : { markers };
}

function withSavingsDash(cell: AnalysisResultsTableCell): AnalysisResultsTableCell {
  return cell.value === 0 ? { ...cell, text: '—' } : cell;
}

export function savingsTableMarkers(table: SavingsTable) {
  return orderedUniqueResultMarkers(table.view.rows.flatMap(row => [...(row.leadingMarkers ?? []), ...row.markers]));
}
