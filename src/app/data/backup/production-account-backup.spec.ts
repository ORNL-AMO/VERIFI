import { BackupFile } from '@data/models/backup-file';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbAccountReport } from '@data/models/idbModels/accountReport';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { prepareProductionAccountBackup, ProductionBackupError } from './production-account-backup';

describe('production account backup', () => {
  it('writes the version 1 shape and preserves reading values, dates and identifier text', () => {
    const source = accountBackup();
    const original = structuredClone(source);
    const { backup } = prepareProductionAccountBackup(source);
    const json = JSON.parse(JSON.stringify(backup));

    expect(json).toMatchObject({
      dataVersion: 1, origin: 'VERIFI', backupFileType: 'Account',
      meters: [{ accountNumber: '00123', startingUnit: 'kWh' }],
      meterData: [{ meterId: 'meter-a', totalEnergyUse: 75.25, year: 2025, month: 2, day: 18 }],
      predictorDataV2: [{ predictorId: 'predictor-a', amount: 25.5, year: 2025, month: 2 }],
      facilityEnergyUseEquipment: [{ utilityMeterGroupIds: [] }]
    });
    expect(json).not.toHaveProperty('homeDashboards');
    expect(json).not.toHaveProperty('homeOwners');
    expect(json).not.toHaveProperty('savedVisualizations');
    expect(json.account).not.toHaveProperty('portfolioFacilityOrder');
    expect(json.meters[0]).not.toHaveProperty('displayEnergyUnit');
    expect(json.predictorDataV2[0]).not.toHaveProperty('weatherSourceEvidence');
    expect(source).toEqual(original);
  });

  it.each([
    ['predictor reading', (source: BackupFile) => { source.predictorDataV2[0].predictorId = 'missing'; }],
    ['meter reading', (source: BackupFile) => { source.meterData[0].meterId = 'missing'; }],
    ['equipment record', (source: BackupFile) => { source.facilityEnergyUseEquipment[0].energyUseGroupId = 'missing'; }]
  ] as const)('blocks an export with an unresolved %s and identifies the affected facility', (record, breakLink) => {
    const source = accountBackup();
    breakLink(source);
    expect(() => prepareProductionAccountBackup(source)).toThrow(ProductionBackupError);
    expect(() => prepareProductionAccountBackup(source)).toThrow(new RegExp(`${record}.*Facility A.*correct that link`));
  });

  it('blocks ambiguous identifiers and links to a different facility', () => {
    const source = accountBackup();
    source.predictors.push({ ...source.predictors[0] });
    expect(() => prepareProductionAccountBackup(source)).toThrow('duplicate identifier');
    source.predictors.pop();
    source.meterData[0].facilityId = 'facility-b';
    expect(() => prepareProductionAccountBackup(source)).toThrow('Facility B');
  });

  it('blocks a reading whose numeric value would become null in JSON', () => {
    const source = accountBackup();
    source.predictorDataV2[0].amount = NaN;
    expect(() => prepareProductionAccountBackup(source)).toThrow(/predictor reading.*Facility A.*numeric value \(amount\)/);
  });

  it('prepares repairable reports, omits unsafe setups, and preserves unaffected reports', () => {
    const source = accountBackup();
    const modeling = getNewIdbAccountReport(source.account, source.facilities, source.groups);
    modeling.reportType = 'analysis';
    modeling.name = 'Modeling';
    modeling.analysisReportSetup.analysisItemId = 'analysis-a';
    const overview = getNewIdbAccountReport(source.account, source.facilities, source.groups);
    overview.reportType = 'dataOverview';
    overview.name = 'Custom overview';
    overview.dataOverviewReportSetup.includeAllMeterData = false;
    const quality = getNewIdbFacilityReport('facility-a', source.account.guid, 'dataQuality', []);
    quality.name = 'Quality';
    quality.dataQualityReportSettings.selectedMeterIds = ['meter-a'];
    const factors = getNewIdbFacilityReport('facility-a', source.account.guid, 'emissionFactors', []);
    source.accountReports = [modeling, overview];
    source.facilityReports = [quality, factors];
    source.savedVisualizations = [{} as BackupFile['savedVisualizations'][number]];

    const { backup, warnings } = prepareProductionAccountBackup(source);

    expect(warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('Saved visualizations'),
      expect.stringMatching(/Modeling.*selected again/),
      expect.stringMatching(/Custom overview.*omitted/),
      expect.stringMatching(/Quality.*Facility A.*selected again/)
    ]));
    expect(backup.accountReports.map(report => report.guid)).toEqual([modeling.guid]);
    expect(backup.accountReports[0].analysisReportSetup.analysisItemId).toBeUndefined();
    expect(backup.facilityReports[0].dataQualityReportSettings).toMatchObject({
      missingSelection: true, selectedMeterIds: undefined, includeMeterStatisticsTable: true
    });
    expect(backup.facilityReports[1]).toEqual(factors);
    expect(modeling.analysisReportSetup.analysisItemId).toBe('analysis-a');
    expect(quality.dataQualityReportSettings.selectedMeterIds).toEqual(['meter-a']);
  });
});

function accountBackup(): BackupFile {
  const account = { ...getNewIdbAccount(), guid: 'account-a', portfolioFacilityOrder: ['facility-a'] };
  const owner = { accountId: account.guid, facilityId: 'facility-a' };
  return {
    account, dataVersion: 2, origin: 'VERIFI', backupFileType: 'Account',
    timeStamp: new Date('2026-12-08T12:00:00Z'), dataBackupId: 'example-backup', facility: undefined,
    facilities: [{ guid: 'facility-a', accountId: account.guid, name: 'Facility A' },
      { guid: 'facility-b', accountId: account.guid, name: 'Facility B' }],
    meters: [{ ...owner, guid: 'meter-a', name: 'Electricity', groupId: 'group-a',
      accountNumber: '00123', startingUnit: 'kWh', displayEnergyUnit: 'GJ' }],
    meterData: [{ ...owner, guid: 'meter-reading', meterId: 'meter-a',
      totalEnergyUse: 75.25, year: 2025, month: 2, day: 18 }],
    groups: [{ ...owner, guid: 'group-a', name: 'Group A' }],
    predictors: [{ ...owner, guid: 'predictor-a', name: 'Production' }],
    predictorData: [],
    predictorDataV2: [{ ...owner, guid: 'predictor-reading', predictorId: 'predictor-a',
      amount: 25.5, year: 2025, month: 2, weatherSourceEvidence: { longestGapMinutes: 60, missingSource: false } }],
    accountAnalysisItems: [], facilityAnalysisItems: [], accountReports: [], facilityReports: [],
    customEmissionsItems: [], customFuels: [], customGWPs: [],
    facilityEnergyUseGroups: [{ ...owner, guid: 'equipment-group', name: 'Equipment Group' }],
    facilityEnergyUseEquipment: [{ ...owner, guid: 'equipment-a', name: 'Compressor', energyUseGroupId: 'equipment-group' }],
    homeDashboards: [], homeOwners: [], savedVisualizations: []
  } as unknown as BackupFile;
}
