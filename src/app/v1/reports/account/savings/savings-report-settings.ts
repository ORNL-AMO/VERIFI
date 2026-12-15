import { FormControl, FormGroup } from '@angular/forms';
import { AnalysisTableColumns } from '@data/models/analysis';
import { AccountSavingsReportSetup } from '@data/models/overview-report';
import { getAccountSavingsReportSetup, IdbAccountReport } from '@data/models/idbModels/accountReport';

export type AccountSavingsFlag = Exclude<keyof AccountSavingsReportSetup, 'analysisItemId' | 'analysisTableColumns' | 'numberOfTopPerformers'>;
export const ACCOUNT_SAVINGS_FLAGS = Object.keys(getAccountSavingsReportSetup()).filter(key => typeof getAccountSavingsReportSetup()[key] === 'boolean') as AccountSavingsFlag[];
export function accountSavingsSettings(saved?: AccountSavingsReportSetup) {
  const defaults = getAccountSavingsReportSetup();
  const settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, saved?.[key] ?? value])) as unknown as AccountSavingsReportSetup;
  const columns = Object.fromEntries(Object.entries(defaults.analysisTableColumns)
    .map(([key, value]) => [key, saved?.analysisTableColumns?.[key] ?? value])) as unknown as AnalysisTableColumns;
  return { ...settings, analysisTableColumns: structuredClone(columns) };
}
export function savingsDraft(report?: IdbAccountReport, analysis: string | null = null) {
  const { analysisItemId: _analysis, ...settings } = accountSavingsSettings(report?.accountSavingsReportSetup);
  return { name: report?.name ?? '', analysis, settings: { ...settings, endMonth: report?.endMonth ?? null, endYear: report?.endYear ?? null } };
}
export type SavingsDraft = ReturnType<typeof savingsDraft>;
/** Keep the same field ordering as durable hydration for the autosave controller's equality contract. */
export function savingsSettingsDraft(settings: SavingsDraft['settings']): SavingsDraft['settings'] {
  const { endMonth, endYear, ...content } = settings;
  const { analysisItemId: _analysis, ...saved } = accountSavingsSettings({ ...getAccountSavingsReportSetup(), ...content });
  return { ...saved, endMonth, endYear };
}
export function savingsSettingsForm() {
  const defaults = getAccountSavingsReportSetup();
  const flags = Object.fromEntries(ACCOUNT_SAVINGS_FLAGS.map(flag => [flag, new FormControl(defaults[flag], { nonNullable: true })])) as { [K in AccountSavingsFlag]: FormControl<boolean> };
  const columns = Object.fromEntries(Object.entries(defaults.analysisTableColumns).map(([key, value]) => [key, new FormControl(value, { nonNullable: true })])) as { [K in keyof AnalysisTableColumns]: FormControl<AnalysisTableColumns[K]> };
  return new FormGroup({ ...flags, endMonth: new FormControl<number | null>(null), endYear: new FormControl<number | null>(null),
    numberOfTopPerformers: new FormControl(defaults.numberOfTopPerformers, { nonNullable: true }), analysisTableColumns: new FormGroup(columns) });
}
