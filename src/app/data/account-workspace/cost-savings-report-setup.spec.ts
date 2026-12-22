import { getCostSavingsReportSettings } from '@data/models/idbModels/facilityReport';
import { mergeCostSavingsSettings } from './cost-savings-report-setup';

describe('Cost Savings setup patches', () => {
  it('rejects excessive entered precision while retaining full-precision calculated bill costs', () => {
    const saved = getCostSavingsReportSettings();
    expect(() => mergeCostSavingsSettings(saved, { unitCostTable: { 2023: { group: .1234 } } })).toThrow('two decimal places');
    const merged = mergeCostSavingsSettings(saved, { unitCostTable: { 2023: { group: .29 } }, calendarizedMetersActualCost: { 2023: { group: 123.45678 } } });
    expect(merged.unitCostTable[2023].group).toBe(.29);
    expect(merged.calendarizedMetersActualCost[2023].group).toBe(123.45678);
  });

  it.each([true, false])('preserves older combined comparison choices (%s) when saving unrelated settings', combined => {
    const saved = getCostSavingsReportSettings();
    delete saved.groupActualVsAdjustedGraph;
    saved.groupActualVsAdjustedTable = combined;
    const merged = mergeCostSavingsSettings(saved, { monthlySavingsTable: true });
    expect(merged.groupActualVsAdjustedGraph).toBe(combined);
    expect(mergeCostSavingsSettings(merged, { groupActualVsAdjustedGraph: !combined })).toMatchObject({
      groupActualVsAdjustedTable: combined, groupActualVsAdjustedGraph: !combined
    });
  });
  it('merges individual rate cells and preserves unrelated and unknown settings', () => {
    const saved = { ...getCostSavingsReportSettings(), futureSetting: 'retained', unitCostTable: { 2023: { a: 1, b: 2 }, 2024: { a: 3 } } };
    const original = structuredClone(saved);
    const merged = mergeCostSavingsSettings(saved, { endMonth: 0, unitCostTable: { 2023: { a: 0 } } });
    expect(merged.endMonth).toBe(0);
    expect(merged.unitCostTable).toEqual({ 2023: { a: 0, b: 2 }, 2024: { a: 3 } });
    expect(merged['futureSetting']).toBe('retained');
    expect(saved).toEqual(original);
  });
  it.each([{ endMonth: 12 }, { endYear: 1.5 }, { unitCostTable: { 2023: { a: Infinity } } }, { isDataComplete: true }])('rejects invalid or caller-derived settings %j', changes => {
    expect(() => mergeCostSavingsSettings(getCostSavingsReportSettings(), changes)).toThrow();
  });
  it('retains incomplete drafts with explicitly cleared cells and period', () => {
    const saved = { ...getCostSavingsReportSettings(), endYear: 2023, unitCostTable: { 2023: { a: 3 } } };
    const merged = mergeCostSavingsSettings(saved, { endYear: null, unitCostTable: { 2023: { a: null } } });
    expect(merged.endYear).toBeUndefined();
    expect(merged.unitCostTable[2023].a).toBeNull();
  });
});
