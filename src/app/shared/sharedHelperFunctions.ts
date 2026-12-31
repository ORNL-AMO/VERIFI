import { ConvertValue } from "@domain/calculations/conversions/convertValue";
import { MeterPhase, MeterSource } from "@data/models/constantsAndTypes";
import { DetailDegreeDay, WeatherDataSelection } from "@data/models/degreeDays";
import { IdbAnalysisItem } from "@data/models/idbModels/analysisItem";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbFacilityEnergyUseEquipment } from "@data/models/idbModels/facilityEnergyUseEquipment";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { FuelTypeOption } from "@shared/fuel-options/fuelTypeOption";
import { StationaryOtherEnergyOptions } from "@shared/fuel-options/stationaryOtherEnergyOptions";
import { ChilledWaterUnitOptions, EnergyUnitOptions, MassUnitOptions, UnitOption, VolumeGasOptions, VolumeLiquidOptions } from "@shared/unitOptions";
import _ from 'lodash';

export function getGUID(): string {
    return Math.random().toString(36).substr(2, 9);
}

export function getIsEnergyUnit(unit: string): boolean {
    let findEnergyUnit: UnitOption = EnergyUnitOptions.find(unitOption => { return unitOption.value == unit });
    return findEnergyUnit != undefined;
}

export function getIsEnergyMeter(source: MeterSource): boolean {
    if (source == 'Electricity' || source == 'Natural Gas' || source == 'Other Fuels' || source == 'Other Energy') {
        return true;
    } else {
        return false;
    }
}

/** Whether the saved meter exposes recorded energy use, including legacy Other meters entered in energy units. */
export function meterHasEnergyUse(meter: Pick<IdbUtilityMeter, 'source' | 'startingUnit'>): boolean {
    return meter.source === 'Other' ? getIsEnergyUnit(meter.startingUnit) : getIsEnergyMeter(meter.source);
}

export function getHeatingCapacity(source: MeterSource, startingUnit: string, meterEnergyUnit: string, selectedFuelTypeOption?: FuelTypeOption): number {
    let heatCapacity: number;
    if (source == 'Electricity') {
        heatCapacity = new ConvertValue(.003412, 'kWh', startingUnit).convertedValue;
    }
    else if (source == 'Natural Gas') {
        let conversionHelper: number = new ConvertValue(1, 'ft3', startingUnit).convertedValue;
        let convertedHeatCapacity: number = new ConvertValue(.001029, 'MMBtu', meterEnergyUnit).convertedValue;
        heatCapacity = (convertedHeatCapacity / conversionHelper);
    }
    else if (source == 'Other Fuels' || source == 'Other Energy') {
        if (selectedFuelTypeOption) {
            //copy for conversions
            let selectedFuelTypeOptionsCpy: FuelTypeOption = JSON.parse(JSON.stringify(selectedFuelTypeOption))
            if (selectedFuelTypeOptionsCpy.value && selectedFuelTypeOptionsCpy.startingUnit) {
                selectedFuelTypeOptionsCpy.heatCapacityValue = convertHeatCapacity(selectedFuelTypeOptionsCpy, startingUnit, meterEnergyUnit)
            }
            heatCapacity = selectedFuelTypeOptionsCpy.heatCapacityValue;
        }
    }
    if (heatCapacity) {
        let numberAsString: string = (heatCapacity).toLocaleString(undefined, { maximumSignificantDigits: 5 });
        heatCapacity = parseFloat(numberAsString.replace(/,/g, ''));
    }
    return heatCapacity;
}

export function getSiteToSource(source: MeterSource, selectedFuelTypeOption?: FuelTypeOption, agreementType?: number): number {
    let siteToSource: number;
    if (source == 'Electricity') {
        //grid or utility green product
        siteToSource = 3;
        //self or PPPA
        if (agreementType == 2 || agreementType == 3) {
            siteToSource = 1
        }
        //VPPA or RECs
        else if (agreementType == 4 || agreementType == 6) {
            siteToSource = 0
        }
    }
    else if (source == 'Natural Gas') {
        siteToSource = 1;
    }
    else if (source == 'Other Fuels' || source == 'Other Energy') {
        if (selectedFuelTypeOption) {
            siteToSource = selectedFuelTypeOption.siteToSourceMultiplier;
        }
    }
    return siteToSource;
}

export function convertHeatCapacity(fuelTypeOption: FuelTypeOption, startingUnit: string, meterEnergyUnit: string): number {
    //fuelTypeOption heat capacity units: MMBtu/option.startingUnit
    //need to convert to: Meter Energy Unit / selected starting unit
    if (fuelTypeOption.heatCapacityValue && startingUnit) {
        let convertedHeatCapacity: number = new ConvertValue(fuelTypeOption.heatCapacityValue, 'MMBtu', meterEnergyUnit).convertedValue;
        let conversionHelper: number = new ConvertValue(1, fuelTypeOption.startingUnit, startingUnit).convertedValue;
        return (convertedHeatCapacity / conversionHelper)
    }
    return 0;
}

export function convertEmissions(emissionsRate: number, energyUnit: string): number {
    if (energyUnit != 'MMBtu') {
        let conversionHelper: number = new ConvertValue(1, 'MMBtu', energyUnit).convertedValue;
        emissionsRate = emissionsRate / conversionHelper;
        emissionsRate = Number((emissionsRate).toLocaleString(undefined, { maximumSignificantDigits: 5 }));
    }
    return emissionsRate;
}

export function convertElectricityEmissions(emissionsRate: number, energyUnit: string): number {
    if (energyUnit != 'kWh') {
        let conversionHelper: number = new ConvertValue(1, 'kWh', energyUnit).convertedValue;
        emissionsRate = emissionsRate / conversionHelper;
        emissionsRate = Number((emissionsRate).toLocaleString(undefined, { maximumSignificantDigits: 5 }));
    }
    return emissionsRate;
}

export function getStartingUnitOptions(source: MeterSource, phase: MeterPhase, fuel: string, scope: number): Array<UnitOption> {
    if (source == 'Electricity' || !source) {
        return EnergyUnitOptions;
    } else if (source == 'Natural Gas') {
        return VolumeGasOptions.concat(EnergyUnitOptions);
    } else if (source == 'Other Fuels') {
        if (phase == 'Gas') {
            return VolumeGasOptions.concat(EnergyUnitOptions);
        } else if (phase == 'Liquid') {
            return VolumeLiquidOptions.concat(EnergyUnitOptions);
        } else if (phase == 'Solid') {
            return MassUnitOptions.concat(EnergyUnitOptions);
        }
    } else if (source == 'Other Energy') {
        let selectedEnergyOption: FuelTypeOption = StationaryOtherEnergyOptions.find(option => { return option.value == fuel });
        if (selectedEnergyOption && selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Steam') {
            return MassUnitOptions.concat(EnergyUnitOptions);
        } else if (selectedEnergyOption && selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Chilled Water') {
            return EnergyUnitOptions.concat(ChilledWaterUnitOptions)
        } else if (selectedEnergyOption && selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Hot Water') {
            return EnergyUnitOptions;
        } else if (selectedEnergyOption && selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Compressed Air') {
            return EnergyUnitOptions.concat(VolumeGasOptions);
        }
    } else if (source == 'Water Intake' || source == 'Water Discharge') {
        return VolumeLiquidOptions;
    } else if (source == 'Other') {
        if (scope == 5 || scope == 6) {
            return MassUnitOptions;
        } else {
            return VolumeGasOptions.concat(VolumeLiquidOptions).concat(MassUnitOptions).concat(ChilledWaterUnitOptions);
        }
    }
    return EnergyUnitOptions;
}

export function checkShowHeatCapacity(source: MeterSource, startingUnit: string, scope: number): boolean {
    if (source != 'Water Intake' && source != 'Water Discharge' && source != 'Other' && startingUnit && scope != 2) {
        return (getIsEnergyUnit(startingUnit) == false);
    } else {
        return false;
    }
}

export function checkShowSiteToSource(source: MeterSource, includeInEnergy: boolean, scope: number): boolean {
    if (!includeInEnergy || scope == 2) {
        return false;
    } else if (source == "Electricity" || source == "Natural Gas" || source == 'Other Energy') {
        return true;
    } else {
        return false;
    }
}

export function checkShowEmissionsOutputRate(meter: IdbUtilityMeter): boolean {
    if (meter.source == 'Electricity' || meter.source == 'Natural Gas' || meter.source == 'Other Fuels' || meter.source == 'Other Energy' || (meter.source == 'Other' && meter.scope == 5)) {
        return true;
    } else {
        return false;
    }
}

export function getDegreeDayAmount(degreeDays: Array<DetailDegreeDay>, weatherDataSelection: WeatherDataSelection): number {
    if (weatherDataSelection == 'CDD') {
        return _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.coolingDegreeDay) == false) {
                return degreeDay.coolingDegreeDay
            }
            return 0;
        });
    } else if (weatherDataSelection == 'HDD') {
        return _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.heatingDegreeDay) == false) {
                return degreeDay.heatingDegreeDay
            }
            return 0;
        });
    } else if (weatherDataSelection == 'relativeHumidity') {
        let totalWeightedRH: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.weightedRelativeHumidity) == false) {
                return degreeDay.weightedRelativeHumidity;
            }
            return 0;
        });
        let totalMinutes: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.minutesBetween) == false) {
                return degreeDay.minutesBetween;
            }
            return 0;
        });
        let weightedAverage: number = (totalWeightedRH / totalMinutes);
        if (isNaN(weightedAverage)) {
            weightedAverage = 0;
        }
        return weightedAverage;
    } else if (weatherDataSelection == 'dryBulbTemp') {
        let totalWeightedDryBulb: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.weightedDryBulbTemp) == false) {
                return degreeDay.weightedDryBulbTemp;
            }
            return 0;
        });
        let totalMinutes: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.minutesBetween) == false) {
                return degreeDay.minutesBetween;
            }
            return 0;
        });
        let weightedAverage: number = (totalWeightedDryBulb / totalMinutes);
        if (isNaN(weightedAverage)) {
            weightedAverage = 0;
        }
        return weightedAverage;
    } else if (weatherDataSelection == 'wetBulbTemp') {
        let totalWeightedWetBulb: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.weightedWetBulbTemp) == false) {
                return degreeDay.weightedWetBulbTemp;
            }
            return 0;
        });
        let totalMinutes: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.minutesBetween) == false && isNaN(degreeDay.weightedWetBulbTemp) == false) {
                return degreeDay.minutesBetween;
            }
            return 0;
        });
        let weightedAverage: number = (totalWeightedWetBulb / totalMinutes);
        if (isNaN(weightedAverage)) {
            weightedAverage = 0;
        }
        return weightedAverage;
    } else if (weatherDataSelection == 'dewPointTemp') {
        let totalWeightedDewPoint: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.weightedDewPointTemp) == false) {
                return degreeDay.weightedDewPointTemp;
            }
            return 0;
        });
        let totalMinutes: number = _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (isNaN(degreeDay.minutesBetween) == false && isNaN(degreeDay.weightedDewPointTemp) == false) {
                return degreeDay.minutesBetween;
            }
            return 0;
        });
        let weightedAverage: number = (totalWeightedDewPoint / totalMinutes);
        if (isNaN(weightedAverage)) {
            weightedAverage = 0;
        }
        return weightedAverage;
    } else if (weatherDataSelection == 'precipitation') {
        return _.sumBy(degreeDays, (degreeDay: DetailDegreeDay) => {
            if (degreeDay.precipitation !== null && degreeDay.precipitation !== undefined && isNaN(degreeDay.precipitation) == false) {
                return degreeDay.precipitation;
            }
            return 0;
        });
    }
}

export function getMinutesBetweenDates(firstDate: Date, secondDate: Date): number {
    let diffMilliseconds = Math.abs(firstDate.getTime() - secondDate.getTime());
    let diffMinutes: number = new ConvertValue(diffMilliseconds, 'ms', 'min').convertedValue;
    return diffMinutes;
}


export function getWeatherSearchFromFacility(facility: IdbFacility): string {
    if (facility.city && facility.state) {
        return facility.city + ', ' + facility.state
    } else if (facility.city && facility.country) {
        return facility.city + ', ' + facility.country
    } else if (facility.state && facility.country) {
        return facility.state + ', ' + facility.country;
    } else if (facility.zip) {
        return facility.zip;
    }
}

export function convertConsumptionRate(meter: IdbUtilityMeter, unitCost: number, finalUnit: string, analysisCategory: string): number {

    if (unitCost == 0) return 0;

    if (analysisCategory == 'water' || meter.source == 'Electricity') {
        const factor = getConversionFactor(finalUnit, meter.startingUnit);
        return unitCost * factor;
    }

    if (meter.source == 'Natural Gas' || meter.source == 'Other Fuels' || meter.source == 'Other Energy') {
        if (getIsEnergyUnit(meter.startingUnit) && !(meter.source == 'Other Fuels' && meter.scope == 2)) {
            const factor = getConversionFactor(finalUnit, meter.startingUnit);
            return unitCost * factor;
        }

        const heatCapacity = meter.heatCapacity;
        if (!heatCapacity || isNaN(heatCapacity)) return 0;
        const perEnergyUnit = unitCost / heatCapacity;
        const collectionUnit = (meter.source == 'Other Fuels' && meter.scope == 2) ? meter.vehicleCollectionUnit : meter.energyUnit;
        const factor = getConversionFactor(finalUnit, collectionUnit);
        return perEnergyUnit * factor;
    }

    return 0;
}

function getConversionFactor(finalUnit: string, startingUnit: string): number {
    const factor = new ConvertValue(1, finalUnit, startingUnit).convertedValue;
    return (factor !== undefined && !isNaN(factor) && factor > 0) ? factor : 0;
}


export type EnergyUseIcons = 'fa-plug-circle-bolt' | 'fa-fire-flame-curved' | 'fa-gas-pump' | 'fa-box';
export function getEnergyUseSourceIcons(equipment: IdbFacilityEnergyUseEquipment): Array<EnergyUseIcons> {
    let icons: Array<EnergyUseIcons> = [];
    if (!equipment || !equipment.utilityData || equipment.utilityData.length === 0) {
        return ['fa-box'];
    } else {
        equipment.utilityData.forEach(utility => {
            switch (utility.energySource) {
                case "Electricity":
                    if (!icons.includes('fa-plug-circle-bolt')) {
                        icons.push('fa-plug-circle-bolt');
                    }
                    break;
                case "Natural Gas":
                    if (!icons.includes('fa-fire-flame-curved')) {
                        icons.push('fa-fire-flame-curved');
                    }
                    break;
                case "Other Fuels":
                    if (!icons.includes('fa-gas-pump')) {
                        icons.push('fa-gas-pump');
                    }
                    break;
            }
        });
    }
    if (icons.length === 0) {
        icons.push('fa-box');
    }
    return icons;
}

export function getYearsArray(startYear: number, endYear: number): number[] {
    const years: number[] = [];
    for (let year = startYear; year <= endYear; year++) {
        years.push(year);
    }
    return years;
}

export function getMeterCollectionUnit(meter: IdbUtilityMeter): string {
  return (meter.source === 'Other Fuels' && meter.scope === 2)
    ? meter.vehicleCollectionUnit
    : meter.startingUnit;
}

export function getGroupUnit(groupMeters: IdbUtilityMeter[], analysisItem: IdbAnalysisItem): string {
    let unit: string = '';

    if (groupMeters.length > 1) {
        let mobileMeters = groupMeters.filter(meter => (meter.source == 'Other Fuels' && meter.scope == 2));
        if (mobileMeters.length == 0) {
            let isSameUnit = groupMeters.every(meter => meter.startingUnit == groupMeters[0].startingUnit);
            if (isSameUnit) {
                unit = groupMeters[0].startingUnit;
            }
            else {
                if (analysisItem?.analysisCategory == 'energy') {
                    unit = analysisItem.energyUnit;
                }
                else if (analysisItem?.analysisCategory == 'water') {
                    unit = analysisItem.waterUnit;
                }
            }
        }
        else if (mobileMeters.length == groupMeters.length) {
            let isSameUnit = mobileMeters.every(meter => meter.vehicleCollectionUnit == mobileMeters[0].vehicleCollectionUnit);
            if (isSameUnit) {
                unit = mobileMeters[0].vehicleCollectionUnit;
            }
            else {
                unit = analysisItem?.energyUnit;
            }
        }
        else if (mobileMeters.length > 0 && mobileMeters.length < groupMeters.length) {
            let nonMobileMeters = groupMeters.filter(meter => !(meter.source == 'Other Fuels' && meter.scope == 2));
            let isSameUnit = nonMobileMeters.every(meter => meter.startingUnit == nonMobileMeters[0].startingUnit);
            if (isSameUnit) {
                const nonMobileUnit = nonMobileMeters[0].startingUnit;
                const isMobileUnitSame = mobileMeters.every(meter => meter.vehicleCollectionUnit == nonMobileUnit);
                if (isMobileUnitSame) {
                    unit = nonMobileUnit;
                }
                else {
                    unit = analysisItem?.energyUnit;
                }
            }
            else {
                unit = analysisItem?.energyUnit;
            }
        }
    }
    else if (groupMeters.length == 1) {
        unit = getMeterCollectionUnit(groupMeters[0]);
    }
    return unit;
}
