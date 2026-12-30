import { BackupFile } from '@data/models/backup-file';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbAccountReport } from '@data/models/idbModels/accountReport';
import { getNewAccountCustomFuel } from '@data/models/idbModels/customFuel';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { prepareProductionAccountBackup, ProductionBackupError } from './production-account-backup';

describe('production account backup', () => {
  it('writes the version 1 shape and preserves reading values, dates and identifier text', () => {
    const source = accountBackup();
    Object.assign(source.facilities[0], { size: 1080.4321, floorAreaUnit: 'm2' });
    const original = structuredClone(source);
    const { backup, warnings } = prepareProductionAccountBackup(source);
    const json = JSON.parse(JSON.stringify(backup));

    expect(json).toMatchObject({
      dataVersion: 1, origin: 'VERIFI', backupFileType: 'Account',
      meters: [{ accountNumber: '00123', startingUnit: 'kWh' }],
      meterData: [{ meterId: 'meter-a', totalEnergyUse: 75.25, year: 2025, month: 2, day: 18,
        charges: [{ chargeGuid: 'charge-a', chargeAmount: 20, chargeUsage: 3 }] }],
      predictorDataV2: [{ predictorId: 'predictor-a', amount: 25.5, year: 2025, month: 2 }],
      facilityEnergyUseEquipment: [{ utilityMeterGroupIds: [] }]
    });
    expect(json).not.toHaveProperty('homeDashboards');
    expect(json).not.toHaveProperty('homeOwners');
    expect(json).not.toHaveProperty('savedVisualizations');
    expect(json.account).not.toHaveProperty('portfolioFacilityOrder');
    expect(json.facilities[0].size).toBe(1080.4321);
    expect(json.facilities[0]).not.toHaveProperty('floorAreaUnit');
    expect(json.meters[0]).not.toHaveProperty('displayEnergyUnit');
    expect(json.predictorDataV2[0]).not.toHaveProperty('weatherSourceEvidence');
    expect(warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('portfolio ordering'),
      expect.stringContaining('weather-gap evidence'),
      expect.stringContaining('Custom meter display units')
    ]));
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

  it.each(['chargeAmount', 'chargeUsage'] as const)('blocks a bill if a nested %s would become null in JSON', field => {
    const source = accountBackup();
    source.meterData[0].charges = [{ chargeGuid: 'charge-a', chargeAmount: 0, chargeUsage: 0, [field]: Infinity }];
    expect(() => prepareProductionAccountBackup(source)).toThrow(new RegExp(`meter reading.*bill charge 1.*Facility A.*${field}`));
  });

  it.each([0, 2])('blocks a bill charge with %s definitions on its meter', definitionCount => {
    const source = accountBackup();
    const [charge] = source.meters[0].charges;
    source.meters[0].charges = Array.from({ length: definitionCount }, () => ({ ...charge }));
    expect(() => prepareProductionAccountBackup(source)).toThrow(/meter reading.*bill charge 1.*Electricity.*Facility A.*one matching meter charge/);
  });

  it('preserves independently stored custom fuel rows copied by selective restore', () => {
    const source = accountBackup();
    const fuel = getNewAccountCustomFuel(source.account);
    source.customFuels = [{ ...fuel, id: 1 }, { ...fuel, id: 2 }];
    expect(prepareProductionAccountBackup(source).backup.customFuels).toEqual(source.customFuels);
    source.customFuels[1].accountId = 'another-account';
    expect(() => prepareProductionAccountBackup(source)).toThrow('belongs to a different account');
  });

  it('keeps same-name facilities and directs users to whole-account restore', () => {
    const source = accountBackup();
    source.facilities[1].name = source.facilities[0].name;
    const { backup, warnings } = prepareProductionAccountBackup(source);
    expect(backup.facilities).toEqual(source.facilities);
    expect(warnings).toContainEqual(expect.stringMatching(/same name.*Restore the entire account/));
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
    quality.dataQualityReportSettings.selectedMode = 'manual';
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
      missingSelection: true, selectedMode: 'manual', selectedMeterIds: [], selectedPredictorIds: [],
      includeMeterStatisticsTable: true
    });
    expect(backup.facilityReports[1]).toEqual(factors);
    expect(modeling.analysisReportSetup.analysisItemId).toBe('analysis-a');
    expect(quality.dataQualityReportSettings.selectedMeterIds).toEqual(['meter-a']);
  });

  it('warns when an all-data Overview or a Facility Analysis has v1-only report choices', () => {
    const source = accountBackup();
    const accountOverview = getNewIdbAccountReport(source.account, source.facilities, source.groups);
    accountOverview.reportType = 'dataOverview';
    accountOverview.name = 'Portfolio overview';
    const facilityOverview = getNewIdbFacilityReport('facility-a', source.account.guid, 'overview', source.groups);
    facilityOverview.name = 'Site overview';
    const analysis = getNewIdbFacilityReport('facility-a', source.account.guid, 'analysis', []);
    analysis.name = 'Site analysis';
    analysis.analysisReportSettings.facilityGroupContributions = true;
    source.accountReports = [accountOverview];
    source.facilityReports = [facilityOverview, analysis];

    const { backup, warnings } = prepareProductionAccountBackup(source);

    expect(warnings).toEqual(expect.arrayContaining([
      expect.stringMatching(/Portfolio overview.*Recreate it in production/),
      expect.stringMatching(/Site overview.*Recreate it in production/),
      expect.stringMatching(/Site analysis.*omits its v1 group contribution section/)
    ]));
    expect(backup.accountReports[0].dataOverviewReportSetup.includeAllMeterData).toBe(true);
    expect(backup.facilityReports[0].dataOverviewReportSettings.includeAllMeterData).toBe(true);
    expect(backup.facilityReports[1].analysisReportSettings).not.toHaveProperty('facilityGroupContributions');
    expect(analysis.analysisReportSettings.facilityGroupContributions).toBe(true);
  });

  it('initializes legacy Emissions report defaults and preserves saved choices', () => {
    const source = accountBackup();
    const absent = getNewIdbAccountReport(source.account, source.facilities, source.groups);
    absent.reportType = 'betterClimate';
    absent.betterClimateReportSetup = undefined;
    const partial = {
      ...absent, guid: 'partial-emissions',
      betterClimateReportSetup: { emissionsDisplay: 'market', includeFacilitySummaries: false }
    } as BackupFile['accountReports'][number];
    source.accountReports = [absent, partial];

    const { backup } = prepareProductionAccountBackup(source);

    expect(backup.accountReports[0].betterClimateReportSetup).toMatchObject({
      emissionsDisplay: 'location', initiativeNotes: [], includedFacilityGroups: []
    });
    expect(backup.accountReports[1].betterClimateReportSetup).toMatchObject({
      emissionsDisplay: 'market', includeFacilitySummaries: false, initiativeNotes: []
    });
    expect(absent.betterClimateReportSetup).toBeUndefined();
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
      accountNumber: '00123', startingUnit: 'kWh', displayEnergyUnit: 'GJ',
      charges: [{ guid: 'charge-a', name: 'Energy charge', chargeType: 'consumption' }] }],
    meterData: [{ ...owner, guid: 'meter-reading', meterId: 'meter-a',
      totalEnergyUse: 75.25, year: 2025, month: 2, day: 18,
      charges: [{ chargeGuid: 'charge-a', chargeAmount: 20, chargeUsage: 3 }] }],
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
