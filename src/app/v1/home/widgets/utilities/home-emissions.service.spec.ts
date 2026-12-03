import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { HomeEmissionsProjection } from './home-emissions.service';
import { UtilityDataSession } from '@app/v1/visualizations/utility/utility-data-session.service';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';

describe('Home canonical category acquisition', () => {
  it('reuses raw authoritative fields, preserves missing values and rejects canceled/departed contexts', async () => {
    const fixture = homeUtilityFixture(); let current = true;
    const data = {acquire: vi.fn(async () => ({snapshot: fixture.snapshot, base: {state: 'ready', accountGuid: 'account-a', meters: fixture.canonical}})), isCurrent: () => current};
    TestBed.configureTestingModule({providers: [HomeEmissionsProjection, {provide: UtilityDataSession, useValue: data}]});
    const service = TestBed.inject(HomeEmissionsProjection), identity = {accountGuid: 'account-a', workspaceRevision: 1}, abort = new AbortController();
    const projected = await service.acquire(identity, {kind: 'account', guid: 'account-a'}, abort.signal);
    expect(projected[0]).toBe(fixture.canonical[0]); expect(projected[0].monthlyData[0].stationaryEmissions).toBeUndefined();
    expect(await service.acquire(identity, {kind: 'facility', guid: 'foreign'}, abort.signal)).toEqual([]);
    current = false; await expect(service.acquire(identity, {kind: 'account', guid: 'account-a'}, abort.signal)).rejects.toThrow('context changed');
    current = true; abort.abort(); await expect(service.acquire(identity, {kind: 'account', guid: 'account-a'}, abort.signal)).rejects.toThrow('context changed');
  });
});
