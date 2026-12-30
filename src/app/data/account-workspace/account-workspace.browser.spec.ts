import { HomeDashboardsDbService } from '@data/indexedDB/home-dashboards-db.service';
import { HomeOwnersDbService } from '@data/indexedDB/home-owners-db.service';
import { firstValueFrom } from 'rxjs';
import { accountAFixture, accountBFixture, twoAccountPersistenceSeed } from '@data/indexedDB/testing/indexed-db-test-fixtures';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { FacilitydbService } from '@data/indexedDB/facility-db.service';
import { IndexedDbAccessService } from '@data/indexedDB/indexed-db-access.service';
import { SavedVisualizationsDbService } from '@data/indexedDB/saved-visualizations-db.service';
import { AccountWorkspaceLoaderService } from './account-workspace-loader.service';

describe('Account workspace loading in Chromium', () => {
  let harness: IndexedDbTestHarness;

  beforeEach(async () => {
    harness = await IndexedDbTestHarness.create('account-workspace');
    await harness.seed(twoAccountPersistenceSeed);
  });

  afterEach(async () => {
    await harness.destroy();
  });

  it('reads and writes legacy numeric facility area as square feet while preserving unreadable text', async () => {
    const database = harness.dbService;
    const repository = new FacilitydbService(database, new IndexedDbAccessService(database));
    const fixture = accountAFixture.facility;
    await firstValueFrom(database.update('facilities', { ...fixture, size: ' 1200.25 ' }));
    const [facility] = await repository.getAllAccountFacilities(accountAFixture.account.guid as string);
    expect(facility).toMatchObject({ id: fixture.id, guid: fixture.guid, size: 1200.25 });
    expect((await harness.getAll('facilities')).find(record => record.guid === fixture.guid)?.size).toBe(' 1200.25 ');

    await firstValueFrom(repository.updateWithObservable({ ...facility, size: '1250.5' as unknown as number }));
    await harness.reopen();
    expect((await harness.getAll('facilities')).find(record => record.guid === fixture.guid)?.size).toBe(1250.5);

    const reopened = harness.dbService;
    await firstValueFrom(reopened.update('facilities', { ...facility, size: 'not recorded' }));
    const reopenedRepository = new FacilitydbService(reopened, new IndexedDbAccessService(reopened));
    expect((await reopenedRepository.getAllAccountFacilities(facility.accountId))[0].size).toBe('not recorded');
  });

  it('loads a complete account snapshot without cross-account records', async () => {
    const access = new IndexedDbAccessService(harness.dbService);
    const byAccount = (store: any) => ({
      load: (accountGuid: string) => access.getAllByIndex(store, 'accountId', accountGuid)
    });
    const loader = new AccountWorkspaceLoaderService(
      { getStoredByGuid: (guid: string) => access.getByGuid('accounts', guid) } as any,
      new FacilitydbService(harness.dbService, access),
      { getAllAccountMeters: byAccount('utilityMeter').load } as any,
      { getAllAccountMeterData: byAccount('utilityMeterData').load } as any,
      { getAllAccountMeterGroups: byAccount('utilityMeterGroups').load } as any,
      { getAllAccountPredictors: byAccount('predictor').load } as any,
      { getAllAccountPredictorData: byAccount('predictorData').load } as any,
      { getAllAccountAnalysisItems: byAccount('analysisItems').load } as any,
      { getAllAccountAnalysisItems: byAccount('accountAnalysisItems').load } as any,
      { getAllAccountReports: byAccount('accountReports').load } as any,
      { getAllFacilityReportsByAccountId: byAccount('facilityReports').load } as any,
      { getAllAccountCustomEmissions: byAccount('customEmissionsItems').load } as any,
      { getAllAccountCustomFuels: byAccount('customFuels').load } as any,
      { getAllAccountCustomGWP: byAccount('customGWP').load } as any,
      { getAllAccountEnergyUseGroups: byAccount('facilityEnergyUseGroups').load } as any,
      { getAllAccountEnergyUseEquipment: byAccount('facilityEnergyUseEquipment').load } as any,
      new SavedVisualizationsDbService(harness.dbService, access), new HomeDashboardsDbService(harness.dbService, access), new HomeOwnersDbService(harness.dbService, access)
    );

    const snapshot = await loader.load(accountAFixture.account.guid as string);

    expect(snapshot.account.guid).toBe(accountAFixture.account.guid);
    expect(snapshot.facilities).toEqual([accountAFixture.facility]);
    expect(snapshot.meters).toEqual([accountAFixture.meter]);
    expect(snapshot.meterData).toEqual([accountAFixture.meterData]);
    expect(snapshot.predictors).toEqual([accountAFixture.predictor]);
    expect(snapshot.predictorData).toEqual([accountAFixture.predictorData]);
    expect(Object.values(snapshot).flat().some((record: any) => record?.accountId === accountBFixture.account.guid)).toBe(false);

    await harness.reopen();
    expect(await firstValueFrom(harness.dbService.count('accounts'))).toBe(2);
  });
});
