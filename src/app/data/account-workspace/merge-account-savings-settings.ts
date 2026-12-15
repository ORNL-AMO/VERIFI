import { AccountSavingsReportSetup } from '@data/models/overview-report';
import { getAccountSavingsReportSetup } from '@data/models/idbModels/accountReport';
import { AccountReportSetupChanges } from './account-report-setup.models';
import { mergeResultColumns } from './report-result-columns';
import { WorkspaceWriteError } from './workspace-commands.models';

export function mergeAccountSavingsSettings(saved: AccountSavingsReportSetup | undefined,
  changes: NonNullable<AccountReportSetupChanges['savings']>): AccountSavingsReportSetup {
  const defaults = getAccountSavingsReportSetup(), settings = { ...defaults, ...saved };
  const invalid = (): never => { throw new WorkspaceWriteError('validation-failed', 'An account Savings report setting is invalid.'); };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (key === 'analysisTableColumns') settings.analysisTableColumns = mergeResultColumns(defaults.analysisTableColumns, saved?.analysisTableColumns, value, invalid);
    else if (key === 'numberOfTopPerformers') {
      if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 10) invalid();
      settings.numberOfTopPerformers = value as number;
    } else {
      if (!Object.hasOwn(defaults, key) || key === 'analysisItemId' || typeof value !== 'boolean') invalid();
      Object.assign(settings, { [key]: value });
    }
  }
  return settings;
}
