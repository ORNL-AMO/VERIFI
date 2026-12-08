import { FormControl, FormGroup } from '@angular/forms';
import { AnalysisTableColumns } from '@data/models/analysis';
import { getSavingsReportSettings, IdbFacilityReport, SavingsFacilityReportSettings } from '@data/models/idbModels/facilityReport';
import { SAVINGS_CONTENT, SavingsContentFlag } from './savings-report-content';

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
