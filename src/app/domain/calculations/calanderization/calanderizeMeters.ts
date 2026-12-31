import { CalanderizationOptions, CalanderizedMeter, MonthlyData } from "@data/models/calanderization";
import { getIsEnergyUnit, meterHasEnergyUse } from "@shared/sharedHelperFunctions";
import _ from 'lodash';
import { getFiscalYear } from "../shared-calculations/calanderizationFunctions";
import { Months } from "@shared/form-data/months";
import { backwardBillDaysInMonth, backwardCalendarMonths, daysBetweenDates, getConsumptionUnit, getCurrentMonthsReadings, getMonthsArray, getUnitFromMeter } from "./calanderizationHelpers";
import { convertMeterData } from "../conversions/convertMeterData";
import { ConvertValue } from "../conversions/convertValue";
import { EmissionsResults, SubregionEmissions } from "@data/models/eGridEmissions";
import { combineEmissionsResults, getEmissions, getZeroEmissionsResults } from "../emissions-calculations/emissions";
import { AssessmentReportVersion, IdbAccount } from "@data/models/idbModels/account";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData";
import { IdbCustomFuel } from "@data/models/idbModels/customFuel";
import { IdbCustomGWP } from "@data/models/idbModels/customGWP";
import { getDateFromMeterData } from "@shared/dateHelperFunctions";


export function getCalanderizedMeterData(meters: Array<IdbUtilityMeter>, allMeterData: Array<IdbUtilityMeterData>, accountOrFacility: IdbAccount | IdbFacility, monthDisplayShort: boolean, calanderizationOptions: CalanderizationOptions,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>): Array<CalanderizedMeter> {
    let calanderizedMeterData: Array<CalanderizedMeter> = new Array();
    meters.forEach(meter => {
        let energyIsSource: boolean = accountOrFacility.energyIsSource;
        let meterData: Array<IdbUtilityMeterData> = allMeterData.filter(meterData => { return meterData.meterId == meter.guid });
        const neededUnits = calanderizationOptions?.neededUnits;
        const otherEnergyInput = meter.source === 'Other' && meterHasEnergyUse(meter);
        const otherEnergyUnit = otherEnergyInput && neededUnits && new ConvertValue(undefined, undefined, undefined).getUnit(neededUnits)?.measure === 'energy'
            ? neededUnits : undefined;
        const calendarizedEnergyUnit = otherEnergyUnit ?? getConsumptionUnit(meter, accountOrFacility);
        if (calanderizationOptions) {
            energyIsSource = calanderizationOptions.energyIsSource;
        }
        // Conversion and bill allocation can turn missing amounts into a numeric zero.
        const water = meter.source === 'Water Intake' || meter.source === 'Water Discharge';
        const coverageField = water ? 'totalVolume' : 'totalEnergyUse';
        const monthAsEntered = !meter.meterReadingDataApplication || meter.meterReadingDataApplication === 'fullMonth';
        const compatibleUnit = otherEnergyInput || !monthAsEntered || !meterData.length || hasMonthlyReadingUnit(meter, accountOrFacility, neededUnits, water);
        const convertedMeterData = convertMeterData(meter, meterData, accountOrFacility, energyIsSource, neededUnits);
        const dateKey = (reading: IdbUtilityMeterData, date?: Date) => otherEnergyInput
            ? [reading.year, reading.month, reading.day].join('-')
            : (date ?? getDateFromMeterData(reading)).getTime();
        const dateCounts = _.countBy(meterData, reading => dateKey(reading));
        const validReadings = new Set<string>();
        for (const [index, reading] of meterData.entries()) {
            const amount = reading[coverageField];
            const date = getDateFromMeterData(reading);
            const converted = convertedMeterData[index];
            const convertedEnergyMissing = otherEnergyInput && converted.totalEnergyUse === undefined;
            const invalidDate = (monthAsEntered || otherEnergyInput) && !matchesRecordedBillDate(reading, date);
            if (!compatibleUnit || convertedEnergyMissing || invalidDate || !Number.isFinite(amount)
                || !meter.canBeNegative && amount < 0 || dateCounts[dateKey(reading, date)] !== 1) {
                // Keep rejected Other energy out of numeric totals and preserve the bill amount for cost allocation.
                if (otherEnergyInput) converted.totalEnergyUse = 0;
                continue;
            }
            validReadings.add(reading.guid);
        }

        let calanderizedMeter: Array<MonthlyData> = calanderizeMeterData(meter, convertedMeterData, energyIsSource, calendarizedEnergyUnit, monthDisplayShort, accountOrFacility, co2Emissions, customFuels, facilities, assessmentReportVersion, customGWPs, validReadings);
        let showConsumption: boolean;
        if (meter.source != 'Electricity') {
            showConsumption = calanderizedMeter.find(cMeter => { return cMeter.energyConsumption != cMeter.energyUse }) != undefined;
        }
        const consumptionUnit = otherEnergyUnit && meter.scope !== 2 ? otherEnergyUnit : getUnitFromMeter(meter, accountOrFacility);
        let showProcessEmissions: boolean = false;
        let showFugitiveEmissions: boolean = false;
        let showMobileEmissions: boolean = false;


        let showElectricalEmissions: boolean = false;
        let showOtherScope2Emissions: boolean = false;
        let showStationaryEmissions: boolean = false;

        if (meter.source == "Electricity") {
            showElectricalEmissions = true;
        } else if (meter.source == 'Natural Gas') {
            showStationaryEmissions = true;
        } else if (meter.source == 'Other Fuels') {
            if (meter.scope == 2) {
                showMobileEmissions = true;
            } else {
                showStationaryEmissions = true;
            }
        } else if (meter.source == 'Other') {
            if (meter.scope == 5) {
                showFugitiveEmissions = true;
            } else if (meter.scope == 6) {
                showProcessEmissions = true;
            }
        }

        calanderizedMeterData.push({
            consumptionUnit: consumptionUnit,
            meter: meter,
            monthlyData: calanderizedMeter,
            showConsumption: showConsumption,
            showEnergyUse: meterHasEnergyUse(meter),
            energyUnit: calendarizedEnergyUnit,
            showStationaryEmissions: showStationaryEmissions,
            showElectricalEmissions: showElectricalEmissions,
            showOtherScope2Emissions: showOtherScope2Emissions,
            showFugitiveEmissions: showFugitiveEmissions,
            showMobileEmissions: showMobileEmissions,
            showProcessEmissions: showProcessEmissions,
            energyIsSource: energyIsSource
        });
    });
    return calanderizedMeterData;
}

function matchesRecordedBillDate(reading: IdbUtilityMeterData, date: Date): boolean {
    return date.getFullYear() === reading.year && date.getMonth() + 1 === reading.month && date.getDate() === reading.day;
}

function hasMonthlyReadingUnit(meter: IdbUtilityMeter, owner: IdbAccount | IdbFacility, neededUnit: string | undefined, water: boolean): boolean {
    if (!water && !meterHasEnergyUse(meter)) return true;
    const from = water ? meter.startingUnit : meter.energyUnit;
    const to = water
        ? (neededUnit && !getIsEnergyUnit(neededUnit) ? neededUnit : owner.volumeLiquidUnit)
        : neededUnit || owner.energyUnit;
    const conversion = new ConvertValue(1, from, to);
    return !conversion.hasError && conversion.destination?.measure === (water ? 'volume' : 'energy') && Number.isFinite(conversion.convertedValue);
}

function calanderizeMeterData(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>, energyIsSource: boolean, calanderizedEnergyUnit: string, monthDisplayShort: boolean, accountOrFacility: IdbAccount | IdbFacility,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>,
    validReadings: ReadonlySet<string>): Array<MonthlyData> {

    meterData = meterData.map(data => {
        if (isNaN(data.totalCost) == true) {
            data.totalCost = 0;
        }
        return data;
    });

    if (meter.meterReadingDataApplication == 'fullMonth' || !meter.meterReadingDataApplication) {
        //used as default
        return calanderizeMeterDataFullMonth(meter, meterData, energyIsSource, monthDisplayShort, accountOrFacility, co2Emissions, customFuels, facilities, calanderizedEnergyUnit, assessmentReportVersion, customGWPs, validReadings);
    } else if (meter.meterReadingDataApplication == 'backward') {
        return calanderizeMeterDataBackwards(meter, meterData, energyIsSource, monthDisplayShort, accountOrFacility, co2Emissions, customFuels, facilities, calanderizedEnergyUnit, assessmentReportVersion, customGWPs, validReadings);
    } else if (meter.meterReadingDataApplication == 'fullYear') {
        return calanderizeFullYear(meter, meterData, energyIsSource, monthDisplayShort, accountOrFacility, co2Emissions, customFuels, facilities, calanderizedEnergyUnit, assessmentReportVersion, customGWPs, validReadings);
    }
}


//calanderize backwards
function calanderizeMeterDataBackwards(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>, energyIsSource: boolean, monthDisplayShort: boolean, accountOrFacility: IdbAccount | IdbFacility,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    energyUnit: string,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>,
    validReadings: ReadonlySet<string>): Array<MonthlyData> {
    let calanderizeData: Array<MonthlyData> = new Array();
    if (meterData.length > 3) {
        const otherEnergyInput = meter.source === 'Other' && meterHasEnergyUse(meter);
        // The threshold counts saved bills. Only real civil dates can define Other's allocation boundaries.
        const allocationReadings = otherEnergyInput
            ? meterData.filter(reading => matchesRecordedBillDate(reading, getDateFromMeterData(reading)))
            : meterData;
        for (const { year, month, previous, current: currentMonthsReadings, next: nextMonthsReading } of backwardCalendarMonths(allocationReadings)) {
            let previousMonthReading = previous;


            let totals: {
                totalConsumption: number,
                totalEnergyUse: number,
                totalCost: number,
                totalEmissions: EmissionsResults
            } = {
                totalConsumption: 0,
                totalEnergyUse: 0,
                totalCost: 0,
                totalEmissions: getZeroEmissionsResults()
            }

            let hasMeterData = false;
            if (nextMonthsReading) {
                if (currentMonthsReadings.length == 1) {
                    //1. current month has 1 bill
                    let currentMonthReading: IdbUtilityMeterData = currentMonthsReadings[0];
                    const billPeriod = getBillPeriodTotal(previousMonthReading, currentMonthReading, nextMonthsReading, meter, energyIsSource, co2Emissions, customFuels, facilities, energyUnit, assessmentReportVersion, customGWPs, validReadings);
                    totals = billPeriod;
                    hasMeterData = billPeriod.hasMeterData;
                } else if (currentMonthsReadings.length > 1) {
                    //2. current month has multiple bills
                    let readingSummaries: Array<CalanderizedReadingSummary> = new Array();
                    hasMeterData = true;
                    for (let readingIndex = 0; readingIndex < currentMonthsReadings.length; readingIndex++) {
                        let currentMonthReading: IdbUtilityMeterData;
                        let nextReading: IdbUtilityMeterData;
                        if (readingIndex == 0) {
                            currentMonthReading = currentMonthsReadings[readingIndex];
                            nextReading = currentMonthsReadings[readingIndex + 1];
                        } else if (readingIndex == (currentMonthsReadings.length - 1)) {
                            previousMonthReading = currentMonthsReadings[readingIndex - 1];
                            currentMonthReading = currentMonthsReadings[readingIndex];
                            nextReading = nextMonthsReading;
                        } else {
                            previousMonthReading = currentMonthsReadings[readingIndex - 1];
                            currentMonthReading = currentMonthsReadings[readingIndex];
                            nextReading = currentMonthsReadings[readingIndex + 1];
                        }
                        const billPeriod = getBillPeriodTotal(previousMonthReading, currentMonthReading, nextReading, meter, energyIsSource, co2Emissions, customFuels, facilities, energyUnit, assessmentReportVersion, customGWPs, validReadings);
                        readingSummaries = readingSummaries.concat(billPeriod.readingSummaries);
                        hasMeterData = hasMeterData && billPeriod.hasMeterData;
                    }
                    readingSummaries = _.uniqWith(readingSummaries, _.isEqual)
                    let summaryConsumption: number = _.sumBy(readingSummaries, (summary) => { return summary.consumption })
                    let summaryCost: number = _.sumBy(readingSummaries, (summary) => { return summary.cost })
                    let summaryEnergyUse: number = _.sumBy(readingSummaries, (summary) => { return summary.energyUse })
                    totals.totalConsumption += summaryConsumption;
                    totals.totalEnergyUse += summaryEnergyUse;
                    totals.totalCost += summaryCost;
                    let emissionsResults: Array<EmissionsResults> = readingSummaries.flatMap(result => { return result.emissionsResults });
                    totals.totalEmissions = combineEmissionsResults(emissionsResults);
                } else if (currentMonthsReadings.length == 0) {
                    //3. current month has 0 bills
                    //find number of days between next month and previous month
                    let previousBillDate: Date = getDateFromMeterData(previousMonthReading);
                    let nextBillDate: Date = getDateFromMeterData(nextMonthsReading);
                    let daysBetween: number = daysBetweenDates(previousBillDate, nextBillDate);
                    hasMeterData = daysBetween > 0 && validReadings.has(nextMonthsReading.guid);
                    //find per day energy use
                    let energyUsePerDay: number = nextMonthsReading.totalEnergyUse / daysBetween;
                    let energyCostPerDay: number = nextMonthsReading.totalCost / daysBetween;
                    let volumePerDay: number = nextMonthsReading.totalVolume / daysBetween;
                    //find number of days in current month
                    let currentMonthDate1: Date = new Date(year, month);
                    let currentMonthDate2: Date = new Date(year, month + 1);
                    let daysInMonth: number = daysBetweenDates(currentMonthDate1, currentMonthDate2);
                    //multiply per day by number of days in current month
                    let energyUseForMonth: number = energyUsePerDay * daysInMonth;
                    let volumeForMonth: number = volumePerDay * daysInMonth;
                    totals.totalCost = energyCostPerDay * daysInMonth;
                    //energy use
                    if (meterHasEnergyUse(meter)) {
                        totals.totalEnergyUse = energyUseForMonth;
                    }
                    //energy consumption (data input not as energy)
                    let isEnergyUnit: boolean = getIsEnergyUnit(meter.startingUnit);
                    if (!isEnergyUnit) {
                        totals.totalConsumption = volumeForMonth;
                    } else {
                        totals.totalConsumption = energyUseForMonth;
                    }
                    let hhvOrFuelEfficiencyCurrent: number = nextMonthsReading.heatCapacity;
                    if (meter.scope == 2) {
                        //vehicle
                        hhvOrFuelEfficiencyCurrent = nextMonthsReading.vehicleFuelEfficiency;
                    }

                    totals.totalEmissions = getEmissions(meter, totals.totalEnergyUse, energyUnit, year, energyIsSource,
                        facilities,
                        co2Emissions,
                        customFuels,
                        totals.totalConsumption,
                        meter.vehicleCollectionUnit,
                        meter.vehicleDistanceUnit,
                        hhvOrFuelEfficiencyCurrent,
                        assessmentReportVersion,
                        customGWPs);
                }
            }

            let monthStr: string;
            if (monthDisplayShort) {
                monthStr = new Date(year, month).toLocaleString('default', { month: 'short' });
            } else {
                monthStr = new Date(year, month).toLocaleString('default', { month: 'long' });
            }
            // Preserve recorded Other energy for meter-level views, independently of Home inclusion.
            if (meter.includeInEnergy == false && !otherEnergyInput) {
                totals.totalEnergyUse = 0;
            }

            let readingType: 'mixed' | 'metered' | 'estimated';
            let allUsedReadings: Array<IdbUtilityMeterData> = [previousMonthReading];
            if (nextMonthsReading) {
                allUsedReadings.push(nextMonthsReading);
                currentMonthsReadings.forEach(reading => {
                    allUsedReadings.push(reading);
                });
            }

            let readingsEstimated: Array<boolean> = allUsedReadings.map(reading => { return reading.isEstimated });
            let uniqEstimated: Array<boolean> = _.uniq(readingsEstimated);
            if (uniqEstimated.length > 1) {
                readingType = 'mixed';
            } else if (uniqEstimated[0] == true) {
                readingType = 'estimated';
            } else {
                readingType = 'metered';
            }

            if (isNaN(totals.totalConsumption)) {
                totals.totalConsumption = 0;
            }
            if (isNaN(totals.totalEnergyUse)) {
                totals.totalEnergyUse = 0;
            }
            if (isNaN(totals.totalCost)) {
                totals.totalCost = 0;
            }
            calanderizeData.push({
                month: monthStr,
                monthNumValue: month,
                year: year,
                fiscalYear: getFiscalYear(new Date(year, month), accountOrFacility),
                energyConsumption: totals.totalConsumption,
                energyUse: totals.totalEnergyUse,
                energyCost: totals.totalCost,
                date: new Date(year, month),
                hasMeterData,
                readingType: readingType,
                ...totals.totalEmissions
            });
        }
    }
    return calanderizeData;
}

function getBillPeriodTotal(previousReading: IdbUtilityMeterData, currentReading: IdbUtilityMeterData, nextReading: IdbUtilityMeterData, meter: IdbUtilityMeter, energyIsSource: boolean,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    energyUnit: string,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>,
    validReadings: ReadonlySet<string>): {
        totalConsumption: number,
        totalEnergyUse: number,
        totalCost: number,
        totalEmissions: EmissionsResults,
        readingSummaries: Array<CalanderizedReadingSummary>,
        hasMeterData: boolean
    } {
    let totalEnergyUse: number = 0;
    let totalConsumption: number = 0;
    let totalCost: number = 0;
    let currentDate: Date = getDateFromMeterData(currentReading);
    let previousReadingDate: Date = getDateFromMeterData(previousReading);
    //days from previous to current bill reading
    let daysFromPrevious: number = daysBetweenDates(previousReadingDate, currentDate);
    //find per day energy use
    let energyUsePerDayCurrent: number = currentReading.totalEnergyUse / daysFromPrevious;
    let volumePerDayCurrent: number = currentReading.totalVolume / daysFromPrevious;
    //apply number of days of current bill
    const daysFromCurrent = backwardBillDaysInMonth(previousReadingDate, currentDate, currentDate.getFullYear(), currentDate.getMonth());

    // Same-date Other bills can have a zero-day interval. Their contribution must not invalidate adjacent bills.
    const zeroDaysForOther = daysFromCurrent === 0 && meter.source === 'Other' && meterHasEnergyUse(meter);
    let energyUseForCurrent: number = zeroDaysForOther ? 0 : energyUsePerDayCurrent * daysFromCurrent;

    let volumeForCurrent: number = volumePerDayCurrent * daysFromCurrent;
    let hhvOrFuelEfficiencyCurrent: number = currentReading.heatCapacity;
    if (meter.scope == 2) {
        //vehicle
        hhvOrFuelEfficiencyCurrent = currentReading.vehicleFuelEfficiency;
    }

    let emissionsForCurrent: EmissionsResults = getEmissions(meter, energyUseForCurrent, energyUnit, currentDate.getFullYear(), energyIsSource,
        facilities,
        co2Emissions,
        customFuels,
        volumeForCurrent,
        meter.vehicleCollectionUnit,
        meter.vehicleDistanceUnit,
        hhvOrFuelEfficiencyCurrent,
        assessmentReportVersion,
        customGWPs);

    let costForCurrent: number = zeroDaysForOther ? 0 : (currentReading.totalCost / daysFromPrevious) * daysFromCurrent;

    //days from next bill to current bill reading
    const nextMonthsDate = getDateFromMeterData(nextReading);
    let daysFromNext: number = daysBetweenDates(currentDate, nextMonthsDate);
    //find days per energy use
    //apply number of days of current bill (days left of month or untill next reading)
    const daysTillNext = backwardBillDaysInMonth(currentDate, nextMonthsDate, currentDate.getFullYear(), currentDate.getMonth());
    const energyUseForNext = daysTillNext ? (nextReading.totalEnergyUse / daysFromNext) * daysTillNext : 0;
    const costForNext = daysTillNext ? (nextReading.totalCost / daysFromNext) * daysTillNext : 0;
    let volumeForNext: number = daysTillNext ? (nextReading.totalVolume / daysFromNext) * daysTillNext : 0;
    let hhvOrFuelEfficiencyNext: number = nextReading.heatCapacity;
    if (meter.scope == 2) {
        //vehicle
        hhvOrFuelEfficiencyNext = nextReading.vehicleFuelEfficiency;
    }
    let emissionsForNext: EmissionsResults = getEmissions(meter, energyUseForNext, energyUnit, currentDate.getFullYear(), energyIsSource,
        facilities,
        co2Emissions,
        customFuels,
        volumeForNext,
        meter.vehicleCollectionUnit,
        meter.vehicleDistanceUnit,
        hhvOrFuelEfficiencyNext,
        assessmentReportVersion,
        customGWPs);
    //energy use
    if (meterHasEnergyUse(meter)) {
        totalEnergyUse = energyUseForCurrent + energyUseForNext;
    }
    //energy consumption (data input not as energy)
    let isEnergyUnit: boolean = getIsEnergyUnit(meter.startingUnit);
    if (!isEnergyUnit) {
        totalConsumption = volumeForCurrent + volumeForNext;
    } else {
        volumeForCurrent = energyUseForCurrent;
        totalConsumption = totalEnergyUse;
        volumeForNext = energyUseForNext;
    }
    //cost
    totalCost = costForCurrent + costForNext;
    const allocatedAmount = meter.source === 'Water Intake' || meter.source === 'Water Discharge' ? totalConsumption : totalEnergyUse;
    return {
        totalConsumption: totalConsumption,
        totalCost: totalCost,
        totalEnergyUse: totalEnergyUse,
        totalEmissions: combineEmissionsResults([emissionsForCurrent, emissionsForNext]),
        hasMeterData: daysFromPrevious > 0 && (daysFromNext > 0 || nextReading === currentReading)
            && Number.isFinite(allocatedAmount) && validReadings.has(currentReading.guid)
            && (daysTillNext === 0 || validReadings.has(nextReading.guid)),
        readingSummaries: [
            {
                readDate: getDateFromMeterData(currentReading),
                consumption: volumeForCurrent,
                energyUse: energyUseForCurrent,
                cost: costForCurrent,
                emissionsResults: emissionsForCurrent
            },
            ...(nextReading === currentReading ? [] : [{
                readDate: getDateFromMeterData(nextReading),
                consumption: volumeForNext,
                energyUse: energyUseForNext,
                cost: costForNext,
                emissionsResults: emissionsForNext
            }])
        ]
    }
}

// //calanderize fullMonth
function calanderizeMeterDataFullMonth(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>, energyIsSource: boolean, monthDisplayShort: boolean, accountOrFacility: IdbAccount | IdbFacility,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    energyUnit: string,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>,
    validReadings: ReadonlySet<string>): Array<MonthlyData> {
    let calanderizeData: Array<MonthlyData> = new Array();

    let uniqYearMonths: Array<{ year: number, month: number }> = getMonthsArray(meterData);
    if (meterData.length != 0) {
        for (let uniqMonth of uniqYearMonths) {
            let month: number = uniqMonth.month;
            let year: number = uniqMonth.year;
            let currentMonthsReadings: Array<IdbUtilityMeterData> = getCurrentMonthsReadings(month, year, meterData);
            let readingSummaries: Array<CalanderizedReadingSummary> = new Array();
            currentMonthsReadings.forEach(reading => {
                let totalMonthEnergyUse: number = 0;
                let totalConsumption: number = 0;
                let totalMonthCost: number = Number(reading.totalCost);
                //energy use
                if (meterHasEnergyUse(meter)) {
                    totalMonthEnergyUse = Number(reading.totalEnergyUse);
                }
                //energy consumption (data input not as energy)
                let isEnergyUnit: boolean = getIsEnergyUnit(meter.startingUnit);
                if (!isEnergyUnit || meter.scope == 2) {
                    totalConsumption = Number(reading.totalVolume);
                } else {
                    totalConsumption = totalMonthEnergyUse;
                }
                let hhvOrFuelEfficiency: number = reading.heatCapacity;
                if (meter.scope == 2) {
                    //vehicle
                    hhvOrFuelEfficiency = reading.vehicleFuelEfficiency;
                }
                let emissions: EmissionsResults = getEmissions(meter, totalMonthEnergyUse, energyUnit, year, energyIsSource,
                    facilities,
                    co2Emissions,
                    customFuels,
                    totalConsumption,
                    meter.vehicleCollectionUnit,
                    meter.vehicleDistanceUnit,
                    hhvOrFuelEfficiency,
                    assessmentReportVersion,
                    customGWPs);
                readingSummaries.push({
                    consumption: totalConsumption,
                    energyUse: totalMonthEnergyUse,
                    cost: totalMonthCost,
                    emissionsResults: emissions,
                    readDate: new Date(year, month, 15)
                });
            });
            let totalEnergyUse: number = _.sumBy(readingSummaries, (summary: CalanderizedReadingSummary) => { return summary.energyUse });
            let totalCost: number = _.sumBy(readingSummaries, (summary: CalanderizedReadingSummary) => { return summary.cost });
            let totalConsumption: number = _.sumBy(readingSummaries, (summary: CalanderizedReadingSummary) => { return summary.consumption });
            let allEmissionsResults: Array<EmissionsResults> = readingSummaries.flatMap(summary => { return summary.emissionsResults });
            let totalEmissions: EmissionsResults = combineEmissionsResults(allEmissionsResults);
            let monthStr: string;
            if (monthDisplayShort) {
                monthStr = new Date(year, month).toLocaleString('default', { month: 'short' });
            } else {
                monthStr = new Date(year, month).toLocaleString('default', { month: 'long' });
            }

            let readingType: 'mixed' | 'metered' | 'estimated';
            let readingsEstimated: Array<boolean> = currentMonthsReadings.map(reading => { return reading.isEstimated });
            let uniqEstimated: Array<boolean> = _.uniq(readingsEstimated);
            if (uniqEstimated.length > 1) {
                readingType = 'mixed';
            } else if (uniqEstimated[0] == true) {
                readingType = 'estimated';
            } else {
                readingType = 'metered';
            }
            calanderizeData.push({
                month: monthStr,
                monthNumValue: month,
                year: year,
                fiscalYear: getFiscalYear(new Date(year, month), accountOrFacility),
                energyConsumption: totalConsumption,
                energyUse: totalEnergyUse,
                energyCost: totalCost,
                date: new Date(year, month),
                hasMeterData: currentMonthsReadings.length > 0 && currentMonthsReadings.every(reading => validReadings.has(reading.guid)),
                readingType: readingType,
                ...totalEmissions
            });
        }
    }
    return calanderizeData;
}


function calanderizeFullYear(meter: IdbUtilityMeter, meterData: Array<IdbUtilityMeterData>, energyIsSource: boolean, monthDisplayShort: boolean, accountOrFacility: IdbAccount | IdbFacility,
    co2Emissions: Array<SubregionEmissions>,
    customFuels: Array<IdbCustomFuel>,
    facilities: Array<IdbFacility>,
    energyUnit: string,
    assessmentReportVersion: AssessmentReportVersion,
    customGWPs: Array<IdbCustomGWP>,
    validReadings: ReadonlySet<string>): Array<MonthlyData> {
    let calanderizeData: Array<MonthlyData> = new Array();
    let orderedMeterData: Array<IdbUtilityMeterData> = _.orderBy(meterData, (data: IdbUtilityMeterData) => { return getDateFromMeterData(data) });
    let years: Array<number> = orderedMeterData.map(mData => { return mData.year })
    years = _.uniq(years);
    years.forEach(year => {
        let currentYearData: Array<IdbUtilityMeterData> = orderedMeterData.filter(mData => {
            return mData.year == year
        });
        const hasMeterData = currentYearData.every(reading => validReadings.has(reading.guid));

        let monthlyEnergyUse: number = _.sumBy(currentYearData, (yearData: IdbUtilityMeterData) => { return yearData.totalEnergyUse }) / 12;
        let monthlyCost: number = _.sumBy(currentYearData, (yearData: IdbUtilityMeterData) => { return yearData.totalCost }) / 12;
        let isEnteredAsEnergy: boolean = getIsEnergyUnit(meter.startingUnit);
        let monthlyConsumption: number = _.sumBy(currentYearData, (yearData: IdbUtilityMeterData) => {
            if (isEnteredAsEnergy) {
                return yearData.totalEnergyUse;
            } else {
                return yearData.totalVolume
            }
        }) / 12;
        if (isNaN(monthlyConsumption)) {
            monthlyConsumption = 0;
        }
        let avgHhvOrFuelEfficiency: number;
        if (meter.scope == 2) {
            let totalFuelEfficiency: number = _.sumBy(currentYearData, (data: IdbUtilityMeterData) => {
                return data.vehicleFuelEfficiency
            });
            //vehicle
            avgHhvOrFuelEfficiency = totalFuelEfficiency / currentYearData.length;
        } else {
            let totalHHV: number = _.sumBy(currentYearData, (data: IdbUtilityMeterData) => {
                return data.heatCapacity
            });
            //vehicle
            avgHhvOrFuelEfficiency = totalHHV / currentYearData.length;

        }
        let emissions: EmissionsResults = getEmissions(meter, monthlyEnergyUse, energyUnit, year, energyIsSource,
            facilities,
            co2Emissions,
            customFuels,
            monthlyConsumption,
            meter.vehicleCollectionUnit,
            meter.vehicleDistanceUnit,
            avgHhvOrFuelEfficiency,
            assessmentReportVersion,
            customGWPs);

        let readingType: 'mixed' | 'metered' | 'estimated';
        let readingsEstimated: Array<boolean> = currentYearData.map(reading => { return reading.isEstimated });
        let uniqEstimated: Array<boolean> = _.uniq(readingsEstimated);
        if (uniqEstimated.length > 1) {
            readingType = 'mixed';
        } else if (uniqEstimated[0] == true) {
            readingType = 'estimated';
        } else {
            readingType = 'metered';
        }
        Months.forEach(month => {
            let monthStr: string;
            if (monthDisplayShort) {
                monthStr = new Date(year, month.monthNumValue).toLocaleString('default', { month: 'short' });
            } else {
                monthStr = new Date(year, month.monthNumValue).toLocaleString('default', { month: 'long' });
            }
            calanderizeData.push({
                month: monthStr,
                monthNumValue: month.monthNumValue,
                year: year,
                fiscalYear: getFiscalYear(new Date(year, month.monthNumValue), accountOrFacility),
                energyConsumption: monthlyConsumption,
                energyUse: monthlyEnergyUse,
                energyCost: monthlyCost,
                date: new Date(year, month.monthNumValue),
                hasMeterData,
                readingType: readingType,
                ...emissions
            });
        });
    });
    return calanderizeData;
}


export interface CalanderizedReadingSummary {
    readDate: Date,
    consumption: number,
    energyUse: number,
    cost: number,
    emissionsResults: EmissionsResults
}
