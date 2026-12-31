import { ConvertValue } from "../conversions/convertValue";
import { EmissionsRate, EmissionsResults, SubregionEmissions } from "@data/models/eGridEmissions";
import _ from 'lodash';
import { MeterPhase, MeterSource } from "@data/models/constantsAndTypes";
import { FuelTypeOption } from "@shared/fuel-options/fuelTypeOption";
import { getFuelTypeOptions, getMobileFuelTypes } from "@shared/fuel-options/getFuelTypeOptions";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData";
import { IdbCustomFuel } from "@data/models/idbModels/customFuel";
import { GlobalWarmingPotential, GlobalWarmingPotentials } from "@data/models/globalWarmingPotentials";
import { AssessmentReportVersion } from "@data/models/idbModels/account";
import { IdbCustomGWP } from "@data/models/idbModels/customGWP";

export function getEmissions(meter: IdbUtilityMeter,
    energyUse: number,
    energyUnit: string,
    year: number,
    energyIsSource: boolean,
    facilities: Array<IdbFacility>,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    totalVolume: number,
    vehicleCollectionUnit: string,
    vehicleDistanceUnit: string,
    hhvOrFuelEfficiency: number,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>): EmissionsResults {
    let isCompressedAir: boolean = (meter.source == 'Other Energy' && meter.fuel == 'Purchased Compressed Air');

    let CH4_Multiplier: number = 25;
    let N2O_Multiplier: number = 298;
    if (assessmentReportVersion == 'AR5') {
        CH4_Multiplier = 30;
        N2O_Multiplier = 265;
    } else if (assessmentReportVersion == 'AR6') {
        CH4_Multiplier = 29.8;
        N2O_Multiplier = 273;
    }


    let locationElectricityEmissions: number = 0;
    let marketElectricityEmissions: number = 0
    let RECs: number = 0;
    let excessRECs: number = 0;
    let excessRECsEmissions: number = 0;
    let mobileBiogenicEmissions: number = 0;
    let mobileCarbonEmissions: number = 0;
    let mobileOtherEmissions: number = 0;
    let mobileTotalEmissions: number = 0;
    let fugitiveEmissions: number = 0;
    let processEmissions: number = 0;
    let stationaryEmissions: number = 0;
    let scope2Other: number = 0;
    let stationaryBiogenicEmmissions: number = 0;
    let stationaryCarbonEmissions: number = 0;
    let stationaryOtherEmissions: number = 0;

    if (meter.source == 'Electricity' || isCompressedAir) {
        if (energyIsSource && meter.siteToSource != 0) {
            energyUse = energyUse / meter.siteToSource;
        }
        let convertedEnergyUse: number = new ConvertValue(energyUse, energyUnit, 'kWh').convertedValue;
        let facility: IdbFacility = facilities.find(facility => { return facility.guid == meter.facilityId });
        let emissionsRates: { marketRate: EmissionsRate, locationRate: EmissionsRate, directEmissionsRate: boolean } = getEmissionsRate(facility.eGridSubregion, year, co2Emissions);
        if (!isCompressedAir) {
            if (meter.includeInEnergy) {
                locationElectricityEmissions = calculateTotalEmissions(convertedEnergyUse, emissionsRates.locationRate, CH4_Multiplier, N2O_Multiplier, meter.locationGHGMultiplier, emissionsRates.directEmissionsRate) / 1000;
                marketElectricityEmissions = calculateTotalEmissions(convertedEnergyUse, emissionsRates.marketRate, CH4_Multiplier, N2O_Multiplier, meter.marketGHGMultiplier, emissionsRates.directEmissionsRate) / 1000;
            } else {
                marketElectricityEmissions = 0;
                locationElectricityEmissions = 0;
            }
        } else {
            //Purchased Compressed Air
            marketElectricityEmissions = 0;
            locationElectricityEmissions = 0;
            scope2Other = calculateTotalEmissions(convertedEnergyUse, emissionsRates.locationRate, CH4_Multiplier, N2O_Multiplier, meter.locationGHGMultiplier, emissionsRates.directEmissionsRate) / 1000;
        }

        RECs = convertedEnergyUse * meter.recsMultiplier;
        let emissionsEnergyUse: number = convertedEnergyUse;
        if (meter.includeInEnergy == false) {
            emissionsEnergyUse = 0;
        }

        if (RECs - emissionsEnergyUse <= 0) {
            excessRECs = 0;
        } else {
            excessRECs = RECs;
        }
        // excessRECsEmissions = excessRECs * marketEmissionsOutputRate;
        excessRECsEmissions = calculateTotalEmissions(excessRECs, emissionsRates.marketRate, CH4_Multiplier, N2O_Multiplier, 1, emissionsRates.directEmissionsRate);
        excessRECs = new ConvertValue(excessRECs, 'kWh', 'MWh').convertedValue;
        RECs = new ConvertValue(RECs, 'kWh', 'MWh').convertedValue;
        excessRECsEmissions = excessRECsEmissions / 1000;
        marketElectricityEmissions = marketElectricityEmissions - excessRECsEmissions;
    }

    //NG or non mobile
    if (meter.source == 'Natural Gas' || (meter.source == 'Other Fuels' && meter.scope != 2)) {
        if (energyIsSource && meter.siteToSource != 0) {
            energyUse = energyUse / meter.siteToSource;
        }
        //non-electricity emissions rates are in MMBtu
        let convertedEnergyUse: number = new ConvertValue(energyUse, energyUnit, 'MMBtu').convertedValue;
        let fuelOutputRate: {
            CO2: number,
            CH4: number,
            N2O: number,
            outputRate: number,
            isBiogenic: boolean,
            directEmissionsOutputRate: boolean
        } = getFuelEmissionsOutputRate(meter.source, meter.fuel, meter.phase, customFuels, meter.scope, meter.vehicleCategory, meter.vehicleType);
        if (fuelOutputRate.directEmissionsOutputRate) {
            stationaryCarbonEmissions = (convertedEnergyUse * fuelOutputRate.outputRate) / 1000;
            stationaryEmissions = stationaryCarbonEmissions;
            stationaryBiogenicEmmissions = 0;
            stationaryOtherEmissions = 0;
        } else {
            //emissions calculated in kg CO2e using emissions factors, converted to tonne CO2e
            if (fuelOutputRate.isBiogenic) {
                stationaryBiogenicEmmissions = convertedEnergyUse * fuelOutputRate.CO2;
                stationaryCarbonEmissions = 0;
            } else {
                stationaryCarbonEmissions = (convertedEnergyUse * fuelOutputRate.CO2) / 1000;
                stationaryBiogenicEmmissions = 0;
            }
            //stationary other
            let totalCH4 = convertedEnergyUse * CH4_Multiplier * fuelOutputRate.CH4;
            let totalN2O = convertedEnergyUse * N2O_Multiplier * fuelOutputRate.N2O;
            stationaryOtherEmissions = ((totalCH4 + totalN2O) / 1000) / 1000;
            stationaryEmissions = (stationaryCarbonEmissions + stationaryOtherEmissions);
        }

    } else if (meter.source == 'Other Fuels' && meter.scope == 2) {
        //Mobile emissions
        let fuelOptions: Array<FuelTypeOption> = getMobileFuelTypes(meter.vehicleCategory, meter.vehicleType, customFuels);
        let meterFuel: FuelTypeOption = fuelOptions.find(option => {
            return option.value == meter.vehicleFuel
        });
        if (meterFuel) {
            //not On Road Vehicle or On Road Calcuatated by consumption
            if (meter.vehicleCategory != 2 || meter.vehicleCollectionType == 1) {
                //TOTAL VOLUME IS IN gal
                if (vehicleCollectionUnit != 'gal') {
                    //convert to gal
                    totalVolume = new ConvertValue(totalVolume, vehicleCollectionUnit, 'gal').convertedValue;
                }
                if (meterFuel.isBiofuel) {
                    mobileBiogenicEmissions = totalVolume * meterFuel.CO2;
                    mobileCarbonEmissions = 0;
                } else {
                    mobileCarbonEmissions = (totalVolume * meterFuel.CO2) / 1000;
                    mobileBiogenicEmissions = 0;
                }
                if (meter.vehicleCategory == 2) {
                    let miles = (totalVolume * hhvOrFuelEfficiency);
                    let totalCH4 = miles * CH4_Multiplier * meterFuel.CH4;
                    let totalN2O = miles * N2O_Multiplier * meterFuel.N2O;
                    mobileOtherEmissions = ((totalCH4 + totalN2O) / 1000) / 1000;
                } else {
                    let totalCH4 = ((CH4_Multiplier * totalVolume * meterFuel.CH4) / 1000) / 1000;
                    let totalN2O = ((N2O_Multiplier * totalVolume * meterFuel.N2O) / 1000) / 1000;
                    mobileOtherEmissions = ((totalCH4 + totalN2O) / 1000) / 1000;
                }
                mobileTotalEmissions = mobileOtherEmissions + mobileCarbonEmissions;
            } else {
                //TOTAL VOLUME IS IN MILES
                if (vehicleDistanceUnit != 'mi') {
                    //convert to miles
                    totalVolume = new ConvertValue(totalVolume, vehicleDistanceUnit, 'mi').convertedValue;
                }
                //On Road calculated by mile
                if (meterFuel.isBiofuel) {
                    mobileBiogenicEmissions = (totalVolume * (1 / hhvOrFuelEfficiency) * meterFuel.CO2) / 1000;
                    mobileCarbonEmissions = 0;
                } else {
                    mobileCarbonEmissions = (totalVolume * (1 / hhvOrFuelEfficiency) * meterFuel.CO2) / 1000;
                    mobileBiogenicEmissions = 0;
                }
                let totalCH4 = ((CH4_Multiplier * totalVolume * meterFuel.CH4) / 1000) / 1000;
                let totalN2O = ((N2O_Multiplier * totalVolume * meterFuel.N2O) / 1000) / 1000;
                mobileOtherEmissions = (totalCH4 + totalN2O);
                mobileTotalEmissions = mobileOtherEmissions + mobileCarbonEmissions;
            }
        }
    } else if (meter.source == 'Other') {
        let gwps: Array<GlobalWarmingPotential> = customGWPs.map(customGWP => {
            return { ...customGWP };
        });
        let globalWarmingPotentialOptions: Array<GlobalWarmingPotential> = GlobalWarmingPotentials.map(gwpOption => { return { ...gwpOption } }).concat(gwps);
        let globalWarmingPotential: number = getGlobalWarmingPotential(meter.globalWarmingPotentialOption, assessmentReportVersion, meter.startingUnit, globalWarmingPotentialOptions);
        // The GWP requires mass. An incompatible unit provides no emissions contribution.
        if (globalWarmingPotential !== 0) {
            const emissions = totalVolume * globalWarmingPotential / 1000;
            if (meter.scope == 5) {
                fugitiveEmissions = emissions;
            } else if (meter.scope == 6) {
                processEmissions = emissions;
            }
        }
    } else if (meter.source == 'Other Energy') {
        let convertedEnergyUse: number = new ConvertValue(energyUse, energyUnit, 'MMBtu').convertedValue;
        let outputRate: number = getFuelEmissionsOutputRate(meter.source, meter.fuel, meter.phase, customFuels, meter.scope, meter.vehicleCategory, meter.vehicleType).outputRate;
        //emissions calculated in kg CO2e using emissions factors, converted to tonne CO2e
        scope2Other = (convertedEnergyUse * outputRate) / 1000;
    }
    let totalScope1Emissions: number = mobileTotalEmissions + fugitiveEmissions + processEmissions + stationaryEmissions;

    let scope2LocationEmissions: number = locationElectricityEmissions + scope2Other;
    let scope2MarketEmissions: number = marketElectricityEmissions + scope2Other;


    return {
        RECs: RECs,
        marketElectricityEmissions: marketElectricityEmissions,
        locationElectricityEmissions: locationElectricityEmissions,
        scope2LocationEmissions: scope2LocationEmissions,
        scope2MarketEmissions: scope2MarketEmissions,
        excessRECs: excessRECs,
        excessRECsEmissions: excessRECsEmissions,
        mobileBiogenicEmissions: mobileBiogenicEmissions,
        mobileCarbonEmissions: mobileCarbonEmissions,
        mobileOtherEmissions: mobileOtherEmissions,
        mobileTotalEmissions: mobileTotalEmissions,
        fugitiveEmissions: fugitiveEmissions,
        processEmissions: processEmissions,
        totalWithLocationEmissions: totalScope1Emissions + scope2LocationEmissions,
        totalWithMarketEmissions: totalScope1Emissions + scope2MarketEmissions,
        otherScope2Emissions: scope2Other,
        totalScope1Emissions: totalScope1Emissions,
        stationaryEmissions: stationaryEmissions,
        stationaryBiogenicEmmissions: stationaryBiogenicEmmissions,
        totalBiogenicEmissions: stationaryBiogenicEmmissions + mobileBiogenicEmissions,
        stationaryCarbonEmissions: stationaryCarbonEmissions,
        stationaryOtherEmissions: stationaryOtherEmissions
    };
}


export function getEmissionsRate(subregion: string, year: number, co2Emissions: Array<SubregionEmissions>): { marketRate: EmissionsRate, locationRate: EmissionsRate, directEmissionsRate: boolean } {
    if (co2Emissions) {
        let subregionEmissions: SubregionEmissions = co2Emissions.find(emissions => { return emissions.subregion == subregion });
        if (subregionEmissions) {
            let marketRate: EmissionsRate = { CO2: 0, N2O: 0, CH4: 0, year: year };
            let locationRate: EmissionsRate = { CO2: 0, N2O: 0, CH4: 0, year: year };
            let directEmissionsRate: boolean = subregionEmissions.directEmissionsRate;
            if (subregionEmissions.locationEmissionRates.length != 0) {
                let closestYearRate: EmissionsRate = _.minBy(subregionEmissions.locationEmissionRates, (emissionRate: EmissionsRate) => {
                    return Math.abs(emissionRate.year - year);
                });
                locationRate = closestYearRate;
            }
            if (subregionEmissions.residualEmissionRates.length != 0) {
                let closestYearRate: EmissionsRate = _.minBy(subregionEmissions.residualEmissionRates, (emissionRate: EmissionsRate) => {
                    return Math.abs(emissionRate.year - year);
                });
                marketRate = closestYearRate;
            }
            return { marketRate: marketRate, locationRate: locationRate, directEmissionsRate: directEmissionsRate };
        }
    }
    return { marketRate: { CO2: 0, N2O: 0, CH4: 0, year: year }, locationRate: { CO2: 0, N2O: 0, CH4: 0, year: year }, directEmissionsRate: false };
}

export function getFuelEmissionsOutputRate(source: MeterSource, fuel: string, phase: MeterPhase, customFuels: Array<IdbCustomFuel>, scope: number, vehicleCategory: number, vehicleType: number): {
    CO2: number,
    CH4: number,
    N2O: number,
    outputRate: number,
    isBiogenic: boolean,
    directEmissionsOutputRate: boolean
} {
    //emissions rates in kg/MMBtu
    let emissionsRate: number;
    let CO2: number = 0;
    let CH4: number = 0
    let N2O: number = 0;
    let isBiogenic: boolean = false;
    let directEmissionsOutputRate: boolean = false;
    if (source == 'Natural Gas') {
        emissionsRate = 53.1148;
        CO2 = 53.06;
        CH4 = 1;
        N2O = .1;

    } else if (source == 'Other Fuels' || source == 'Other Energy') {
        let fuelTypeOptions: Array<FuelTypeOption> = getFuelTypeOptions(source, phase, customFuels, scope, vehicleCategory, vehicleType);
        let selectedFuel: FuelTypeOption = fuelTypeOptions.find(option => { return option.value == fuel })
        if (selectedFuel) {
            emissionsRate = selectedFuel.emissionsOutputRate;
            CO2 = selectedFuel.CO2;
            CH4 = selectedFuel.CH4;
            N2O = selectedFuel.N2O;
            isBiogenic = selectedFuel.isBiofuel;
            directEmissionsOutputRate = selectedFuel.directEmissionsRate;
        }
    }
    return {
        outputRate: emissionsRate,
        isBiogenic: isBiogenic,
        N2O: N2O,
        CH4: CH4,
        CO2: CO2,
        directEmissionsOutputRate: directEmissionsOutputRate
    };
}


export function getZeroEmissionsResults(): EmissionsResults {
    return {
        RECs: 0,
        locationElectricityEmissions: 0,
        marketElectricityEmissions: 0,
        otherScope2Emissions: 0,
        scope2LocationEmissions: 0,
        scope2MarketEmissions: 0,
        excessRECs: 0,
        excessRECsEmissions: 0,
        mobileCarbonEmissions: 0,
        mobileBiogenicEmissions: 0,
        mobileOtherEmissions: 0,
        mobileTotalEmissions: 0,
        fugitiveEmissions: 0,
        processEmissions: 0,
        stationaryEmissions: 0,
        totalScope1Emissions: 0,
        totalWithMarketEmissions: 0,
        totalWithLocationEmissions: 0,
        totalBiogenicEmissions: 0,
        stationaryBiogenicEmmissions: 0,
        stationaryCarbonEmissions: 0,
        stationaryOtherEmissions: 0
    }
}


export function combineEmissionsResults(results: Array<EmissionsResults>): EmissionsResults {
    return {
        RECs: _.sumBy(results, (result: EmissionsResults) => { return result.RECs }),
        locationElectricityEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.locationElectricityEmissions }),
        marketElectricityEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.marketElectricityEmissions }),
        otherScope2Emissions: _.sumBy(results, (result: EmissionsResults) => { return result.otherScope2Emissions }),
        scope2LocationEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.scope2LocationEmissions }),
        scope2MarketEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.scope2MarketEmissions }),
        excessRECs: _.sumBy(results, (result: EmissionsResults) => { return result.excessRECs }),
        excessRECsEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.excessRECsEmissions }),
        mobileCarbonEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.mobileCarbonEmissions }),
        mobileBiogenicEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.mobileBiogenicEmissions }),
        mobileOtherEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.mobileOtherEmissions }),
        mobileTotalEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.mobileTotalEmissions }),
        fugitiveEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.fugitiveEmissions }),
        processEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.processEmissions }),
        stationaryEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.stationaryEmissions }),
        totalScope1Emissions: _.sumBy(results, (result: EmissionsResults) => { return result.totalScope1Emissions }),
        totalWithMarketEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.totalWithMarketEmissions }),
        totalWithLocationEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.totalWithLocationEmissions }),
        stationaryBiogenicEmmissions: _.sumBy(results, (result: EmissionsResults) => { return result.stationaryBiogenicEmmissions }),
        totalBiogenicEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.totalBiogenicEmissions }),
        stationaryCarbonEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.stationaryCarbonEmissions }),
        stationaryOtherEmissions: _.sumBy(results, (result: EmissionsResults) => { return result.stationaryOtherEmissions })
    }
}

export function setUtilityDataEmissionsValues(utilityData: IdbUtilityMeterData, emissionsResults: EmissionsResults): IdbUtilityMeterData {
    utilityData.RECs = emissionsResults.RECs;
    utilityData.locationElectricityEmissions = emissionsResults.locationElectricityEmissions;
    utilityData.marketElectricityEmissions = emissionsResults.marketElectricityEmissions;
    utilityData.otherScope2Emissions = emissionsResults.otherScope2Emissions;
    utilityData.scope2LocationEmissions = emissionsResults.scope2LocationEmissions;
    utilityData.scope2MarketEmissions = emissionsResults.scope2MarketEmissions;
    utilityData.excessRECs = emissionsResults.excessRECs;
    utilityData.excessRECsEmissions = emissionsResults.excessRECsEmissions;
    utilityData.mobileCarbonEmissions = emissionsResults.mobileCarbonEmissions;
    utilityData.mobileBiogenicEmissions = emissionsResults.mobileBiogenicEmissions;
    utilityData.mobileOtherEmissions = emissionsResults.mobileOtherEmissions;
    utilityData.mobileTotalEmissions = emissionsResults.mobileTotalEmissions;
    utilityData.fugitiveEmissions = emissionsResults.fugitiveEmissions;
    utilityData.processEmissions = emissionsResults.processEmissions;
    utilityData.stationaryEmissions = emissionsResults.stationaryEmissions;
    utilityData.totalScope1Emissions = emissionsResults.totalScope1Emissions;
    utilityData.totalWithMarketEmissions = emissionsResults.totalWithMarketEmissions;
    utilityData.totalWithLocationEmissions = emissionsResults.totalWithLocationEmissions;
    utilityData.totalBiogenicEmissions = emissionsResults.totalBiogenicEmissions;
    utilityData.stationaryBiogenicEmmissions = emissionsResults.stationaryBiogenicEmmissions;
    utilityData.stationaryCarbonEmissions = emissionsResults.stationaryCarbonEmissions;
    utilityData.stationaryOtherEmissions = emissionsResults.stationaryOtherEmissions;
    return utilityData;
}

export function calculateTotalEmissions(energyUse: number, emissionsRate: EmissionsRate, CH4_Multiplier: number, N2O_Multiplier: number, ghgMultiplier: number = 1, directEmissionsRate: boolean): number {
    if (!directEmissionsRate) {
        let _co2Emissions: number = (energyUse * emissionsRate.CO2) / 1000;
        //stationary other
        let totalCH4 = (energyUse * CH4_Multiplier * emissionsRate.CH4) / 1000000;
        let totalN2O = (energyUse * N2O_Multiplier * emissionsRate.N2O) / 1000000;
        let total = (_co2Emissions + totalCH4 + totalN2O) * ghgMultiplier;
        return total;
    } else {
        let totalEmissions: number = (energyUse * emissionsRate.co2Emissions * ghgMultiplier) / 1000
        return totalEmissions;
    }
}


export function getGlobalWarmingPotential(globalWarmingPotentialOption: number,
    assessmentReportVersion: AssessmentReportVersion,
    startingUnit: string,
    globalWarmingPotentials: Array<GlobalWarmingPotential>): number {
    let gwpValue: GlobalWarmingPotential = globalWarmingPotentials.find(gwp => { return gwp.value == globalWarmingPotentialOption; });
    if (gwpValue) {
        let globalWarmingPotential: number = gwpValue.gwp_ar4;
        if (assessmentReportVersion == 'AR5') {
            globalWarmingPotential = gwpValue.gwp_ar5;
        } else if (assessmentReportVersion == 'AR6') {
            globalWarmingPotential = gwpValue.gwp_ar6;
        }
        const massConversion = new ConvertValue(1, 'kg', startingUnit);
        if (massConversion.hasError || !Number.isFinite(massConversion.convertedValue) || massConversion.convertedValue <= 0) return 0;
        return globalWarmingPotential / massConversion.convertedValue;
    } else {
        return 0;
    }
}
