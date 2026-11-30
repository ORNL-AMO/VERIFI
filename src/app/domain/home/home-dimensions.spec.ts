import { homeUtilityFixture } from './testing/home-utility-fixtures';
import { homeCategoryEvidence, homeCategoryRows, homeDimensionPanels, HOME_EMISSIONS_CATEGORIES } from './home-dimensions';
import { homeUtilityDefinition, homeUtilityRows } from './home-utilities';
import { decodeHomeDashboard } from './home-validation';
import { homeDefinition } from './testing/home-fixtures';
const owner = {kind: 'account' as const, guid: 'account-a'};
describe('Home dimensional presentations', () => {
  it('keeps saved subtype identity, water directions, signed usage and independent partial cost', () => {
    const data = homeUtilityFixture('water');
    const rows = homeUtilityRows(data.snapshot, owner, 'water', data.primary, data.cost, data.range, 'subtype');
    expect(rows.map(r => r.label)).toEqual(['Water Intake · Municipal (Potable)', 'Water Discharge · Municipal Sewer']);
    expect(rows[0].cost.total).toMatchObject({value: 10, partial: true});
    const panels = homeDimensionPanels(data.snapshot, owner, {view: 'facility-subtype', measure: 'water', period: 'utility-window'}, data.primary, data.range);
    expect(panels).toHaveLength(2); expect(panels[1].rows[0].cells[0].metric.total.value).toBe(-5);
  });
  it('uses every facility in selected-period source comparisons, including unavailable and foreign-input isolation', () => {
    const data = homeUtilityFixture(); const snapshot = {...data.snapshot, facilities: [...data.snapshot.facilities, {...data.snapshot.facilities[0], guid: 'empty', name: 'No meters'}, {...data.snapshot.facilities[0], accountId: 'foreign', guid: 'foreign'}]};
    const panels = homeDimensionPanels(snapshot, owner, {view: 'facility-source', measure: 'energy', period: 'utility-window'}, data.primary, data.range);
    expect(panels[0].rows.map(r => r.id)).toEqual(['facility-a', 'empty']);
    expect(panels[0].rows[0].cells[0].metric.total.value).toBe(15); expect(panels[0].rows[1].cells[0].metric.total.state).toBe('missing');
    expect(panels[0].rows[0]).toMatchObject(data.range);
  });
  it('projects canonical disjoint categories with alternative electricity treatments and no subtotal/biogenic double counting', () => {
    const data = homeUtilityFixture();
    const canonical = data.canonical.map(m => ({...m, showElectricalEmissions: true, monthlyData: m.monthlyData.map(row => ({...row, marketElectricityEmissions: row.energyUse * 2, locationElectricityEmissions: row.energyUse * 3, totalBiogenicEmissions: 999, totalScope1Emissions: 888}))}));
    const emissions = {canonical, market: data.primary, location: data.primary};
    const rows = homeCategoryRows(emissions, data.snapshot.meters, data.range);
    expect(rows).toHaveLength(6); expect(rows[5].market.total.value).toBe(30); expect(rows[5].location.total.value).toBe(45); expect(rows[0].market.total.state).toBe('missing');
    const purchased = canonical.map(m => ({...m, meter: {...m.meter, source: 'Other Energy' as const}, showElectricalEmissions: false, monthlyData: m.monthlyData.map(row => ({...row, otherScope2Emissions: 0}))}));
    expect(homeCategoryRows({...emissions, canonical: purchased}, data.snapshot.meters, data.range)[4].market.total).toMatchObject({state: 'observed', value: 0});
    const missing = canonical.map(m => ({...m, monthlyData: m.monthlyData.map(row => ({...row, marketElectricityEmissions: NaN}))}));
    expect(homeCategoryEvidence(data.primary, missing, HOME_EMISSIONS_CATEGORIES[5], 'market')[0].result).toMatchObject({state: 'ready'});
    expect(homeCategoryRows({...emissions, canonical: missing}, data.snapshot.meters, data.range)[5].market.total.state).toBe('missing');
  });
  it('uses monthly U stacks and actual owner fiscal intervals for Y history rather than reusing a selected-period ranking', () => {
    const data = homeUtilityFixture(), snapshot = {...data.snapshot, account: {...data.snapshot.account, fiscalYear: 'nonCalendarYear' as const, fiscalYearMonth: 6, fiscalYearCalendarEnd: true}};
    const emissions = {canonical: data.canonical.map(m => ({...m, showElectricalEmissions: true, monthlyData: m.monthlyData.map(row => ({...row, marketElectricityEmissions: row.energyUse}))})), market: data.primary, location: data.primary};
    const monthly = homeDimensionPanels(snapshot, owner, {view: 'emissions-monthly', measure: 'emissions', period: 'utility-window'}, data.primary, data.range, emissions);
    expect(monthly[0].rows.map(r => r.label)).toEqual(['2025-01', '2025-02']);
    const annual = homeDimensionPanels(snapshot, owner, {view: 'emissions-annual', measure: 'emissions', period: 'all-years'}, data.primary, data.range, emissions);
    expect(annual[0].rows[0]).toMatchObject({start: '2024-07-01', end: '2025-06-30'}); expect(annual[0].rows[0].cells[5].metric).toMatchObject({expected: 24, observed: 3, total: {value: 15, partial: true}});
  });
  it('validates view/measure/period contracts and preserves unsupported overrides and facility comparison intent', () => {
    const data = homeUtilityFixture(); const widget = {id: 'dimension', kind: 'utility-chart' as const, size: 'full' as const, visibility: 'always' as const, settings: {view: 'emissions-annual' as const, measure: 'emissions' as const, period: 'all-years' as const}};
    expect(decodeHomeDashboard(homeDefinition([widget])).state).toBe('valid');
    expect(decodeHomeDashboard(homeDefinition([{...widget, settings: {...widget.settings, period: 'utility-window'}} as any])).state).toBe('invalid');
    const snapshot = {...data.snapshot, account: {...data.snapshot.account, displayEmissions: true, fiscalYear: 'calendarYear' as const}};
    const config = homeUtilityDefinition(widget, owner, snapshot, {period: {kind: 'rolling', count: 6, unit: 'month', anchor: 'latest-data', basis: 'calendar', includeIncomplete: false}});
    expect(homeUtilityDefinition(widget, owner, {...snapshot, account: {...snapshot.account, fiscalYear: 'nonCalendarYear', fiscalYearMonth: 99}}, {}).state).toBe('unavailable');
    expect(config.state).toBe('ready'); if (config.state === 'ready') {expect(config.definition.period.kind).toBe('all-history'); expect(config.inherit).not.toContain('period');}
    expect(homeUtilityDefinition({...widget, overrides: {period: {kind: 'fixed', start: '2025-01-01', end: '2025-02-28', basis: 'calendar'}}}, owner, snapshot, {}).state).toBe('unavailable');
    expect(homeUtilityDefinition({...widget, settings: {view: 'facility-source', measure: 'energy', period: 'utility-window'}}, {kind: 'facility', guid: 'facility-a'}, snapshot, {}).state).toBe('unavailable');
  });
});
