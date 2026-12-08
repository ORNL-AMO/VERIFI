import { FormControl, FormGroup } from '@angular/forms';
import { AnalysisTableColumns } from '@data/models/analysis';
import { getSavingsReportSettings, IdbFacilityReport, SavingsFacilityReportSettings } from '@data/models/idbModels/facilityReport';

export type SavingsContentFlag = Exclude<keyof SavingsFacilityReportSettings, 'endMonth' | 'endYear' | 'analysisTableColumns'>;

interface SavingsContentRow {
  readonly key: SavingsContentFlag;
  readonly label: string;
  readonly kind: 'table' | 'charts' | 'section';
  readonly table?: SavingsContentFlag;
  readonly charts?: SavingsContentFlag;
  readonly parent?: SavingsContentFlag;
}

export const SAVINGS_CONTENT: readonly {
  heading: string;
  flag: SavingsContentFlag;
  rows: readonly SavingsContentRow[];
}[] = [
  { heading: 'Facility results', flag: 'facilityAnnualResults', rows: [
    { key: 'facilityAnnualResultsTable', label: 'Annual results', kind: 'table' },
    { key: 'facilityMonthlyResults', label: 'Monthly results', kind: 'section', table: 'facilityMonthlyResultsTable', charts: 'facilityMonthlyResultsGraphs' },
    { key: 'facilityTrailingTwelveMonthsConsumption', label: 'Trailing 12-month consumption', kind: 'charts', parent: 'facilityMonthlyResults' },
    { key: 'facilityTrailingTwelveMonthsSavings', label: 'Trailing 12-month savings', kind: 'charts', parent: 'facilityMonthlyResults' }
  ] },
  { heading: 'Group reports', flag: 'groupReports', rows: [
    { key: 'groupAnnualResultsTable', label: 'Annual results', kind: 'table' },
    { key: 'groupMonthlyResults', label: 'Monthly results', kind: 'section', table: 'groupMonthlyResultsTable', charts: 'groupMonthlyResultsGraphs' },
    { key: 'groupTrailingTwelveMonthsConsumption', label: 'Trailing 12-month consumption', kind: 'charts', parent: 'groupMonthlyResults' },
    { key: 'groupTrailingTwelveMonthsSavings', label: 'Trailing 12-month savings', kind: 'charts', parent: 'groupMonthlyResults' }
  ] }
];

type SavingsSettingsDraft = Omit<SavingsFacilityReportSettings, 'endMonth' | 'endYear'> & { endMonth: number | null; endYear: number | null };
export interface SavingsDraft { name: string; analysis: string | null; settings: SavingsSettingsDraft; }
const FLAGS = SAVINGS_CONTENT.flatMap(group => [
  group.flag, ...group.rows.flatMap(row => [row.key, row.table, row.charts].filter(Boolean))
]);

export function savingsDraft(report?: IdbFacilityReport): SavingsDraft {
  return { name: report?.name ?? '', analysis: report?.analysisItemId ?? null, settings: savingsSettingsDraft(report?.savingsReportSettings) };
}

export function savingsSettingsDraft(settings?: SavingsSettingsDraft): SavingsSettingsDraft {
  const defaults = getSavingsReportSettings();
  const flags = Object.fromEntries(FLAGS.map(flag => [flag, settings?.[flag] ?? defaults[flag]])) as Pick<SavingsFacilityReportSettings, SavingsContentFlag>;
  const columns = Object.fromEntries(Object.entries(defaults.analysisTableColumns)
    .map(([key, value]) => [key, settings?.analysisTableColumns?.[key] ?? value])) as unknown as AnalysisTableColumns;
  return { ...flags, endMonth: settings?.endMonth ?? null, endYear: settings?.endYear ?? null, analysisTableColumns: structuredClone(columns) };
}

export function savingsSettingsForm() {
  const defaults = getSavingsReportSettings();
  const controls = Object.fromEntries(FLAGS.map(flag => [flag, new FormControl(defaults[flag], { nonNullable: true })])) as
    { [K in SavingsContentFlag]: FormControl<boolean> };
  const columns = Object.fromEntries(Object.entries(defaults.analysisTableColumns)
    .map(([key, value]) => [key, new FormControl(value, { nonNullable: true })])) as
    { [K in keyof AnalysisTableColumns]: FormControl<AnalysisTableColumns[K]> };
  return new FormGroup({
    ...controls,
    endMonth: new FormControl<number | null>(null),
    endYear: new FormControl<number | null>(null),
    analysisTableColumns: new FormGroup(columns)
  });
}
