import type { AccountSavingsFlag } from './savings-report-settings';

interface ContentGroup {
  readonly label: string;
  readonly flag: AccountSavingsFlag;
  readonly rows: readonly { readonly label: string; readonly table?: AccountSavingsFlag; readonly chart?: AccountSavingsFlag }[];
}

export const ACCOUNT_SAVINGS_CONTENT: readonly ContentGroup[] = [
  { label: 'Account results', flag: 'includeAnnualResults', rows: [
    { label: 'Annual results', table: 'includeAnnualResultsTable', chart: 'includeAnnualResultsGraph' },
    { label: 'Monthly results', table: 'includeAccountMonthlyTable', chart: 'includeAccountMonthlyResults' }] },
  { label: 'Facility results', flag: 'includeFacilityResults', rows: [
    { label: 'Annual results', table: 'includeFacilityResultsTable', chart: 'includeFacilityResultsGraph' },
    { label: 'Monthly results', chart: 'includeFacilityMonthlyResultsGraph' }] },
  { label: 'Facility performance', flag: 'includePerformanceResults', rows: [
    { label: 'Performance results', table: 'includePerformanceResultsTable', chart: 'includePerformanceResultsGraph' }] }
];

const ACCOUNT_ANNUAL = ['includeAnnualResultsTable'] as const;
const FACILITY_ANNUAL = ['includeFacilityResultsTable'] as const;
const ACCOUNT_DETAIL = [...ACCOUNT_ANNUAL, 'includeAnnualResultsGraph', 'includeAccountMonthlyTable', 'includeAccountMonthlyResults'] as const;
const FACILITY_DETAIL = [...FACILITY_ANNUAL, 'includeFacilityResultsGraph', 'includeFacilityMonthlyResultsGraph'] as const;
const groupOptions = (group: ContentGroup) => group.rows.flatMap(row => [row.table, row.chart].filter((key): key is AccountSavingsFlag => !!key));

export const ACCOUNT_SAVINGS_CONTENT_PRESETS = [
  { id: 'annual', label: 'Account Annual Summary', flags: ACCOUNT_ANNUAL },
  { id: 'annual-facilities', label: 'Account+Facilities Annual Summary', flags: [...ACCOUNT_ANNUAL, ...FACILITY_ANNUAL] },
  { id: 'account', label: 'Account Detail', flags: ACCOUNT_DETAIL },
  { id: 'account-facilities', label: 'Account+Facilities Detail', flags: [...ACCOUNT_DETAIL, ...FACILITY_DETAIL] },
  { id: 'full', label: 'Full Savings', flags: ACCOUNT_SAVINGS_CONTENT.flatMap(groupOptions) }
] as const satisfies readonly { id: string; label: string; flags: readonly AccountSavingsFlag[] }[];

export type AccountSavingsContentPreset = typeof ACCOUNT_SAVINGS_CONTENT_PRESETS[number];

/** Excluded scopes retain their saved child choices, like Facility Savings presets. */
export function accountSavingsContentPresetChanges(preset: AccountSavingsContentPreset): Partial<Record<AccountSavingsFlag, boolean>> {
  const selected = new Set<AccountSavingsFlag>(preset.flags);
  const changes: Partial<Record<AccountSavingsFlag, boolean>> = {};
  for (const group of ACCOUNT_SAVINGS_CONTENT) {
    const options = groupOptions(group);
    changes[group.flag] = options.some(key => selected.has(key));
    if (changes[group.flag]) for (const key of options) changes[key] = selected.has(key);
  }
  return changes;
}

export function matchingAccountSavingsContentPreset(settings: Readonly<Record<AccountSavingsFlag, boolean>>): AccountSavingsContentPreset | undefined {
  return ACCOUNT_SAVINGS_CONTENT_PRESETS.find(preset =>
    Object.entries(accountSavingsContentPresetChanges(preset)).every(([key, value]) => settings[key] === value));
}
