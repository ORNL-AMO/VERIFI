import { WorkspaceBackupSnapshotBuilder } from './backup-snapshot-builder.service';
import { CURRENT_DATA_VERSION } from '@data/indexedDB/data-migrations/data-migration.models';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { BackupExportCoordinator } from './backup-export-coordinator.service';
import { BackupPreparationService } from './backup-preparation.service';
import { effectiveExpectedRangeSettings, effectiveWeatherGapHours } from '@shared/settings-forms/data-validation-settings';

describe('WorkspaceBackupSnapshotBuilder', () => {
  it('preserves gap policy and source evidence in both backup scopes without rewriting older rows', () => {
    const original = createSnapshot();
    const evidence = { longestGapMinutes: 1200, missingSource: false };
    const snapshot = {
      ...original,
      account: { ...original.account, weatherGapSettings: { enabled: false, thresholdHours: 18 } },
      facilities: original.facilities.map(facility => ({
        ...facility, weatherGapSettings: { enabled: true, thresholdHours: 24, useAccountSettings: false }
      })),
      predictorData: original.predictorData.map((reading, index) => index ? reading : { ...reading, weatherSourceEvidence: evidence })
    };
    const builder = new WorkspaceBackupSnapshotBuilder(), preparation = new BackupPreparationService();
    const accountBackup = preparation.prepare(JSON.parse(JSON.stringify(builder.buildAccountBackup(snapshot))));
    const facilityBackup = preparation.prepare(JSON.parse(JSON.stringify(builder.buildFacilityBackup(snapshot, 'facility-a'))));
    expect(accountBackup.dataVersion).toBe(CURRENT_DATA_VERSION);
    expect(effectiveWeatherGapHours(accountBackup.account)).toBeNull();
    expect(effectiveWeatherGapHours(accountBackup.account, accountBackup.facilities[0])).toBe(24);
    expect(facilityBackup.facility.weatherGapSettings).toEqual(snapshot.facilities[0].weatherGapSettings);
    expect(facilityBackup.predictorDataV2[0].weatherSourceEvidence).toEqual(evidence);
    expect(accountBackup.predictorDataV2[0].weatherSourceEvidence).toEqual(evidence);
    expect(accountBackup.predictorDataV2[1].weatherSourceEvidence).toBeUndefined();
  });
  it.each([12345, '00012345', 'UTIL-A42'])('preserves account identifier %s through account and facility backups', accountNumber => {
    const original = createSnapshot();
    const snapshot = { ...original, meters: original.meters.map(meter => ({ ...meter, accountNumber })) };
    const builder = new WorkspaceBackupSnapshotBuilder(), preparation = new BackupPreparationService();
    const account = preparation.prepare(JSON.parse(JSON.stringify(builder.buildAccountBackup(snapshot))));
    const facility = preparation.prepare(JSON.parse(JSON.stringify(builder.buildFacilityBackup(snapshot, 'facility-a'))));
    expect(account.meters[0].accountNumber).toBe(accountNumber);
    expect(facility.meters[0].accountNumber).toBe(accountNumber);
    expect(account.dataVersion).toBe(CURRENT_DATA_VERSION);
  });

  it('preserves optional review receipts in current backups while older records remain unreviewed', () => {
    const original = createSnapshot();
    const review = { checksVersion: 1, reportYear: 2023, inputFingerprint: 'reviewed-inputs', reviewedAt: '2026-01-01T00:00:00Z' };
    const snapshot = { ...original, facilityAnalyses: original.facilityAnalyses.map((analysis, index) => index === 0 ? { ...analysis, dataCheckReviews: [review] } : analysis) };
    const builder = new WorkspaceBackupSnapshotBuilder();
    const backup = new BackupPreparationService().prepare(JSON.parse(JSON.stringify(builder.buildAccountBackup(snapshot))));
    expect(backup.dataVersion).toBe(CURRENT_DATA_VERSION);
    expect(backup.facilityAnalysisItems[0].dataCheckReviews).toEqual([review]);
    expect(builder.buildAccountBackup(original).facilityAnalysisItems[0].dataCheckReviews).toBeUndefined();
  });
  it('round trips account and facility expected-range settings without a version change', () => {
    const original = createSnapshot();
    const snapshot = { ...original,
      account: { ...original.account, expectedRangeSettings: { enabled: false } },
      facilities: original.facilities.map(facility => ({ ...facility, expectedRangeSettings: { enabled: true, useAccountSettings: false } }))
    };
    const builder = new WorkspaceBackupSnapshotBuilder();
    const preparation = new BackupPreparationService();
    const accountBackup = preparation.prepare(JSON.parse(JSON.stringify(builder.buildAccountBackup(snapshot))));
    expect(accountBackup.dataVersion).toBe(CURRENT_DATA_VERSION);
    expect(accountBackup.account.expectedRangeSettings).toEqual({ enabled: false });
    expect(accountBackup.facilities[0].expectedRangeSettings).toEqual({ enabled: true, useAccountSettings: false });
    const facilityBackup = preparation.prepare(JSON.parse(JSON.stringify(builder.buildFacilityBackup(snapshot, 'facility-a'))));
    expect(facilityBackup.facility.expectedRangeSettings).toEqual({ enabled: true, useAccountSettings: false });
    expect(effectiveExpectedRangeSettings(accountBackup.account, accountBackup.facilities[0]).enabled).toBe(true);
  });
  it('builds an account backup from one snapshot and removes local machine backup fields', () => {
    const builder = new WorkspaceBackupSnapshotBuilder();
    const snapshot = createSnapshot();

    const backup = builder.buildAccountBackup(snapshot);

    expect(backup.dataVersion).toBe(CURRENT_DATA_VERSION);
    expect(backup.backupFileType).toBe('Account');
    expect(backup.dataBackupId).toBeTruthy();
    expect(backup.account.guid).toBe('account-a');
    expect(backup.account.dataBackupFilePath).toBeUndefined();
    expect(backup.account.dataBackupId).toBeUndefined();
    expect(backup.account.lastBackup).toBeUndefined();
    expect(backup.account.statusWarningDismissals).toEqual(snapshot.account.statusWarningDismissals);
    expect(backup.facilities).toHaveLength(2);
    expect(backup.meters[0]).toEqual(expect.objectContaining({
      displayEnergyUnit: 'GJ', displayEnergyIsSource: true
    }));
    expect(backup.facilityAnalysisItems[0].groups[0].models).toEqual([]);
    expect(snapshot.account.dataBackupFilePath).toBe('/tmp/account-a.json');
  });

  it('builds a facility backup without cross-facility leakage', () => {
    const builder = new WorkspaceBackupSnapshotBuilder();
    const snapshot = createSnapshot();

    const backup = builder.buildFacilityBackup(snapshot, 'facility-a');

    expect(backup.backupFileType).toBe('Facility');
    expect(backup.dataBackupId).toBeTruthy();
    expect(backup.facility.guid).toBe('facility-a');
    expect(backup.account).toBeUndefined();
    expect(backup.meters.map(item => item.facilityId)).toEqual(['facility-a']);
    expect(backup.groups.map(item => item.facilityId)).toEqual(['facility-a']);
    expect(backup.predictors.map(item => item.facilityId)).toEqual(['facility-a']);
    expect(backup.facilityReports.map(item => item.facilityId)).toEqual(['facility-a']);
  });

  it('preserves missing energy-use and meter-group references without synthesizing groups', () => {
    const original = createSnapshot();
    const snapshot = { ...original, energyUseEquipment: original.energyUseEquipment.map(item => ({ ...item,
      energyUseGroupId: 'missing-energy-group', utilityMeterGroupIds: ['missing-meter-group'] })) };
    const builder = new WorkspaceBackupSnapshotBuilder(), preparation = new BackupPreparationService();

    for (const backup of [builder.buildAccountBackup(snapshot), builder.buildFacilityBackup(snapshot, 'facility-a')]) {
      const prepared = preparation.prepare(JSON.parse(JSON.stringify(backup)));
      expect(prepared.facilityEnergyUseEquipment.every(item => item.energyUseGroupId === 'missing-energy-group'
        && item.utilityMeterGroupIds[0] === 'missing-meter-group')).toBe(true);
      expect(prepared.facilityEnergyUseGroups.some(group => group.guid === 'missing-energy-group')).toBe(false);
      expect(prepared.groups.some(group => group.guid === 'missing-meter-group')).toBe(false);
    }
    expect(original.energyUseEquipment[0].energyUseGroupId).toBe('energy-group-a');
  });

  it.each(['energy-use', 'meter'] as const)('rejects known cross-facility %s links before facility filtering', kind => {
    const original = createSnapshot();
    const snapshot = { ...original, energyUseEquipment: original.energyUseEquipment.map(item => item.facilityId === 'facility-a'
      ? { ...item, ...(kind === 'energy-use' ? { energyUseGroupId: 'energy-group-b' } : { utilityMeterGroupIds: ['group-b'] }) } : item) };
    const builder = new WorkspaceBackupSnapshotBuilder();

    expect(() => builder.buildAccountBackup(snapshot)).toThrow('group owned by another account or facility');
    expect(() => builder.buildFacilityBackup(snapshot, 'facility-a')).toThrow('group owned by another account or facility');
  });

  it.each([true, false])('blocks production export of a selected model with a missing predictor (also in group: %s)', missingInGroup => {
    const builder = new WorkspaceBackupSnapshotBuilder();
    const snapshot = createSnapshot();
    snapshot.facilityAnalyses[0].groups[0] = {
      analysisType: 'regression',
      idbGroupId: 'group-a',
      isGeneratedModel: true,
      selectedModelId: 'model-a',
      regressionModelYear: 2026,
      regressionConstant: 10,
      predictorVariables: [
        { id: 'predictor-a', name: 'Predictor A', regressionCoefficient: 2 },
        ...(missingInGroup ? [{ id: 'predictor-missing', name: 'Missing', regressionCoefficient: 3 }] : [])
      ],
      models: [{
        modelId: 'model-a',
        coef: [10, 2, 3],
        t: { p: [0.01, 0.02, 0.03] },
        predictorVariables: [
          { id: 'predictor-a', name: 'Predictor A' },
          { id: 'predictor-missing', name: 'Missing' }
        ]
      }]
    } as any;
    const store = new AccountWorkspaceStore();
    store.publish(snapshot);
    const coordinator = new BackupExportCoordinator(store, undefined, builder, undefined, undefined);

    expect(() => coordinator.buildProductionAccountBackup()).toThrow(/Facility A.*predictor “Missing”.*update the analysis/);
    const group = coordinator.buildActiveAccountBackup().facilityAnalysisItems[0].groups[0];

    expect(group.predictorVariables.map(variable => variable.id)).toEqual(['predictor-a']);
    expect(group.isGeneratedModel).toBe(false);
    expect(group.selectedModelId).toBeUndefined();
    expect(group.models).toBeUndefined();
    expect(group.regressionModelNotes).toContain('Recovered as a user-defined model');
  });
});

function createSnapshot(): AccountWorkspaceSnapshot {
  return {
    savedVisualizations: [],
    account: {
      guid: 'account-a',
      name: 'Account A',
      dataBackupFilePath: '/tmp/account-a.json',
      dataBackupId: 'machine-local',
      lastBackup: new Date('2026-08-01T12:00:00.000Z'),
      statusWarningDismissals: [{
        findingId: 'meter.currency.stale:meter:meter-a',
        evidenceSignature: 'signature-a',
        discardedAt: '2026-09-18T12:00:00.000Z'
      }]
    },
    facilities: [
      { guid: 'facility-a', accountId: 'account-a', name: 'Facility A' },
      { guid: 'facility-b', accountId: 'account-a', name: 'Facility B' }
    ],
    meters: [
      {
        guid: 'meter-a', accountId: 'account-a', facilityId: 'facility-a', meterNumber: 'A', name: 'A',
        displayEnergyUnit: 'GJ', displayEnergyIsSource: true
      },
      { guid: 'meter-b', accountId: 'account-a', facilityId: 'facility-b', meterNumber: 'B', name: 'B' }
    ],
    meterData: [
      { guid: 'meter-data-a', accountId: 'account-a', facilityId: 'facility-a', meterId: 'meter-a', meterNumber: 'A', totalEnergyUse: 1, year: 2026, month: 1, day: 1 },
      { guid: 'meter-data-b', accountId: 'account-a', facilityId: 'facility-b', meterId: 'meter-b', meterNumber: 'B', totalEnergyUse: 2, year: 2026, month: 1, day: 1 }
    ],
    meterGroups: [
      { guid: 'group-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Group A', groupType: 'Energy', combinedMonthlyData: [1] },
      { guid: 'group-b', accountId: 'account-a', facilityId: 'facility-b', name: 'Group B', groupType: 'Energy', combinedMonthlyData: [2] }
    ],
    predictors: [
      { guid: 'predictor-a', accountId: 'account-a', facilityId: 'facility-a', name: 'Predictor A' },
      { guid: 'predictor-b', accountId: 'account-a', facilityId: 'facility-b', name: 'Predictor B' }
    ],
    predictorData: [
      { guid: 'predictor-data-a', accountId: 'account-a', facilityId: 'facility-a', predictorId: 'predictor-a', amount: 1, year: 2026, month: 1 },
      { guid: 'predictor-data-b', accountId: 'account-a', facilityId: 'facility-b', predictorId: 'predictor-b', amount: 2, year: 2026, month: 1 }
    ],
    facilityAnalyses: [
      { guid: 'analysis-a', accountId: 'account-a', facilityId: 'facility-a', baselineYear: 2026, groups: [{ idbGroupId: 'group-a', predictorVariables: [], models: [] }] }
    ],
    accountAnalyses: [],
    accountReports: [],
    facilityReports: [
      { guid: 'facility-report-a', accountId: 'account-a', facilityId: 'facility-a' },
      { guid: 'facility-report-b', accountId: 'account-a', facilityId: 'facility-b' }
    ],
    customEmissions: [],
    customFuels: [],
    customGWPs: [],
    energyUseGroups: [
      { guid: 'energy-group-a', accountId: 'account-a', facilityId: 'facility-a' },
      { guid: 'energy-group-b', accountId: 'account-a', facilityId: 'facility-b' }
    ],
    energyUseEquipment: [
      { guid: 'equipment-a', accountId: 'account-a', facilityId: 'facility-a', energyUseGroupId: 'energy-group-a', utilityMeterGroupIds: ['group-a'] },
      { guid: 'equipment-b', accountId: 'account-a', facilityId: 'facility-b', energyUseGroupId: 'energy-group-b', utilityMeterGroupIds: ['group-b'] }
    ]
  } as unknown as AccountWorkspaceSnapshot;
}
