import { getEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { emissionsReportFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { emissionsSettingsChanges, rebaseEmissionsSelections } from './emissions-report-setup.models';
import { mergeEmissionsReportSettings } from './merge-emissions-report-settings';

describe('Emissions partial settings', () => {
  it('rebases individual selection flags without reverting unrelated concurrent changes', () => {
    const before = getEmissionsReportSetup();
    before.includedFacilityGroups = [{ facilityId: 'facility', include: true, groups: [
      { groupId: 'a', include: true }, { groupId: 'b', include: true } ] }];
    const current = structuredClone(before), committed = structuredClone(before);
    current.includedFacilityGroups[0].groups[0].include = false;
    committed.includedFacilityGroups[0].groups[1].include = false;
    const rebased = rebaseEmissionsSelections(before, current, committed);
    expect(rebased[0].groups).toEqual([{ groupId: 'a', include: false }, { groupId: 'b', include: false }]);
    expect(emissionsSettingsChanges(committed, { ...current, includedFacilityGroups: rebased }).includedFacilityGroups)
      .toEqual([{ facilityId: 'facility', include: undefined, groups: [{ groupId: 'a', include: false }] }]);
  });
  it('preserves notes, hidden flags and unknown settings while merging only edited flags', () => {
    const snapshot = emissionsReportFixture();
    const saved = { ...snapshot.accountReports[0].betterClimateReportSetup,
      initiativeNotes: [{ year: 2022, note: 'Retain' }], includeCalculationsForGraphs: true, futureSetting: 'retained' };
    const merged = mergeEmissionsReportSettings(saved, { skipIntermediateYears: true }, snapshot.facilities, snapshot.meterGroups);
    expect(merged).toMatchObject({ initiativeNotes: saved.initiativeNotes, includeCalculationsForGraphs: true,
      futureSetting: 'retained', skipIntermediateYears: true });
    expect(saved.skipIntermediateYears).toBe(false);
  });
  it('rejects a group belonging to a different facility and malformed settings', () => {
    const snapshot = emissionsReportFixture(), settings = snapshot.accountReports[0].betterClimateReportSetup;
    expect(() => mergeEmissionsReportSettings(settings, { includedFacilityGroups: [{ facilityId: 'facility', groups: [{ groupId: 'foreign', include: true }] }] },
      snapshot.facilities, [{ ...snapshot.meterGroups[0], guid: 'foreign', facilityId: 'another' }])).toThrow('no longer available');
    expect(() => mergeEmissionsReportSettings(settings, { emissionsDisplay: 'unknown' as 'market' }, snapshot.facilities, snapshot.meterGroups)).toThrow();
  });
});
