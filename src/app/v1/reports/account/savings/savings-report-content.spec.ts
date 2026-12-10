import { getAccountSavingsReportSetup } from '@data/models/idbModels/accountReport';
import { ACCOUNT_SAVINGS_CONTENT_PRESETS, accountSavingsContentPresetChanges, matchingAccountSavingsContentPreset } from './savings-report-content';

describe('Account Savings content presets', () => {
  it.each(ACCOUNT_SAVINGS_CONTENT_PRESETS)('recognizes $label after applying it without changing other settings', preset => {
    const before = getAccountSavingsReportSetup(), saved = structuredClone(before);
    const changes = accountSavingsContentPresetChanges(preset);
    expect(matchingAccountSavingsContentPreset({ ...before, ...changes })?.id).toBe(preset.id);
    expect(before).toEqual(saved);
    for (const key of ['analysisItemId', 'analysisTableColumns', 'numberOfTopPerformers', 'includePerformanceActual',
      'includePerformanceAdjusted', 'includePerformanceSavings', 'includePerformanceContribution']) expect(changes).not.toHaveProperty(key);
  });

  it('limits the annual summary to account annual tables and retains excluded child choices', () => {
    const changes = accountSavingsContentPresetChanges(ACCOUNT_SAVINGS_CONTENT_PRESETS[0]);
    expect(changes).toEqual({ includeAnnualResults: true, includeAnnualResultsTable: true, includeAnnualResultsGraph: false,
      includeAccountMonthlyTable: false, includeAccountMonthlyResults: false, includeFacilityResults: false, includePerformanceResults: false });
  });

  it('includes account and facility detail in the detail preset, and performance in Full Savings', () => {
    const detail = accountSavingsContentPresetChanges(ACCOUNT_SAVINGS_CONTENT_PRESETS[3]);
    expect(detail).toMatchObject({ includeAnnualResults: true, includeAnnualResultsTable: true, includeAnnualResultsGraph: true,
      includeAccountMonthlyTable: true, includeAccountMonthlyResults: true, includeFacilityResults: true,
      includeFacilityResultsTable: true, includeFacilityResultsGraph: true, includeFacilityMonthlyResultsGraph: true, includePerformanceResults: false });
    const full = accountSavingsContentPresetChanges(ACCOUNT_SAVINGS_CONTENT_PRESETS[4]);
    expect(Object.values(full).every(Boolean)).toBe(true);
    expect(full).toMatchObject({ includePerformanceResults: true, includePerformanceResultsTable: true, includePerformanceResultsGraph: true });
  });

  it('identifies manual changes as Custom while ignoring child choices under excluded scopes', () => {
    const annual = { ...getAccountSavingsReportSetup(), ...accountSavingsContentPresetChanges(ACCOUNT_SAVINGS_CONTENT_PRESETS[0]) };
    expect(matchingAccountSavingsContentPreset({ ...annual, includePerformanceResultsTable: false, includeFacilityResultsGraph: false })?.id).toBe('annual');
    expect(matchingAccountSavingsContentPreset({ ...annual, includeAccountMonthlyTable: true })).toBeUndefined();
  });
});
