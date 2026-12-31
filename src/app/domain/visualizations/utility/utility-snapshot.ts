import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';

/** Committed workspace inputs used to resolve calendarized utility evidence. */
export type UtilitySnapshot = Pick<AccountWorkspaceSnapshot,
  'account' | 'facilities' | 'meters' | 'meterData' | 'meterGroups' | 'customEmissions' | 'customFuels' | 'customGWPs'>;
