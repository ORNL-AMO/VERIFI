import { energyUseItem, energyUseSource, energyUsesSnapshot } from '@app/v1/data/energy-uses/energy-uses.testing';
export function homeEquipmentFixture() {
  const source = (amount: number, year = 2024, unit = 'kWh') => energyUseSource({energyUse: [{year, energyUse: amount, energyUseUnit: unit, overrideEnergyUse: true}]});
  const items = [energyUseItem({name: 'Entered and carried pump', utilityData: [source(10)], operatingConditionsData: [{year: 2026} as any]}),
    energyUseItem({guid: 'zero', name: 'Zero orphan', energyUseGroupId: 'missing', utilityData: [source(0)]}),
    energyUseItem({guid: 'invalid', name: 'Invalid newer history', utilityData: [energyUseSource({energyUse: [...source(99).energyUse, ...source(-5, 2025).energyUse]})]}),
    energyUseItem({guid: 'retired', name: 'Retired equipment', utilityData: [source(20)], noLongerInUse: {isNoLongerInUse: true, year: 2025}}),
    energyUseItem({guid: 'calendar-b', facilityId: 'facility-b', name: 'Different calendar', utilityData: [source(30)]})];
  const initial = energyUsesSnapshot(items);
  return {...initial, account: {...initial.account, energyUnit: 'kWh'}, facilities: initial.facilities.map((facility, index) => ({...facility, energyUnit: 'kWh', fiscalYear: index === 0 ? 'calendarYear' as const : 'nonCalendarYear' as const, fiscalYearMonth: index === 0 ? 0 : 6, fiscalYearCalendarEnd: true}))};
}
