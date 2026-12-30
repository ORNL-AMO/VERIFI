import { BackupFile } from '@data/models/backup-file';
import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { CURRENT_DATA_VERSION } from '@data/indexedDB/data-migrations/data-migration.models';
import { effectiveExpectedRangeSettings } from '@shared/settings-forms/data-validation-settings';
import { BackupPreparationService, BackupRelationshipError, FutureBackupVersionError, InvalidBackupError, skippedPredictorReadingsNotice } from './backup-preparation.service';

describe('BackupPreparationService', () => {
  const service = new BackupPreparationService();

  function accountBackup(): BackupFile {
    return {
      account: { guid: 'account', name: 'Legacy' } as any,
      facilities: [{ guid: 'facility', accountId: 'account', name: 'Plant' } as any],
      facility: undefined,
      meters: [{ guid: 'meter', accountId: 'account', facilityId: 'facility', source: 'Water' } as any],
      meterData: [{ guid: 'reading', accountId: 'account', facilityId: 'facility', meterId: 'meter', readDate: '2024-01-31' } as any],
      groups: [], accountReports: [], accountAnalysisItems: [], facilityAnalysisItems: [],
      predictorData: [], predictorDataV2: [], predictors: [], customEmissionsItems: [],
      customFuels: [], customGWPs: [], facilityReports: [], facilityEnergyUseGroups: [],
      facilityEnergyUseEquipment: [], origin: 'VERIFI', backupFileType: 'Account',
      timeStamp: new Date(), dataBackupId: 'backup'
    };
  }

  it('clones and migrates an unversioned account backup', () => {
    const input = accountBackup();
    const prepared = service.prepare(input);
    expect(prepared.dataVersion).toBe(2);
    expect(prepared.account.electricityUnit).toBe('kWh');
    expect(prepared.account.isSingleFacilityCompany).toBe(false);
    expect(prepared.meters[0].source).toBe('Water Intake');
    expect(prepared.meterData[0]).toMatchObject({ year: 2024, month: 1, day: 31 });
    expect(input.dataVersion).toBeUndefined();
    expect(input.account.electricityUnit).toBeUndefined();
    expect(effectiveExpectedRangeSettings(prepared.account, prepared.facilities[0]).enabled).toBe(true);
    expect(prepared.account.expectedRangeSettings).toBeUndefined();
  });

  it.each([undefined, CURRENT_DATA_VERSION])('normalizes facility area in backups at version %s', dataVersion => {
    const input = accountBackup();
    input.dataVersion = dataVersion;
    Object.assign(input.facilities[0], { size: ' 1200.25 ' });
    input.facilities.push({ ...input.facilities[0], guid: 'unknown-area' });
    Object.assign(input.facilities[1], { size: 'not recorded' });

    const prepared = service.prepare(input);
    expect(prepared.facilities.map(facility => facility.size)).toEqual([1200.25, 'not recorded']);
    expect(input.facilities[0].size).toBe(' 1200.25 ');

    const facilityBackup = service.extractFacility(prepared, 'facility');
    const olderFacilityBackup = { ...facilityBackup, dataVersion, facility: { ...facilityBackup.facility, size: '0' } };
    expect(service.prepare(olderFacilityBackup).facility.size).toBe(0);
    expect(olderFacilityBackup.facility.size).toBe('0');
  });

  it('defaults missing legacy collections and preserves optional dangling references', () => {
    const input = accountBackup() as any;
    delete input.facilityReports;
    delete input.facilityEnergyUseEquipment;
    input.account.selectedEnergyAnalysisId = 'missing-optional-analysis';
    const prepared = service.prepare(input);
    expect(prepared.facilityReports).toEqual([]);
    expect(prepared.facilityEnergyUseEquipment).toEqual([]);
    expect(prepared.account.statusWarningDismissals).toEqual([]);
    expect(prepared.account.selectedEnergyAnalysisId).toBe('missing-optional-analysis');
  });

  it('normalizes malformed warning dismissals without mutating the source backup', () => {
    const input = accountBackup() as any;
    const valid = {
      findingId: 'meter.currency.stale:meter:meter',
      evidenceSignature: 'signature',
      discardedAt: '2026-09-18T12:00:00.000Z',
      ignored: 'not part of the persisted contract'
    };
    input.account.statusWarningDismissals = [
      null,
      'warning',
      {},
      { ...valid, findingId: 4 },
      { ...valid, evidenceSignature: null },
      { ...valid, discardedAt: false },
      valid
    ];

    const prepared = service.prepare(input);

    expect(prepared.account.statusWarningDismissals).toEqual([{
      findingId: valid.findingId,
      evidenceSignature: valid.evidenceSignature,
      discardedAt: valid.discardedAt
    }]);
    expect(input.account.statusWarningDismissals).toHaveLength(7);
    expect(input.account.statusWarningDismissals[6]).toHaveProperty('ignored');
  });

  it.each([null, true, 'warnings', { findingId: 'meter.currency.stale:meter:meter' }])(
    'normalizes a non-array warning dismissal collection to empty: %j',
    value => {
      const input = accountBackup() as any;
      input.account.statusWarningDismissals = value;

      expect(service.prepare(input).account.statusWarningDismissals).toEqual([]);
    }
  );

  it('sanitizes machine-local account backup fields but preserves top-level backup metadata', () => {
    const input = accountBackup();
    input.account.dataBackupFilePath = '/tmp/legacy-machine-path.json';
    input.account.dataBackupId = 'legacy-machine-backup-id';
    input.account.lastBackup = new Date('2026-08-01T00:00:00.000Z');

    const prepared = service.prepare(input);

    expect(prepared.account.dataBackupFilePath).toBeUndefined();
    expect(prepared.account.dataBackupId).toBeUndefined();
    expect(prepared.account.lastBackup).toBeUndefined();
    expect(prepared.dataBackupId).toBe('backup');
    expect(input.account.dataBackupFilePath).toBe('/tmp/legacy-machine-path.json');
    expect(input.account.dataBackupId).toBe('legacy-machine-backup-id');
    expect(input.account.lastBackup).toEqual(new Date('2026-08-01T00:00:00.000Z'));
  });

  it('rejects future, invalid, and broken core relationships', () => {
    expect(() => service.prepare({ ...accountBackup(), dataVersion: 3 })).toThrow(FutureBackupVersionError);
    expect(() => service.prepare({ ...accountBackup(), dataVersion: -1 })).toThrow(InvalidBackupError);
    const broken = accountBackup();
    broken.meterData[0].meterId = 'missing';
    expect(() => service.prepare(broken)).toThrow(BackupRelationshipError);
    const wrongAccount = service.extractFacility(service.prepare(accountBackup()), 'facility');
    wrongAccount.meters[0].accountId = 'other-account';
    expect(() => service.prepare(wrongAccount)).toThrow(BackupRelationshipError);
  });

  it.each([undefined, 1, CURRENT_DATA_VERSION])('omits orphan readings from a version %s backup and scopes the notice to the extracted facility', dataVersion => {
    const input = accountBackup();
    input.dataVersion = dataVersion;
    input.facilities.push({ ...input.facilities[0], guid: 'other-facility' });
    const predictor = { ...getNewIdbPredictor('account', 'facility'), guid: 'live-predictor' };
    const valid = { ...getNewIdbPredictorData(predictor), amount: 25, year: 2024, month: 8 };
    const orphan = { ...valid, guid: 'orphan', predictorId: 'missing-predictor' };
    const noPredictorId = { ...valid, guid: 'no-predictor-id' };
    Reflect.deleteProperty(noPredictorId, 'predictorId');
    input.predictors = [predictor];
    input.predictorDataV2 = [orphan, valid, noPredictorId, { ...orphan, guid: 'other-orphan', facilityId: 'other-facility' }];
    const original = structuredClone(input);

    const prepared = service.prepare(input);
    expect(prepared.predictorDataV2).toEqual([valid]);
    expect(skippedPredictorReadingsNotice(prepared)).toContain('3 predictor readings cannot be restored because they do not identify a predictor in the backup.');
    const extracted = service.extractFacility(prepared, 'facility');
    expect(extracted.predictorDataV2).toEqual([valid]);
    expect(skippedPredictorReadingsNotice(extracted)).toContain('2 predictor readings cannot be restored');
    expect(input).toEqual(original);
  });

  it.each([{ predictorId: ['old-predictor'] }, { predictorId: { toString: null } }])(
    'restores a legacy reading even when a newer reading has a malformed predictor ID: %j', malformed => {
      const input = accountBackup();
      input.predictorData.push({
        id: 1, guid: 'old-row', accountId: 'account', facilityId: 'facility',
        date: new Date(2024, 2, 1), predictors: [{ id: 'old-predictor', name: 'Production', amount: 10, predictorType: 'Standard' }]
      });
      const prepared = service.prepare({
        ...input,
        predictorDataV2: [{ guid: 'unlinked-row', accountId: 'account', facilityId: 'facility', year: 2024, month: 3, ...malformed }]
      });

      expect(prepared.predictorDataV2).toHaveLength(1);
      expect(prepared.predictorDataV2[0]).toMatchObject({ predictorId: 'old-predictor', year: 2024, month: 3, amount: 10 });
      expect(prepared.skippedPredictorReadingsByFacility).toEqual(new Map([['facility', 1]]));
    }
  );

  it('still rejects cross-facility predictor links and orphan readings with invalid ownership', () => {
    const input = accountBackup();
    input.dataVersion = CURRENT_DATA_VERSION;
    input.facilities.push({ ...input.facilities[0], guid: 'other-facility' });
    const predictor = { ...getNewIdbPredictor('account', 'facility'), guid: 'live-predictor' };
    input.predictors = [predictor];
    const reading = getNewIdbPredictorData(predictor);
    for (const [invalid, error] of [
      [{ facilityId: 'other-facility' }, 'predictor in another facility'],
      [{ predictorId: 'missing-predictor', facilityId: 'missing-facility' }, 'facility that is not in the backup'],
      [{ predictorId: 'missing-predictor', accountId: 'foreign-account' }, 'does not belong to the backup account']
    ] as const) {
      input.predictorDataV2 = [{ ...reading, ...invalid }];
      expect(() => service.prepare(input)).toThrow(error);
    }
  });

  it('rejects recovery snapshots as normal account backups', () => {
    expect(() => service.prepare({
      format: 'VERIFI IndexedDB Recovery',
      formatVersion: 1,
      snapshotId: 'recovery'
    })).toThrow(InvalidBackupError);
  });

  it('preserves unresolved energy-use group references in account and extracted facility backups', () => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId: 'missing-energy-group', utilityMeterGroupIds: ['missing-meter-group'] } as any];
    const before = structuredClone(input);

    const prepared = service.prepare(input);
    const extracted = service.extractFacility(prepared, 'facility');

    expect(prepared.facilityEnergyUseEquipment).toEqual(before.facilityEnergyUseEquipment);
    expect(extracted.facilityEnergyUseEquipment).toEqual(before.facilityEnergyUseEquipment);
    expect(prepared.facilityEnergyUseGroups).toEqual([]);
    expect(prepared.groups).toEqual([]);
    expect(input).toEqual(before);
  });

  it.each([null, undefined, '', '   ', 23])('rejects malformed required energy-use group identifiers: %j', energyUseGroupId => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId, utilityMeterGroupIds: [] }] as unknown as BackupFile['facilityEnergyUseEquipment'];

    expect(() => service.prepare(input)).toThrow(new BackupRelationshipError('Energy-use equipment needs a nonempty energy-use group identifier.'));
  });

  it.each([null, undefined])('defaults historically optional meter-group links to an array: %j', utilityMeterGroupIds => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId: 'missing-energy-group', utilityMeterGroupIds }] as unknown as BackupFile['facilityEnergyUseEquipment'];

    const before = structuredClone(input);
    const prepared = service.prepare(input);
    expect(prepared.facilityEnergyUseEquipment).toEqual(input.facilityEnergyUseEquipment.map(item => ({ ...item, utilityMeterGroupIds: [] })));
    expect(input).toEqual(before);
  });

  it.each([null, undefined, '', '   ', 23].map(value => ({ value })))('rejects malformed meter-group identifiers: $value', ({ value }) => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId: 'missing-energy-group', utilityMeterGroupIds: [value] }] as unknown as BackupFile['facilityEnergyUseEquipment'];

    expect(() => service.prepare(input)).toThrow(new BackupRelationshipError('Energy-use meter-group links must be an array of nonempty group identifiers.'));
  });

  it.each(['group-guid', 23, true, {}])('rejects malformed meter-group link collections: %j', utilityMeterGroupIds => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId: 'missing-energy-group', utilityMeterGroupIds }] as unknown as BackupFile['facilityEnergyUseEquipment'];

    expect(() => service.prepare(input)).toThrow(new BackupRelationshipError('Energy-use meter-group links must be an array of nonempty group identifiers.'));
  });

  it.each(['energy-use', 'meter'] as const)('rejects known cross-facility %s group references instead of treating them as missing', kind => {
    const input = accountBackup();
    input.facilities.push({ guid: 'other-facility', accountId: 'account' } as any);
    const groups = kind === 'energy-use' ? input.facilityEnergyUseGroups : input.groups;
    groups.push({ guid: 'linked-group', accountId: 'account', facilityId: 'other-facility' } as any);
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: 'account', facilityId: 'facility',
      energyUseGroupId: kind === 'energy-use' ? 'linked-group' : 'missing-energy-group',
      utilityMeterGroupIds: kind === 'meter' ? ['linked-group'] : [] } as any];

    expect(() => service.prepare(input)).toThrow('group owned by another account or facility');

    // A colliding owned GUID does not make a foreign reference unambiguous.
    groups.push({ guid: 'linked-group', accountId: 'account', facilityId: 'facility' } as any);
    expect(() => service.prepare(input)).toThrow(BackupRelationshipError);
  });

  it.each(['equipment', 'energy-use group', 'meter group'] as const)('rejects foreign account ownership for energy-use %s', kind => {
    const input = accountBackup();
    input.facilityEnergyUseEquipment = [{ guid: 'equipment', accountId: kind === 'equipment' ? 'foreign' : 'account',
      facilityId: 'facility', energyUseGroupId: 'energy-group', utilityMeterGroupIds: ['meter-group'] } as any];
    input.facilityEnergyUseGroups = [{ guid: 'energy-group', accountId: kind === 'energy-use group' ? 'foreign' : 'account', facilityId: 'facility' } as any];
    input.groups = [{ guid: 'meter-group', accountId: kind === 'meter group' ? 'foreign' : 'account', facilityId: 'facility' } as any];

    expect(() => service.prepare(input)).toThrow('does not belong to the backup account');
  });

  it('recovers a selected regression model that references a missing predictor', () => {
    const input = accountBackup() as any;
    input.predictors.push({ guid: 'pred-live', accountId: 'account', facilityId: 'facility' });
    input.facilityAnalysisItems.push({
      guid: 'analysis', accountId: 'account', facilityId: 'facility', baselineYear: 2024,
      groups: [
        {
          analysisType: 'regression',
          isGeneratedModel: true,
          selectedModelId: 'm1',
          regressionModelYear: 2024,
          regressionConstant: 10,
          predictorVariables: [
            { id: 'pred-live', name: 'Live', regressionCoefficient: 2 },
            { id: 'pred-deleted', name: 'Deleted', regressionCoefficient: 3 }
          ],
          models: [
            {
              modelId: 'm1',
              coef: [10, 2, 3],
              t: { p: [0.01, 0.02, 0.03] },
              predictorVariables: [
                { id: 'pred-live', name: 'Live' },
                { id: 'pred-deleted', name: 'Deleted' }
              ]
            }
          ]
        }
      ]
    });
    const prepared = service.prepare(input);
    const group = prepared.facilityAnalysisItems[0].groups[0];
    expect(group.predictorVariables.map((v: any) => v.id)).toEqual(['pred-live']);
    expect(group.isGeneratedModel).toBe(false);
    expect(group.selectedModelId).toBeUndefined();
    expect(group.models).toBeUndefined();
    expect(group.regressionModelNotes).toContain('Recovered as a user-defined model');
  });

  it('preserves a structurally consistent regression model', () => {
    const input = accountBackup() as any;
    input.predictors.push({ guid: 'pred-live', accountId: 'account', facilityId: 'facility' });
    input.facilityAnalysisItems.push({
      guid: 'analysis', accountId: 'account', facilityId: 'facility', baselineYear: 2024,
      groups: [{
        analysisType: 'regression', isGeneratedModel: true, selectedModelId: 'm1',
        predictorVariables: [{ id: 'pred-live', name: 'Live' }],
        models: [{
          modelId: 'm1', coef: [10, 2], t: { p: [0.01, 0.02] },
          predictorVariables: [{ id: 'pred-live', name: 'Live' }]
        }]
      }]
    });

    const group = service.prepare(input).facilityAnalysisItems[0].groups[0];

    expect(group.isGeneratedModel).toBe(true);
    expect(group.selectedModelId).toBe('m1');
    expect(group.models).toHaveLength(1);
    expect(group.models[0].predictorVariables[0].name).toBe('Live');
  });

  it('extracts every facility-scoped collection without cross-facility records', () => {
    const input = accountBackup();
    input.facilities.push({ guid: 'other-facility', accountId: 'account', name: 'Other' } as any);
    input.groups.push(
      { guid: 'group', accountId: 'account', facilityId: 'facility' } as any,
      { guid: 'other-group', accountId: 'account', facilityId: 'other-facility' } as any
    );
    input.facilityReports.push(
      { guid: 'report', accountId: 'account', facilityId: 'facility' } as any,
      { guid: 'other-report', accountId: 'account', facilityId: 'other-facility' } as any
    );
    input.facilityEnergyUseGroups.push(
      { guid: 'energy-group', accountId: 'account', facilityId: 'facility' } as any,
      { guid: 'other-energy-group', accountId: 'account', facilityId: 'other-facility' } as any
    );
    input.facilityEnergyUseEquipment.push(
      { guid: 'equipment', accountId: 'account', facilityId: 'facility', energyUseGroupId: 'energy-group', utilityMeterGroupIds: ['group'] } as any,
      { guid: 'other-equipment', accountId: 'account', facilityId: 'other-facility', energyUseGroupId: 'other-energy-group', utilityMeterGroupIds: ['other-group'] } as any
    );
    input.meters[0].groupId = 'group';

    const prepared = service.prepare(input);
    const facility = service.extractFacility(prepared, 'facility');

    expect(facility.backupFileType).toBe('Facility');
    expect(facility.facility.guid).toBe('facility');
    expect(facility.groups.map(item => item.guid)).toEqual(['group']);
    expect(facility.facilityReports.map(item => item.guid)).toEqual(['report']);
    expect(facility.facilityEnergyUseGroups.map(item => item.guid)).toEqual(['energy-group']);
    expect(facility.facilityEnergyUseEquipment.map(item => item.guid)).toEqual(['equipment']);
  });
});
