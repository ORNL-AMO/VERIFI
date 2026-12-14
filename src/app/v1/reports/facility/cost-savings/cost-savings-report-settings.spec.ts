import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { costSavingsDraft, costSavingsSettingsChanges, costSavingsSettingsDraft } from './cost-savings-report-settings';

describe('Cost Savings editable draft', () => {
  it.each([
    { parent: 'includeAnnual' as const, keys: ['annualSavingsTable', 'annualSavingsGraph', 'annualCumulativeSavingsTable', 'annualCumulativeSavingsGraph'] as const },
    { parent: 'includeMonthly' as const, keys: ['monthlySavingsTable', 'monthlySavingsGraph', 'monthlyCumulativeSavingsTable', 'monthlyCumulativeSavingsGraph'] as const }
  ])('keeps legacy $parent exclusions silent and activates only explicitly selected content', ({ parent, keys }) => {
    const { report } = costSavingsReportFixture();
    const stored = report.costSavingsReportSettings;
    stored[parent] = false;
    for (const key of keys) stored[key] = true;
    const saved = costSavingsDraft(report).settings;
    expect(saved[parent]).toBe(true);
    for (const key of keys) expect(saved[key]).toBe(false);
    expect(costSavingsSettingsChanges(saved, saved, stored)).toEqual({});
    expect(costSavingsSettingsChanges({ ...saved, useCalculatedCostsInsteadOfBillData: false }, saved, stored))
      .toEqual({ useCalculatedCostsInsteadOfBillData: false });
    const selected = { ...saved, [keys[0]]: true };
    expect(costSavingsSettingsChanges(selected, saved, stored)).toEqual({
      [parent]: true, ...Object.fromEntries(keys.map((key, index) => [key, index === 0]))
    });
    expect(stored[parent]).toBe(false);
    for (const key of keys) expect(stored[key]).toBe(true);
  });
  it.each([true, false])('retains the legacy combined comparison choice of %s without opening edits', combined => {
    const { report } = costSavingsReportFixture();
    delete report.costSavingsReportSettings.groupActualVsAdjustedGraph;
    report.costSavingsReportSettings.groupActualVsAdjustedTable = combined;
    const draft = costSavingsDraft(report);
    expect(draft.settings.groupActualVsAdjustedGraph).toBe(combined);
    expect(costSavingsSettingsChanges(draft.settings, costSavingsDraft(report).settings)).toEqual({});
    expect(report.costSavingsReportSettings.groupActualVsAdjustedGraph).toBeUndefined();
  });
  it('does not turn derived, unknown, or absent optional fields into opening edits', () => {
    const { report } = costSavingsReportFixture();
    report.costSavingsReportSettings.isDataComplete = true;
    report.costSavingsReportSettings['future'] = 10;
    delete report.costSavingsReportSettings.calendarizedMetersActualCost;
    const draft = costSavingsDraft(report);
    expect(costSavingsSettingsChanges(costSavingsSettingsDraft(draft.settings), draft.settings)).toEqual({});
    expect(draft.settings['isDataComplete']).toBeUndefined();
    expect(draft.settings['future']).toBeUndefined();
    draft.settings.unitCostTable[2023].group = 0;
    expect(report.costSavingsReportSettings.unitCostTable[2023].group).toBe(2);
    expect(costSavingsSettingsChanges(draft.settings, costSavingsDraft(report).settings)).toEqual({ unitCostTable: { 2023: { group: 0 } } });
  });
});
