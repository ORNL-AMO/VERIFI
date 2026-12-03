import { TestBed } from '@angular/core/testing';
import { getNewIdbAccountReport } from '@data/models/idbModels/accountReport';
import { getNewIdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { getNewIdbPredictor } from '@data/models/idbModels/predictor';
import { getNewIdbPredictorData } from '@data/models/idbModels/predictorData';
import { getNewIdbSavedVisualization } from '@data/models/idbModels/savedVisualization';
import { getNewIdbUtilityMeter } from '@data/models/idbModels/utilityMeter';
import { getNewIdbUtilityMeterData } from '@data/models/idbModels/utilityMeterData';
import { createVisualizationDefinition } from '@domain/visualizations/visualization-definition';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { setupHome } from '../../../testing/home-testing';
import { HomeRecentActivityComponent } from './recent-activity.component';

describe('Home recent activity', () => {
  it('shows the five latest committed resources, groups reading edits by parent, and updates for the selected owner', () => {
    const { store, snapshot, route } = setupHome();
    const account = snapshot.account;
    const date = (day: number) => new Date(Date.UTC(2025, 0, day, 12));
    const facilityA = { ...snapshot.facilities[0], modifiedDate: date(1) };
    const facilityB = { ...facilityA, guid: 'facility-b', name: 'Facility B' };
    const meter = { ...getNewIdbUtilityMeter(facilityA.guid, account.guid, false, 'MMBtu'),
      guid: 'meter-a', name: 'Main meter', modifiedDate: date(2) };
    const otherMeter = { ...meter, guid: 'meter-b', facilityId: facilityB.guid, name: 'Other meter', modifiedDate: date(3) };
    const weather = { ...getNewIdbPredictor(account.guid, facilityA.guid), predictorType: 'Weather' as const,
      weatherStationId: 'KORD', guid: 'weather-a', name: 'Cooling degree days', modifiedDate: date(4) };
    const reading = getNewIdbUtilityMeterData(meter, []);
    const report = { ...getNewIdbAccountReport(account, [facilityA, facilityB], []),
      guid: 'report-a', name: 'Portfolio report', reportType: 'betterPlants' as const, modifiedDate: date(18) };
    const analysis = { ...getNewIdbAnalysisItem(account, facilityA, [], [], 'energy'),
      guid: 'analysis-a', name: 'Facility baseline', modifiedDate: date(17) };
    const chart = getNewIdbSavedVisualization(
      createVisualizationDefinition('Facility chart', account.guid, { kind: 'fixed', facilityGuids: [facilityA.guid] }, 'utility'),
      { guid: 'chart-a', createdDate: date(5), modifiedDate: date(16) }
    );
    const scopedSnapshot = {
      ...snapshot,
      facilities: [facilityA, facilityB],
      meters: [meter, otherMeter, { ...meter, guid: 'foreign-meter', accountId: 'other', modifiedDate: date(30) },
        { ...meter, guid: 'orphan-meter', facilityId: 'missing-facility', modifiedDate: date(30) },
        { ...meter, guid: 'bad-date', modifiedDate: new Date(NaN) }],
      meterData: [{ ...reading, guid: 'latest-reading', modifiedDate: date(6), dbDate: date(20) },
        { ...reading, guid: 'earlier-reading', modifiedDate: date(19) },
        { ...reading, guid: 'foreign-reading', facilityId: facilityB.guid, modifiedDate: date(28) }],
      predictors: [weather],
      predictorData: [{ ...getNewIdbPredictorData(weather), modifiedDate: date(19) }],
      facilityAnalyses: [analysis],
      accountReports: [report],
      savedVisualizations: [chart]
    };
    store.publish(scopedSnapshot);
    const fixture = TestBed.createComponent(HomeRecentActivityComponent);
    const card = fixture.nativeElement as HTMLElement;
    const links = () => [...card.querySelectorAll<HTMLAnchorElement>('.activity-row')];
    const names = () => links().map(link => link.querySelector('.activity-name')?.textContent);
    fixture.detectChanges();

    expect(names()).toEqual(['Main meter', 'Cooling degree days', 'Portfolio report', 'Facility baseline', 'Facility chart']);
    expect(links().map(link => link.getAttribute('href'))).toEqual([
      '/v1/workspace/facility/facility-a/data/meters/meter-a/readings',
      '/v1/workspace/facility/facility-a/data/predictors/weather/station:KORD/readings',
      '/v1/workspace/account/account-a/reports/workbench/report-a/setup',
      '/v1/workspace/facility/facility-a/analysis/workbench/analysis-a/setup',
      '/v1/workspace/account/account-a/visualization/workbench/chart-a'
    ]);
    expect(links()[0].textContent).toContain('Meter readings · Facility A');
    expect(links()[0].querySelector('time')?.dateTime).toBe(date(20).toISOString());

    store.publish({ ...scopedSnapshot, meters: [{ ...meter, modifiedDate: date(21) }, ...scopedSnapshot.meters.slice(1)] });
    fixture.detectChanges();
    expect(links()[0].getAttribute('href')).toMatch(/meter-a\/settings$/);

    route.set(parseWorkspaceRoute('/v1/workspace/facility/facility-a/home/overview'));
    fixture.detectChanges();
    expect(names()).toEqual(['Main meter', 'Cooling degree days', 'Facility baseline', 'Facility chart', 'Facility A']);
    route.set(parseWorkspaceRoute('/v1/workspace/facility/facility-b/home/overview'));
    fixture.detectChanges();
    expect(names()).toEqual(['Other meter', 'Facility B']);
  });

  it('shows an empty state when the committed workspace has no dated resources', () => {
    const { store, snapshot } = setupHome();
    store.publish({ ...snapshot, facilities: [] });
    const fixture = TestBed.createComponent(HomeRecentActivityComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No recent activity');
    expect(fixture.nativeElement.querySelector('a')).toBeNull();
  });
});
