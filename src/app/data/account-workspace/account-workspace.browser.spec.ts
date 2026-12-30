import { HomeDashboardsDbService } from '@data/indexedDB/home-dashboards-db.service';
import { HomeOwnersDbService } from '@data/indexedDB/home-owners-db.service';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { accountAFixture, accountBFixture, twoAccountPersistenceSeed } from '@data/indexedDB/testing/indexed-db-test-fixtures';
import { IndexedDbTestHarness } from '@data/indexedDB/testing/indexed-db-test-harness';
import { FacilitydbService } from '@data/indexedDB/facility-db.service';
import { IndexedDbAccessService } from '@data/indexedDB/indexed-db-access.service';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { IdbFacility } from '@data/models/idbModels/facility';
import { type IdbUtilityMeter, type MeterCharge } from '@data/models/idbModels/utilityMeter';
import { SavedVisualizationsDbService } from '@data/indexedDB/saved-visualizations-db.service';
import { AccountWorkspaceLoaderService } from './account-workspace-loader.service';
import { FacilityClosureCommandHandler } from './handlers/facility-closure-command-handler.service';
import { MeterCommandHandler } from './handlers/meter-command-handler.service';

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
    const repository = new FacilitydbService(database, new IndexedDbAccessService(database), TestBed.inject(IndexedDbTransactionService));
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
    const reopenedRepository = new FacilitydbService(reopened, new IndexedDbAccessService(reopened), TestBed.inject(IndexedDbTransactionService));
    expect((await reopenedRepository.getAllAccountFacilities(facility.accountId))[0].size).toBe('not recorded');
  });

  it('preserves a saved or cleared closing month when ordinary facility edits use an older snapshot', async () => {
    const facility = accountAFixture.facility as unknown as IdbFacility;
    const account = accountAFixture.account;
    const accountGuid = account.guid as string;
    const handler = TestBed.inject(FacilityClosureCommandHandler);
    const repository = TestBed.inject(FacilitydbService);
    const oldProfile = { ...facility, name: 'Renamed facility' };

    await expect(handler.update(facility, '2025-13', accountGuid)).rejects.toMatchObject({ code: 'validation-failed' });
    await expect(handler.update(facility, '2025-06', accountBFixture.account.guid as string)).rejects.toMatchObject({ code: 'cross-account-entity' });
    const closed = await handler.update(facility, '2025-06', accountGuid);
    await expect(handler.update(facility, '2025-07', accountGuid)).rejects.toMatchObject({ code: 'stale-workspace' });
    const renamed = await firstValueFrom(repository.updateWithObservable(oldProfile));
    expect(renamed).toMatchObject({ name: 'Renamed facility', closureMonth: '2025-06' });
    expect(oldProfile.modifiedDate).toEqual(renamed.modifiedDate);

    const cleared = await handler.update(closed, undefined, accountGuid);
    expect(cleared).toMatchObject({ name: 'Renamed facility' });
    expect(cleared).not.toHaveProperty('closureMonth');
    await firstValueFrom(repository.updateWithObservable({ ...renamed, city: 'Edited city' }));

    await harness.reopen();
    const facilities = await harness.getAll('facilities');
    const stored = facilities.find(item => item.guid === facility.guid);
    expect(stored).toMatchObject({ name: 'Renamed facility', city: 'Edited city' });
    expect(stored).not.toHaveProperty('closureMonth');
    expect(facilities.find(item => item.guid === accountBFixture.facility.guid)).toEqual(accountBFixture.facility);
    expect((await harness.getAll('accounts')).find(item => item.guid === account.guid)).toEqual(account);
  });

  it('preserves the latest closing month and charge details when saving stale meter columns', async () => {
    const facility = accountAFixture.facility as unknown as IdbFacility;
    const meter = accountAFixture.meter as unknown as IdbUtilityMeter;
    const closure = TestBed.inject(FacilityClosureCommandHandler);
    const commands = TestBed.inject(MeterCommandHandler);
    const charge: MeterCharge = { guid: 'usage', name: 'Updated charge', chargeType: 'usage',
      displayUsageInTable: false, displayChargeInTable: false };
    await firstValueFrom(harness.dbService.update('utilityMeter', { ...meter, name: 'Renamed meter', charges: [charge] }));
    const staleMeter = { ...meter, charges: [{ ...charge, name: 'Old name', displayChargeInTable: true }] };
    const closed = await closure.update(facility, '2025-06', facility.accountId);
    await commands.updateReadingColumns(staleMeter, facility, facility.accountId);
    expect((await harness.getAll('facilities')).find(item => item.guid === facility.guid)).toMatchObject({ closureMonth: '2025-06' });

    await closure.update(closed, undefined, facility.accountId);
    await commands.updateReadingColumns(staleMeter, closed, facility.accountId);
    await harness.reopen();
    expect((await harness.getAll('facilities')).find(item => item.guid === facility.guid)).not.toHaveProperty('closureMonth');
    expect((await harness.getAll('utilityMeter')).find(item => item.guid === meter.guid)).toMatchObject({
      name: 'Renamed meter', charges: [{ ...charge, displayChargeInTable: true }]
    });
  });

  it('loads a complete account snapshot without cross-account records', async () => {
    const access = new IndexedDbAccessService(harness.dbService);
    const byAccount = (store: any) => ({
      load: (accountGuid: string) => access.getAllByIndex(store, 'accountId', accountGuid)
    });
    const loader = new AccountWorkspaceLoaderService(
      { getStoredByGuid: (guid: string) => access.getByGuid('accounts', guid) } as any,
      new FacilitydbService(harness.dbService, access, TestBed.inject(IndexedDbTransactionService)),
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
