import { getCostSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { COST_SAVINGS_PRESETS, costSavingsPresetChanges, matchingCostSavingsPreset } from './cost-savings-report-content';

describe('Cost Savings content presets', () => {
  it.each(COST_SAVINGS_PRESETS)('selects the $label preset without changing rates, cost basis, or disabled child choices', preset => {
    const saved = { ...getCostSavingsReportSettings(), unitCostTable: { 2023: { group: 3 } }, useCalculatedCostsInsteadOfBillData: false };
    const changes = costSavingsPresetChanges(preset), next = { ...saved, ...changes };
    expect(matchingCostSavingsPreset(next)?.id).toBe(preset.id);
    expect(next.unitCostTable).toBe(saved.unitCostTable);
    expect(next.useCalculatedCostsInsteadOfBillData).toBe(false);
    if (!preset.groups) expect(next.groupAnnualTable).toBe(saved.groupAnnualTable);
    expect(next.includeAnnual).toBe(true); expect(next.includeMonthly).toBe(true);
    for (const key of ['monthlySavingsTable', 'monthlySavingsGraph', 'monthlyCumulativeSavingsTable', 'monthlyCumulativeSavingsGraph'] as const) {
      expect(next[key]).toBe(preset.monthly);
    }
  });
  it('identifies hand-edited content as Custom', () => {
    const settings = { ...getCostSavingsReportSettings(), ...costSavingsPresetChanges(COST_SAVINGS_PRESETS[3]), annualSavingsTable: false };
    expect(matchingCostSavingsPreset(settings)).toBeUndefined();
  });
});
