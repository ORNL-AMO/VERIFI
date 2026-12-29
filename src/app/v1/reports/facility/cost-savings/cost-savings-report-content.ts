import { CostSavingsFlag } from '@data/account-workspace/cost-savings-report-setup';
type ContentFlag = Exclude<CostSavingsFlag, 'isDataComplete' | 'useCalculatedCostsInsteadOfBillData' | 'includeAnnual' | 'includeMonthly'>;

export interface CostSavingsContentRow {
  readonly key: ContentFlag;
  readonly label: string;
  readonly charts?: ContentFlag;
}

export const COST_SAVINGS_CONTENT: readonly { heading: string; flag?: ContentFlag; rows: readonly CostSavingsContentRow[] }[] = [
  { heading: 'Facility results', flag: 'includeFacility', rows: [
    { key: 'annualSavingsTable', label: 'Annual avoided cost savings', charts: 'annualSavingsGraph' },
    { key: 'monthlySavingsTable', label: 'Monthly avoided cost savings', charts: 'monthlySavingsGraph' },
    { key: 'annualCumulativeSavingsTable', label: 'Cumulative annual avoided cost savings', charts: 'annualCumulativeSavingsGraph' },
    { key: 'monthlyCumulativeSavingsTable', label: 'Cumulative monthly avoided cost savings', charts: 'monthlyCumulativeSavingsGraph' }
  ] },
  { heading: 'Group reports', flag: 'includeGroup', rows: [
    { key: 'groupActualVsAdjustedTable', label: 'Actual vs adjusted costs', charts: 'groupActualVsAdjustedGraph' },
    { key: 'groupAnnualTable', label: 'Annual savings details' },
    { key: 'groupMonthlyTable', label: 'Monthly savings details' }
  ] },
  { heading: 'Cost summaries', rows: [
    { key: 'userCostSummary', label: 'User cost summary' },
    { key: 'calculatedCostSummary', label: 'Calculated cost summary' }
  ] }
];

export const COST_SAVINGS_PRESETS = [
  { id: 'annual', label: 'Facility Annual Summary', monthly: false, groups: false },
  { id: 'annual-groups', label: 'Facility+Groups Annual Summary', monthly: false, groups: true },
  { id: 'facility', label: 'Facility Detail', monthly: true, groups: false },
  { id: 'full', label: 'Full Cost Savings', monthly: true, groups: true }
] as const;
export type CostSavingsPreset = typeof COST_SAVINGS_PRESETS[number];

/** Presets never change rates or cost basis; excluded facility/group scopes retain their child choices. */
export function costSavingsPresetChanges(preset: CostSavingsPreset): Partial<Record<CostSavingsFlag, boolean>> {
  return { includeFacility: true, includeAnnual: true, includeMonthly: true, includeGroup: preset.groups,
    annualSavingsTable: true, annualSavingsGraph: true, annualCumulativeSavingsTable: true, annualCumulativeSavingsGraph: true,
    userCostSummary: true, calculatedCostSummary: true,
    monthlySavingsTable: preset.monthly, monthlySavingsGraph: preset.monthly, monthlyCumulativeSavingsTable: preset.monthly, monthlyCumulativeSavingsGraph: preset.monthly,
    ...(preset.groups ? { groupActualVsAdjustedTable: true, groupActualVsAdjustedGraph: true, groupAnnualTable: true, groupMonthlyTable: preset.monthly } : {}) };
}

export function matchingCostSavingsPreset(settings: Readonly<Partial<Record<CostSavingsFlag, boolean>>>): CostSavingsPreset | undefined {
  return COST_SAVINGS_PRESETS.find(preset => Object.entries(costSavingsPresetChanges(preset)).every(([key, value]) => settings[key] === value));
}
