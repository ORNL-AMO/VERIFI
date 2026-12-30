import { JsonBackupSerializer } from './backup-serializer.service';
import { BackupFile } from '@data/models/backup-file';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { BackupPreparationService } from './backup-preparation.service';
import { getNewIdbAccount } from '@data/models/idbModels/account';
import { getNewIdbFacility } from '@data/models/idbModels/facility';

describe('JsonBackupSerializer', () => {
  it('round-trips a facility area and its display unit in company and facility backups', () => {
    const account = getNewIdbAccount();
    const facility = { ...getNewIdbFacility(account), size: 1080.4321, floorAreaUnit: 'm2' as const };
    const preparation = new BackupPreparationService();
    const serializer = new JsonBackupSerializer();
    const backup = { ...createBackup(), account, facilities: [facility] };
    const prepared = preparation.prepare(JSON.parse(serializer.serialize(backup)));
    expect(prepared.facilities[0]).toMatchObject({ size: 1080.4321, floorAreaUnit: 'm2' });

    const extracted = preparation.extractFacility(prepared, facility.guid);
    const restored = preparation.prepare(JSON.parse(serializer.serialize(extracted)));
    expect(restored.facility).toMatchObject({ size: 1080.4321, floorAreaUnit: 'm2' });
  });

  it.each([false, true])('preserves Performance graph preferences through JSON preparation (explicit: %s)', explicit => {
    const snapshot = analysisReportFixture(), backup = { ...createBackup(), account: snapshot.account,
      facilities: [...snapshot.facilities], accountReports: [...snapshot.accountReports],
      accountAnalysisItems: [...snapshot.accountAnalyses], facilityAnalysisItems: snapshot.facilityAnalyses.map(analysis => ({ ...analysis, groups: [] })) };
    const setup = backup.accountReports[0].performanceReportSetup;
    for (const key of ['includeFacilityHeatmap', 'includeFacilityFocusedTrend', 'includeGroupBreakdown', 'includeGroupRankedChart'] as const) delete setup[key];
    if (explicit) Object.assign(setup, { includeFacilityHeatmap: false, includeFacilityFocusedTrend: true,
      includeGroupBreakdown: false, includeGroupRankedChart: true,
      includeFacilityActualTable: false, includeFacilityAdjustedTable: true, includeFacilitySavingsHeatmap: false, includeFacilityContributionHeatmap: true,
      includeUtilityActualTable: true, includeUtilityAdjustedTable: false, includeUtilitySavingsTable: true, includeUtilityContributionTable: false,
      includeGroupActualTable: false, includeGroupAdjustedTable: true, includeGroupSavingsTable: false, includeGroupContributionTable: true });
    const before = structuredClone(setup);
    const prepared = new BackupPreparationService().prepare(JSON.parse(new JsonBackupSerializer().serialize(backup)));
    expect(prepared.accountReports[0].performanceReportSetup).toEqual(before);
    expect(setup).toEqual(before);
  });
  it('uses the legacy backup field names when serializing', () => {
    const serializer = new JsonBackupSerializer();
    const backup = createBackup();

    const json = serializer.serialize(backup);
    const parsed = JSON.parse(json);

    expect(parsed.predictorData).toEqual([]);
    expect(parsed.predictorDataV2).toEqual([]);
    expect(parsed.backupFileType).toBe('Account');
  });

  it('builds deterministic file names from the backup scope and timestamp', () => {
    const serializer = new JsonBackupSerializer();
    const backup = createBackup();

    expect(serializer.getFileName(backup)).toBe('Account_A_Backup_2026-8-7.json');
    expect(serializer.getFileName(backup, 'zip')).toBe('Account_A_Backup_2026-8-7.zip');
  });
});

function createBackup(): BackupFile {
  return {
    dataVersion: 2,
    account: { guid: 'account-a', name: 'Account A' } as any,
    facilities: [],
    facility: undefined,
    meters: [],
    meterData: [],
    groups: [],
    accountReports: [],
    accountAnalysisItems: [],
    facilityAnalysisItems: [],
    predictorData: [],
    predictorDataV2: [],
    predictors: [],
    customEmissionsItems: [],
    customFuels: [],
    customGWPs: [],
    origin: 'VERIFI',
    backupFileType: 'Account',
    timeStamp: new Date('2026-08-07T12:00:00.000Z'),
    dataBackupId: 'backup-a',
    facilityReports: [],
    facilityEnergyUseGroups: [],
    facilityEnergyUseEquipment: []
  };
}
