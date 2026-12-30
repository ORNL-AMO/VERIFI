import { IdbAccount } from '@data/models/idbModels/account';
import { IdbFacility } from '@data/models/idbModels/facility';
import type { AnalysisCategory } from '@data/models/analysis';

const PROFILE_FIELDS = [
  'name', 'country', 'city', 'state', 'zip', 'address', 'naics1', 'naics2', 'naics3',
  'notes', 'color', 'contactName', 'contactEmail', 'contactPhone'
] as const;
const FACILITY_PROFILE_FIELDS = ['size', 'floorAreaUnit', 'classification'] as const;
const UNIT_FIELDS = [
  'unitsOfMeasure', 'energyUnit', 'electricityUnit', 'massUnit', 'volumeLiquidUnit',
  'volumeGasUnit', 'energyIsSource', 'eGridSubregion'
] as const;
const FINANCIAL_FIELDS = ['fiscalYear', 'fiscalYearMonth', 'fiscalYearCalendarEnd'] as const;

type FacilitySettingsFormChange =
  | { readonly group: 'profile'; readonly values: Readonly<Pick<IdbFacility, typeof PROFILE_FIELDS[number] | typeof FACILITY_PROFILE_FIELDS[number]>> }
  | { readonly group: 'units'; readonly values: Readonly<Pick<IdbFacility, typeof UNIT_FIELDS[number]>> }
  | { readonly group: 'goals'; readonly values: Readonly<Pick<IdbFacility, 'sustainabilityQuestions' | 'isNewFacility'>> }
  | { readonly group: 'financial'; readonly values: Readonly<Pick<IdbFacility, typeof FINANCIAL_FIELDS[number]>> };

export type FacilitySettingsChange = FacilitySettingsFormChange
  | { readonly group: 'goal-off'; readonly category: AnalysisCategory };

/** Capture only the edited group after the existing form normalization has run. */
export function facilitySettingsChange(group: FacilitySettingsFormChange['group'], facility: IdbFacility): FacilitySettingsFormChange {
  switch (group) {
    case 'profile': return { group, values: { ...pickFields(facility, PROFILE_FIELDS), ...pickFields(facility, FACILITY_PROFILE_FIELDS) } };
    case 'units': return { group, values: pickFields(facility, UNIT_FIELDS) };
    case 'goals': return { group, values: { sustainabilityQuestions: { ...facility.sustainabilityQuestions }, isNewFacility: facility.isNewFacility } };
    case 'financial': return { group, values: pickFields(facility, FINANCIAL_FIELDS) };
  }
}

export function applyFacilitySettingsChange(facility: IdbFacility, change: FacilitySettingsChange): IdbFacility {
  if (change.group === 'goal-off') return confirmGoalOff(facility, change.category);
  const updated = { ...facility, ...mirroredValues(change) };
  if (change.group === 'profile') return { ...updated, ...pickFields(change.values, FACILITY_PROFILE_FIELDS) };
  if (change.group === 'goals') return { ...updated, isNewFacility: change.values.isNewFacility };
  return updated;
}

export function applyAccountSettingsChange(account: IdbAccount, change: FacilitySettingsChange): IdbAccount {
  if (change.group === 'goal-off') return confirmGoalOff(account, change.category);
  return { ...account, ...mirroredValues(change) };
}

/** Record a choice for a goal already off. An active goal must be turned off in Settings. */
export function confirmGoalOff<T extends Pick<IdbFacility, 'sustainabilityQuestions'>>(owner: T, category: AnalysisCategory): T {
  const questions = owner.sustainabilityQuestions;
  const confirmation = `${category}GoalOffConfirmed` as const;
  if (questions?.[`${category}ReductionGoal`] !== false || questions[confirmation] === true) return owner;
  return { ...owner, sustainabilityQuestions: { ...questions, [confirmation]: true } };
}

function mirroredValues(change: FacilitySettingsFormChange) {
  switch (change.group) {
    case 'profile': return pickFields(change.values, PROFILE_FIELDS);
    case 'units': return pickFields(change.values, UNIT_FIELDS);
    case 'goals': return { sustainabilityQuestions: { ...change.values.sustainabilityQuestions } };
    case 'financial': return pickFields(change.values, FINANCIAL_FIELDS);
  }
}

function pickFields<T, K extends keyof T>(record: T, keys: readonly K[]): Pick<T, K> {
  const values = {} as Pick<T, K>;
  for (const key of keys) values[key] = record[key];
  return values;
}
