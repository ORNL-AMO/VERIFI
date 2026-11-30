import { homeUtilityDefinition, type HomeUtilityEvidence, type HomeUtilityWidget } from '../home-utilities';
import { visualizationSnapshot } from '@app/v1/visualizations/testing/visualization-test-fixtures';
import { meter, reading, calendarizedMeter, monthlyData } from '@app/v1/data/meters/facility-meters.testing';
import { resolveCalendarizedUtility } from '@domain/visualizations/utility/utility-calendarized';
import { resolveVisualizationFacilities } from '@domain/visualizations/visualization-facilities';
import type { VisualizationSourceRequest } from '@domain/visualizations/visualization-source-provider';
const owner = {kind: 'account' as const, guid: 'account-a'};
const widget: Extract<HomeUtilityWidget, {kind: 'summary'}> = {id: 'summary', kind: 'summary', size: 'full', visibility: 'always', settings: {measure: 'energy', period: 'utility-window'}};
export function homeUtilityFixture(measure: 'energy' | 'water' = 'energy') {
  const meters = [meter({source: measure === 'water' ? 'Water Intake' : 'Electricity', startingUnit: measure === 'water' ? 'gal' : 'kWh', waterIntakeType: 'Municipal (Potable)', meterReadingDataApplication: 'fullMonth', canBeNegative: true}), meter({guid: 'correction', source: measure === 'water' ? 'Water Discharge' : 'Electricity', startingUnit: measure === 'water' ? 'gal' : 'kWh', waterDischargeType: 'Municipal Sewer', meterReadingDataApplication: 'fullMonth', canBeNegative: true})];
  const points = [{meter: 0, year: 2024, month: 2, value: 100, cost: 50}, {meter: 0, year: 2025, month: 1, value: 20, cost: 10},
    {meter: 0, year: 2025, month: 2, value: 0, cost: undefined}, {meter: 1, year: 2025, month: 2, value: -5, cost: -2}];
  const initial = visualizationSnapshot();
  const snapshot = {...initial, account: {...initial.account, energyUnit: 'kWh', volumeLiquidUnit: 'kgal', energyIsSource: false}, meters,
    meterData: points.map((p, index) => reading({guid: `bill-${index}`, meterId: meters[p.meter].guid, year: p.year, month: p.month, totalEnergyUse: p.value, ...(measure === 'water' ? {totalVolume: p.value * 1000} : {}), totalCost: p.cost}))};
  const canonical = meters.map((meter, index) => calendarizedMeter(meter, points.filter(p => p.meter === index).map(p => monthlyData({date: new Date(p.year, p.month - 1, 1), year: p.year, monthNumValue: p.month - 1, energyUse: p.value, energyConsumption: p.value, energyCost: p.cost ?? 0})), {energyUnit: 'kWh', energyIsSource: false}));
  const config = homeUtilityDefinition({...widget, settings: {measure, period: 'utility-window'}}, owner, snapshot, {});
  if (config.state !== 'ready') throw new Error(config.message);
  const results = config.definition.sources.map(source => {
    const request: VisualizationSourceRequest = {identity: {accountGuid: 'account-a', definitionGuid: 'summary', definitionRevision: 1, workspaceRevision: 1,
      requestId: 'test', sourceId: source.id, scope: resolveVisualizationFacilities(config.definition, snapshot.facilities).scope}, source,
      chart: config.definition.chart!, period: {kind: 'fixed', start: '2024-02-01', end: '2025-02-28', basis: 'calendar'}, comparison: {kind: 'none'}, series: [], dateContext: {calendarDate: '2026-01-01'}};
    return resolveCalendarizedUtility(snapshot, request, canonical);
  });
  const primary: HomeUtilityEvidence = meters.map((meter, index) => ({meterGuid: meter.guid, result: results[index * 2]}));
  const cost: HomeUtilityEvidence = meters.map((meter, index) => ({meterGuid: meter.guid, result: results[index * 2 + 1]}));
  return {snapshot, canonical, config, primary, cost, range: {start: '2025-01-01', end: '2025-02-28'}};
}
