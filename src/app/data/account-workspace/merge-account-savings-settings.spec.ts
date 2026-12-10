import { getAccountSavingsReportSetup } from '@data/models/idbModels/accountReport';
import { mergeAccountSavingsSettings } from './merge-account-savings-settings';

describe('account Savings settings patches', () => {
  it('preserves linked identity, unknown saved settings, false flags, and unedited columns', () => {
    const saved = { ...getAccountSavingsReportSetup(), analysisItemId: 'analysis', includeAnnualResults: false, future: 'retained' };
    saved.analysisTableColumns.bankedSavings = true;
    const before = structuredClone(saved);
    const result = mergeAccountSavingsSettings(saved, { numberOfTopPerformers: 0, analysisTableColumns: { actualEnergy: false } });
    expect(result).toMatchObject({ analysisItemId: 'analysis', includeAnnualResults: false, future: 'retained', numberOfTopPerformers: 0,
      analysisTableColumns: { actualEnergy: false, bankedSavings: true } });
    expect(saved).toEqual(before);
  });
  it.each([{ numberOfTopPerformers: -1 }, { numberOfTopPerformers: 11 }, { numberOfTopPerformers: 1.5 },
    { analysisItemId: 'other' }, { includeAnnualResults: 'yes' }, { analysisTableColumns: { savings: 'yes' } }, { other: true }])('rejects malformed or unsupported patches %j', changes => {
    expect(() => mergeAccountSavingsSettings(getAccountSavingsReportSetup(), changes as never)).toThrow('Savings report setting');
  });
});
