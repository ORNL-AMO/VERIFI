import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AccountCommandHandler } from '@data/account-workspace/handlers/account-command-handler.service';
import { AnalysisCommandHandler } from '@data/account-workspace/handlers/analysis-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import {
  AccountAnalysisActionsService,
  getActiveAccountAnalysisEligibility
} from './account-analysis-actions.service';

describe('AccountAnalysisActionsService', () => {
  const account = {
    guid: 'account-a', energyUnit: 'MMBtu', volumeLiquidUnit: 'gal', energyIsSource: true,
    sustainabilityQuestions: { energyReductionBaselineYear: 2022, waterReductionBaselineYear: 2021 }
  } as any;
  const facilities = [{ guid: 'facility-a' }, { guid: 'facility-b' }] as any[];
  const source = {
    id: 3, guid: 'analysis-a', accountId: 'account-a', name: 'Portfolio energy', analysisCategory: 'energy',
    baselineYear: 2022, energyUnit: 'MMBtu', waterUnit: 'gal', energyIsSource: true,
    createdDate: new Date('2025-01-01'), modifiedDate: new Date('2025-01-01'),
    facilityAnalysisItems: [{ facilityId: 'facility-a', analysisItemId: 'facility-analysis-a' }]
  } as any;

  it('requires the account goal baseline for active reporting', () => {
    expect(getActiveAccountAnalysisEligibility(account, source).allowed).toBe(true);
    expect(getActiveAccountAnalysisEligibility(account, { ...source, baselineYear: 2020 })).toMatchObject({ allowed: false });
  });

  it('rejects unavailable categories and creates one selection per current facility', async () => {
    const { service } = setup([]);
    await expect(service.createAnalysis('energy')).rejects.toThrow('facility energy analysis');

    const available = setup([
      { guid: 'reporting-energy', accountId: account.guid, facilityId: 'facility-a', analysisCategory: 'energy', baselineYear: 2022, energyIsSource: true }
    ], [], [{ ...facilities[0], accountId: account.guid, selectedEnergyAnalysisId: 'reporting-energy' }, facilities[1]]);
    const created = await available.service.createAnalysis('energy', '  Portfolio energy  ');
    expect(created.name).toBe('Portfolio energy');
    expect(created.facilityAnalysisItems).toEqual([
      { facilityId: 'facility-a', analysisItemId: undefined },
      { facilityId: 'facility-b', analysisItemId: undefined }
    ]);
  });

  it.each([
    ['energy', 'reporting-energy', 'alternate-energy'],
    ['water', 'reporting-water', 'alternate-water']
  ] as const)('uses only compatible %s reporting selections when opted in', async (category, reportingGuid, alternateGuid) => {
    const primary = {
      guid: 'facility-a', accountId: account.guid, selectedEnergyAnalysisId: 'reporting-energy', selectedWaterAnalysisId: 'reporting-water'
    };
    const otherFacilities = [
      { ...primary, guid: 'facility-b', selectedEnergyAnalysisId: 'alternate-energy', selectedWaterAnalysisId: 'alternate-water' },
      { ...primary, guid: 'facility-c', selectedEnergyAnalysisId: 'stale-guid', selectedWaterAnalysisId: 'stale-guid' },
      { ...primary, guid: 'facility-d', selectedEnergyAnalysisId: 'foreign-analysis', selectedWaterAnalysisId: 'foreign-analysis' },
      { ...primary, guid: 'facility-e' },
      { guid: 'facility-f', accountId: account.guid },
      { ...primary, guid: 'foreign-facility', accountId: 'other-account' }
    ];
    const energy = { guid: 'reporting-energy', accountId: account.guid, facilityId: primary.guid, analysisCategory: 'energy', baselineYear: 2022, energyIsSource: true };
    const water = { ...energy, guid: 'reporting-water', analysisCategory: 'water', baselineYear: 2021, energyIsSource: false };
    const compatible = category === 'energy' ? energy : water;
    const { service, analysisHandler } = setup([
      energy, water,
      { ...compatible, guid: alternateGuid, facilityId: 'facility-b', baselineYear: 2020 },
      { ...compatible, guid: 'foreign-analysis', facilityId: 'facility-d', accountId: 'other-account' }
    ], [], [primary, ...otherFacilities]);

    await service.createAnalysis(category, 'Portfolio analysis', true);

    expect(analysisHandler.addAccountAnalysis).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      facilityAnalysisItems: [
        { facilityId: primary.guid, analysisItemId: reportingGuid },
        ...otherFacilities.slice(0, -1).map(facility => ({ facilityId: facility.guid, analysisItemId: undefined }))
      ]
    }), account.guid);
  });

  it('copies facility selections without sharing nested references', async () => {
    const reviewed = { ...source, dataCheckReviews: [{ checksVersion: 1, reportYear: 2023, inputFingerprint: 'reviewed-inputs', reviewedAt: '2026-01-01T00:00:00Z' }] };
    const { service, analysisHandler } = setup([{ guid: 'facility-analysis-a', analysisCategory: 'energy' }], [reviewed]);
    const copy = await service.copyAnalysis(source.guid);
    expect(copy.dataCheckReviews).toBeUndefined(); expect(reviewed.dataCheckReviews).toHaveLength(1);
    expect(copy.id).toBeUndefined();
    expect(copy.guid).not.toBe(source.guid);
    expect(copy.facilityAnalysisItems).toEqual(source.facilityAnalysisItems);
    copy.facilityAnalysisItems[0].analysisItemId = 'changed';
    expect(source.facilityAnalysisItems[0].analysisItemId).toBe('facility-analysis-a');
    expect(analysisHandler.addAccountAnalysis).toHaveBeenCalled();
  });

  function setup(facilityAnalyses: any[], analyses: any[] = [], workspaceFacilities = facilities) {
    const analysisHandler = {
      addAccountAnalysis: vi.fn(async (analysis: any) => analysis),
      deleteAccountAnalysisAtomic: vi.fn(async () => undefined)
    };
    const accountHandler = { update: vi.fn(async (updated: any) => updated) };
    const boundary = {
      execute: vi.fn(async (_request: unknown, persist: () => Promise<any>) => ({ value: await persist() }))
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        AccountAnalysisActionsService,
        {
          provide: AccountWorkspaceStore,
          useValue: {
            account: signal(account), facilities: signal(workspaceFacilities), facilityAnalyses: signal(facilityAnalyses),
            accountAnalyses: signal(analyses), canWrite: signal(true), hasPending: signal(false)
          }
        },
        { provide: AnalysisCommandHandler, useValue: analysisHandler },
        { provide: AccountCommandHandler, useValue: accountHandler },
        { provide: WorkspaceCommandBoundary, useValue: boundary }
      ]
    });
    return { service: TestBed.inject(AccountAnalysisActionsService), analysisHandler, accountHandler, boundary };
  }
});
