import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { signal } from '@angular/core';
import { HomeModule } from '../../home.module';
import { HomeContext } from '../../context/home-context.service';
import { HomeGoalsComponent } from './goals.component';
import { homeSnapshot } from '../../testing/home-testing';
import { getNewIdbFacility } from '@data/models/idbModels/facility';
import { getNewIdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { getNewIdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { AnalysisDataSession } from '@app/v1/visualizations/analysis/analysis-data-session.service';

describe('Home goal demand', () => {
  it.each([
    { kind: 'account', progressBar: true },
    { kind: 'facility', progressBar: true },
    { kind: 'facility', progressBar: false }
  ] as const)('links a failed $kind goal to its reporting analysis (progress bar: $progressBar)', async ({ kind, progressBar }) => {
    const initial = homeSnapshot();
    const analysisGuid = 'reporting-analysis';
    const account = { ...initial.account, selectedEnergyAnalysisId: analysisGuid };
    const facility = { ...initial.facilities[0], selectedEnergyAnalysisId: analysisGuid };
    const owner = { kind, guid: kind === 'account' ? account.guid : facility.guid };
    const snapshot = { ...initial, account, facilities: [facility],
      accountAnalyses: [{ ...getNewIdbAccountAnalysisItem('energy', account, [facility]), guid: analysisGuid }],
      facilityAnalyses: [{ ...getNewIdbAnalysisItem(account, facility, [], [], 'energy'), guid: analysisGuid }]
    };
    const acquire = vi.fn().mockResolvedValue({ state: 'error', message: 'Calculation failed. Retry from current inputs.' });
    TestBed.configureTestingModule({ imports: [HomeModule], providers: [provideRouter([]),
      { provide: HomeContext, useValue: { owner: () => owner, selectedGuid: () => 'board', workspace: {
        snapshot: () => snapshot, revision: () => 1, isReady: () => true } } },
      { provide: AnalysisDataSession, useValue: { acquire } }
    ] });

    const fixture = TestBed.createComponent(HomeGoalsComponent);
    fixture.componentRef.setInput('widget', { id: 'goal', kind: 'goal', binding: { kind: 'reporting', owner, category: 'energy' } });
    fixture.componentRef.setInput('progressBar', progressBar);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('There was an error calculating results for this analysis.');
    const link = [...root.querySelectorAll('a')].find(item => item.textContent?.trim() === 'Check analysis');
    expect(link?.getAttribute('href')).toBe(`/v1/workspace/${kind}/${owner.guid}/analysis/workbench/${analysisGuid}/setup`);
    expect(root.querySelector('button')).toBeNull();
  });

  it('hides disabled goals, includes owned facilities, and cancels queued reporting when selections change', async () => {
    const initial = homeSnapshot(), first = initial.facilities[0];
    const analysis = {...getNewIdbAnalysisItem(initial.account, first, [], [], 'energy'), guid: 'analysis'};
    const second = { ...getNewIdbFacility(initial.account), guid: 'second', name: 'Second facility', selectedEnergyAnalysisId: 'second-analysis' };
    const secondAnalysis = { ...getNewIdbAnalysisItem(initial.account, second, [], [], 'energy'), guid: 'second-analysis' };
    const snapshot = signal({...initial, facilityAnalyses: [analysis, secondAnalysis], facilities: [{...first, selectedEnergyAnalysisId: 'analysis'}, second,
      {...getNewIdbFacility(initial.account), guid: 'empty', name: 'No analysis'}]});
    let finish!: (value: any) => void;
    const acquire = vi.fn(() => new Promise<any>(resolve => finish = resolve));
    TestBed.configureTestingModule({imports: [HomeModule], providers: [provideRouter([]),
      {provide: HomeContext, useValue: {owner: () => ({kind: 'account', guid: 'account-a'}), selectedGuid: () => 'board', workspace: {
        snapshot, revision: () => 1, isReady: () => true}}},
      {provide: AnalysisDataSession, useValue: {acquire}}
    ]});
    const fixture = TestBed.createComponent(HomeGoalsComponent);
    fixture.componentRef.setInput('widget', {id: 'progress', kind: 'table', settings: {view: 'facility-progress', measure: 'energy', categories: ['energy', 'water'], period: 'latest-result'}});
    fixture.detectChanges();
    await vi.waitFor(() => expect(acquire).toHaveBeenCalledTimes(1));
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody th')];
    expect(rows.map(row => row.textContent?.trim())).toEqual(['Facility A · energy', 'Second facility · energy', 'No analysis · energy']);
    expect([...fixture.nativeElement.querySelectorAll('a[href*=settings]')].every((a: HTMLAnchorElement) => a.getAttribute('href')!.endsWith('/settings/goals'))).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('No analysis');
    snapshot.set({...snapshot(), facilities: snapshot().facilities.map(f => ({...f, selectedEnergyAnalysisId: undefined}))}); fixture.detectChanges();
    finish({state: 'error', message: 'obsolete failure'});
    await fixture.whenStable();
    fixture.detectChanges();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).not.toContain('There was an error calculating results');
    expect(fixture.componentInstance.results()).toEqual({});
    fixture.destroy();
  });
});
