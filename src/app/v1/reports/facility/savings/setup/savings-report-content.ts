import { SAVINGS_CONTENT, SavingsContentFlag } from '../savings-report-settings';

const ANNUAL = 'facilityAnnualResultsTable';
const GROUP_ANNUAL = 'groupAnnualResultsTable';
const FACILITY_MONTHLY = 'facilityMonthlyResults';
const GROUP_MONTHLY = 'groupMonthlyResults';

export const SAVINGS_CONTENT_PRESETS = [
  { id: 'annual', label: 'Facility Annual Summary', rows: [ANNUAL] },
  { id: 'annual-groups', label: 'Facility+Groups Annual Summary', rows: [ANNUAL, GROUP_ANNUAL] },
  { id: 'facility', label: 'Facility Detail', rows: [ANNUAL, FACILITY_MONTHLY] },
  { id: 'facility-groups', label: 'Facility+Groups Detail', rows: [ANNUAL, FACILITY_MONTHLY, GROUP_ANNUAL, GROUP_MONTHLY] },
  { id: 'full', label: 'Full Savings', rows: SAVINGS_CONTENT.flatMap(group => group.rows.map(row => row.key)) }
] as const satisfies readonly { id: string; label: string; rows: readonly SavingsContentFlag[] }[];

export type SavingsContentPreset = typeof SAVINGS_CONTENT_PRESETS[number];

/** Keep saved child choices when their parent is excluded by the selected preset. */
export function savingsContentPresetChanges(preset: SavingsContentPreset): Partial<Record<SavingsContentFlag, boolean>> {
  const selected = new Set<SavingsContentFlag>(preset.rows);
  const changes: Partial<Record<SavingsContentFlag, boolean>> = {};
  for (const group of SAVINGS_CONTENT) {
    changes[group.flag] = group.rows.some(row => selected.has(row.key));
    if (!changes[group.flag]) continue;
    for (const row of group.rows) {
      if (row.parent && !selected.has(row.parent)) continue;
      const included = selected.has(row.key);
      changes[row.key] = included;
      if (included && row.table) changes[row.table] = true;
      if (included && row.charts) changes[row.charts] = true;
    }
  }
  return changes;
}

export function matchingSavingsContentPreset(settings: Readonly<Record<SavingsContentFlag, boolean>>): SavingsContentPreset | undefined {
  return SAVINGS_CONTENT_PRESETS.find(preset =>
    Object.entries(savingsContentPresetChanges(preset)).every(([key, value]) => settings[key] === value));
}
