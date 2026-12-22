import { FormControl, FormGroup, ValidatorFn } from '@angular/forms';
import { validCostSavingsRate } from '@domain/reports/cost-savings-report';
import { CostSavingsFlag, CostSavingsSetupChanges } from '@data/account-workspace/cost-savings-report-setup';
import { CostSavingsReportSettings, getCostSavingsReportSettings, IdbFacilityReport, YearGroupData } from '@data/models/idbModels/facilityReport';
import { changedReportFields } from '@app/v1/reports/shared/editing/report-draft-fields';

export const costSavingsRatePrecisionValidator: ValidatorFn = control =>
  control.value == null || validCostSavingsRate(control.value) ? null : { costPrecision: true };

export const COST_SAVINGS_OPTIONS: readonly { key: Exclude<CostSavingsFlag, 'isDataComplete'>; label: string; parent?: CostSavingsFlag }[] = [
  { key: 'includeFacility', label: 'Facility Reports' },
  { key: 'includeAnnual', label: 'Facility Annual Results', parent: 'includeFacility' },
  { key: 'annualSavingsTable', label: 'Annual Avoided Cost Savings Table', parent: 'includeFacility' },
  { key: 'annualSavingsGraph', label: 'Annual Avoided Cost Savings Graph', parent: 'includeFacility' },
  { key: 'annualCumulativeSavingsTable', label: 'Cumulative Avoided Cost Savings Table', parent: 'includeFacility' },
  { key: 'annualCumulativeSavingsGraph', label: 'Cumulative Avoided Cost Savings Graph', parent: 'includeFacility' },
  { key: 'includeMonthly', label: 'Facility Monthly Results', parent: 'includeFacility' },
  { key: 'monthlySavingsTable', label: 'Monthly Avoided Cost Savings Table', parent: 'includeFacility' },
  { key: 'monthlySavingsGraph', label: 'Monthly Avoided Cost Savings Graph', parent: 'includeFacility' },
  { key: 'monthlyCumulativeSavingsTable', label: 'Monthly Cumulative Avoided Cost Savings Table', parent: 'includeFacility' },
  { key: 'monthlyCumulativeSavingsGraph', label: 'Monthly Cumulative Avoided Cost Savings Graph', parent: 'includeFacility' },
  { key: 'userCostSummary', label: 'User Cost Summary' },
  { key: 'calculatedCostSummary', label: 'Calculated Cost Summary' },
  { key: 'includeGroup', label: 'Group Reports' },
  { key: 'groupActualVsAdjustedTable', label: 'Actual vs Adjusted Costs', parent: 'includeGroup' },
  { key: 'groupActualVsAdjustedGraph', label: 'Actual vs Adjusted Costs Chart', parent: 'includeGroup' },
  { key: 'groupAnnualTable', label: 'Annual Savings Details', parent: 'includeGroup' },
  { key: 'groupMonthlyTable', label: 'Monthly Savings Details', parent: 'includeGroup' }
];

type SettingsDraft = Omit<CostSavingsReportSettings, 'endMonth' | 'endYear' | 'isDataComplete'> & { endMonth: number | null; endYear: number | null };
export interface CostSavingsDraft { name: string; analysis: string | null; settings: SettingsDraft; }

const LEGACY_PERIOD_CONTENT = {
  includeAnnual: ['annualSavingsTable', 'annualSavingsGraph', 'annualCumulativeSavingsTable', 'annualCumulativeSavingsGraph'],
  includeMonthly: ['monthlySavingsTable', 'monthlySavingsGraph', 'monthlyCumulativeSavingsTable', 'monthlyCumulativeSavingsGraph']
} as const;

export function costSavingsSettingsDraft(saved?: Partial<SettingsDraft>): SettingsDraft {
  const defaults = getCostSavingsReportSettings();
  const flags = Object.fromEntries([...COST_SAVINGS_OPTIONS.map(option => option.key), 'useCalculatedCostsInsteadOfBillData' as const]
    .map(key => [key, saved?.[key] ?? (key === 'groupActualVsAdjustedGraph' ? saved?.groupActualVsAdjustedTable : undefined) ?? defaults[key]])) as Pick<SettingsDraft, Exclude<CostSavingsFlag, 'isDataComplete'>>;
  // Show effective choices from older reports without retaining an invisible period gate in v1.
  for (const parent of ['includeAnnual', 'includeMonthly'] as const) {
    if (saved?.[parent] === false) for (const key of LEGACY_PERIOD_CONTENT[parent]) flags[key] = false;
    flags[parent] = true;
  }
  return structuredClone({ ...flags, endMonth: saved?.endMonth ?? null, endYear: saved?.endYear ?? null,
    unitCostTable: saved?.unitCostTable ?? {}, groupUnits: saved?.groupUnits ?? {}, calendarizedMetersActualCost: saved?.calendarizedMetersActualCost ?? {} });
}

export function costSavingsDraft(report?: IdbFacilityReport): CostSavingsDraft {
  return { name: report?.name ?? '', analysis: report?.analysisItemId ?? null, settings: costSavingsSettingsDraft(report?.costSavingsReportSettings) };
}

export function costSavingsSettingsForm() {
  const defaults = getCostSavingsReportSettings();
  const flags = Object.fromEntries([...COST_SAVINGS_OPTIONS.map(option => option.key), 'useCalculatedCostsInsteadOfBillData' as const]
    .map(key => [key, new FormControl(defaults[key], { nonNullable: true })])) as
    { [K in Exclude<CostSavingsFlag, 'isDataComplete'>]: FormControl<boolean> };
  return new FormGroup({ ...flags,
    endMonth: new FormControl<number | null>(null), endYear: new FormControl<number | null>(null),
    unitCostTable: new FormControl<YearGroupData>({}, { nonNullable: true }),
    groupUnits: new FormControl<Record<string, string>>({}, { nonNullable: true }),
    calendarizedMetersActualCost: new FormControl<YearGroupData>({}, { nonNullable: true }) });
}

export function costSavingsSettingsChanges(draft: SettingsDraft, saved: SettingsDraft,
  stored: Pick<CostSavingsReportSettings, 'includeAnnual' | 'includeMonthly'> = saved): CostSavingsSetupChanges {
  const fields = changedReportFields(draft, saved);
  for (const parent of ['includeAnnual', 'includeMonthly'] as const) {
    const keys = LEGACY_PERIOD_CONTENT[parent];
    if (stored?.[parent] === false && keys.some(key => fields[key] !== undefined)) {
      fields[parent] = true;
      // Activating an old period must not reveal siblings the user sees as unchecked.
      for (const key of keys) fields[key] = draft[key];
    }
  }
  if (fields.groupUnits) fields.groupUnits = changedReportFields(draft.groupUnits, saved.groupUnits);
  for (const key of ['unitCostTable', 'calendarizedMetersActualCost'] as const) {
    if (!fields[key]) continue;
    fields[key] = Object.fromEntries(Object.entries(draft[key] ?? {}).flatMap(([year, cells]) => {
      const changed = Object.fromEntries(Object.entries(cells).filter(([group, rate]) => rate !== saved[key]?.[year]?.[group]));
      return Object.keys(changed).length ? [[year, changed]] : [];
    }));
  }
  return fields;
}
