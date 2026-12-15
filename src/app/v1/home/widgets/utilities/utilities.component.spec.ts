import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { HomeUtilitiesComponent } from './utilities.component';
import { setupHome } from '../../testing/home-testing';
import { PreviewRegistry } from '@app/v1/visualizations/preview/preview-registry';
import { homeUtilityFixture } from '@domain/home/testing/home-utility-fixtures';
import { UtilityVisualizationSource } from '@domain/visualizations/visualization-definition';
import { VisualizationSourceRequest, VisualizationSourceResolution } from '@domain/visualizations/visualization-source-provider';

describe('Home utility request lifetime', () => {
  it('rejects departed results, keeps unsupported intent and retries current errors without writes', async () => {
    const data = homeUtilityFixture();
    let fail = false;
    const waiting: Array<() => void> = [];
    const resolve = vi.fn((request: VisualizationSourceRequest) => new Promise<VisualizationSourceResolution>(finish => {
      const source = request.source as UtilityVisualizationSource;
      const guid = source.selection?.kind === 'fixed' ? source.selection.guids[0] : '';
      const evidence = (source.measure === 'cost' ? data.cost : data.primary).find(entry => entry.meterGuid === guid)!;
      waiting.push(() => finish(fail ? {identity: request.identity, state: 'error', message: 'Current calculation failed.'} : {...evidence.result, identity: request.identity}));
    }));
    TestBed.overrideProvider(PreviewRegistry, {useValue: {dates: {resolve: async () => ({calendarDate: '2030-01-01'})}, provider: () => ({resolve})}});
    const {store} = setupHome(); store.publish(data.snapshot);
    const fixture = TestBed.createComponent(HomeUtilitiesComponent);
    const widget = {id: 'utility', kind: 'summary', size: 'full', visibility: 'always', settings: {measure: 'energy', period: 'utility-window'}, inherit: [], overrides: {period: {kind: 'fixed', ...data.range, basis: 'calendar'}}};
    fixture.componentRef.setInput('widget', widget); fixture.detectChanges();
    await vi.waitFor(() => expect(waiting).toHaveLength(4));
    store.publishCommitted({...data.snapshot, meters: []}, {}); fixture.detectChanges();
    waiting.splice(0).forEach(finish => finish()); await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.componentInstance.visibleState().state).toBe('unavailable'); expect(fixture.nativeElement.textContent).not.toContain('15 (partial)');
    store.publishCommitted(data.snapshot, {}); fixture.componentRef.setInput('widget', {...widget, overrides: {period: {kind: 'all-history'}}}); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Saved settings are retained');
    fail = true; fixture.componentRef.setInput('widget', widget); fixture.detectChanges();
    await vi.waitFor(() => expect(waiting).toHaveLength(4)); waiting.splice(0).forEach(finish => finish()); await fixture.whenStable(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.visibleState().state).toBe('error'); });
    fail = false; fixture.componentInstance.retry(); fixture.detectChanges();
    await vi.waitFor(() => expect(waiting).toHaveLength(4)); waiting.splice(0).forEach(finish => finish()); await fixture.whenStable(); fixture.detectChanges();
    await vi.waitFor(() => { fixture.detectChanges(); expect(fixture.componentInstance.visibleState().state).toBe('ready'); });
    expect(store.homeDashboards()).toEqual([]); expect(store.facilityAnalyses()).toEqual([]);
    fixture.destroy();
  });
});
