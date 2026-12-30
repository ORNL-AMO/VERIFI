
import { getIsEnergyMeter, getIsEnergyUnit } from "@shared/sharedHelperFunctions";
import _ from 'lodash';
import { FuelTypeOption } from "@shared/fuel-options/fuelTypeOption";
import { StationaryOtherEnergyOptions } from "@shared/fuel-options/stationaryOtherEnergyOptions";
import { IdbAccount } from "@data/models/idbModels/account";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { getDateFromMeterData, getLatestMeterData } from "@shared/dateHelperFunctions";
import { CalanderizedMeter, MonthlyData } from "@data/models/calanderization";
import { ConvertValue } from "../conversions/convertValue";

export function getCurrentMonthsReadings(month: number, year: number, meterReadings: Array<IdbUtilityMeterData>): Array<IdbUtilityMeterData> {
    let currentMonthReadings: Array<IdbUtilityMeterData> = _.filter(meterReadings, (reading: IdbUtilityMeterData) => {
        return (month == reading.month - 1 && year == reading.year);
    });
    return _.orderBy(currentMonthReadings, (data: IdbUtilityMeterData) => { return getDateFromMeterData(data).getTime() });
}

export function getNextMonthsBill(month: number, year: number, meterReadings: Array<IdbUtilityMeterData>): IdbUtilityMeterData {
    const afterMonth = new Date(year, month + 1, 1);
    const next = _.minBy(meterReadings.filter(reading => getDateFromMeterData(reading) >= afterMonth), reading => getDateFromMeterData(reading).getTime());
    return next ?? getLatestMeterData(meterReadings);
}


export function getConsumptionUnit(meter: IdbUtilityMeter, accountOrFacility: IdbAccount | IdbFacility): string {
    if (accountOrFacility) {
        let isEnergyMeter: boolean;
        if (meter.source == 'Other') {
            isEnergyMeter = getIsEnergyUnit(meter.startingUnit);
        } else {
            isEnergyMeter = getIsEnergyMeter(meter.source);
        }
        //use meter unit 
        if (isEnergyMeter) {
            return accountOrFacility.energyUnit;
        } else {
            return getUnitFromMeter(meter, accountOrFacility);
        }
    } else {
        return;
    }
}

export function getUnitFromMeter(accountMeter: IdbUtilityMeter, accountOrFacility: IdbAccount | IdbFacility): string {
    if (accountMeter.source == 'Electricity' || (getIsEnergyUnit(accountMeter.startingUnit) && accountMeter.scope != 2)) {
        return accountOrFacility.energyUnit;
    } else if (accountMeter.source == 'Natural Gas') {
        return accountOrFacility.volumeGasUnit;
    } else if (accountMeter.source == 'Other Fuels') {
        if (accountMeter.scope != 2) {
            if (accountMeter.phase == 'Gas') {
                return accountOrFacility.volumeGasUnit;
            } else if (accountMeter.phase == 'Liquid') {
                return accountOrFacility.volumeLiquidUnit;
            } else if (accountMeter.phase == 'Solid') {
                return accountOrFacility.massUnit;
            }
        } else {
            //Fuel Usage
            if (accountMeter.vehicleCollectionType == 1) {
                return accountOrFacility.volumeLiquidUnit;
            } else {
                return accountMeter.vehicleDistanceUnit;
            }
        }
    } else if (accountMeter.source == 'Water Intake' || accountMeter.source == 'Water Discharge') {
        return accountOrFacility.volumeLiquidUnit;
    } else if (accountMeter.source == 'Other Energy') {
        let selectedEnergyOption: FuelTypeOption = StationaryOtherEnergyOptions.find(option => { return option.value == accountMeter.fuel });
        if (selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Steam') {
            return accountOrFacility.massUnit;
        } else if (selectedEnergyOption.otherEnergyType && (selectedEnergyOption.otherEnergyType == 'Chilled Water' || selectedEnergyOption.otherEnergyType == 'Hot Water')) {
            return accountOrFacility.energyUnit;
        } else if (selectedEnergyOption.otherEnergyType && selectedEnergyOption.otherEnergyType == 'Compressed Air') {
            return accountOrFacility.volumeGasUnit;
        }
    } else if (accountMeter.source == 'Other') {
        return accountMeter.startingUnit;
    }
}
export function daysBetweenDates(firstDate: Date, secondDate: Date) {
    const _MS_PER_DAY = 1000 * 60 * 60 * 24;
    // Discard the time information, use local time (midnight)
    const local1 = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
    const local2 = new Date(secondDate.getFullYear(), secondDate.getMonth(), secondDate.getDate());
    return Math.round((local2.getTime() - local1.getTime()) / _MS_PER_DAY);
}

/** Backward bills cover the days after the prior reading through the bill's reading date. */
export function backwardBillDaysInMonth(previous: Date, reading: Date, year: number, month: number): number {
    const beforeMonth = new Date(year, month, 0);
    const endOfMonth = new Date(year, month + 1, 0);
    const start = previous > beforeMonth ? previous : beforeMonth;
    const end = reading < endOfMonth ? reading : endOfMonth;
    return Math.max(0, daysBetweenDates(start, end));
}

/** Walk sorted bill boundaries once. Only a last-day bill can complete the final month. */
export function* backwardCalendarMonths(readings: readonly IdbUtilityMeterData[]) {
    const bills = readings.map(reading => {
        const date = getDateFromMeterData(reading);
        return { reading, date, monthIndex: date.getFullYear() * 12 + date.getMonth() };
    }).filter(bill => Number.isFinite(bill.monthIndex))
        .sort((first, second) => first.date.getTime() - second.date.getTime());
    const first = bills[0], latest = bills.at(-1);
    if (!latest) return;
    const lastDay = new Date(latest.date.getFullYear(), latest.date.getMonth() + 1, 0).getDate();
    const end = latest.date.getDate() === lastDay ? latest.monthIndex : latest.monthIndex - 1;
    let nextIndex = 0;
    for (let index = first.monthIndex + 1; index <= end; index++) {
        while (bills[nextIndex].monthIndex < index) nextIndex++;
        const firstInMonth = nextIndex;
        while (nextIndex < bills.length && bills[nextIndex].monthIndex === index) nextIndex++;
        const year = Math.floor(index / 12), month = index - year * 12;
        yield {
            year, month,
            previous: bills[firstInMonth - 1].reading,
            current: bills.slice(firstInMonth, nextIndex).map(bill => bill.reading),
            next: (bills[nextIndex] ?? latest).reading
        };
    }
}

export function getMonthsArray(meterData: Array<IdbUtilityMeterData>): Array<{ month: number, year: number }> {
    let orderedMeterData: Array<IdbUtilityMeterData> = _.orderBy(meterData, (data: IdbUtilityMeterData) => { return getDateFromMeterData(data).getTime() });
    let yearMonths: Array<{ year: number, month: number }> = orderedMeterData.map(reading => { return { year: reading.year, month: reading.month - 1 } });
    //unique year months
    let uniqYearMonths: Array<{ year: number, month: number }> = _.uniqWith(yearMonths, _.isEqual);
    //fill missing months
    uniqYearMonths.forEach((yearMonth, index) => {
        if (index > 0) {
            let previousYearMonth = uniqYearMonths[index - 1];
            let currentYearMonth = yearMonth;
            //check if there are missing months between previous and current
            let monthsBetween = (currentYearMonth.year - previousYearMonth.year) * 12 + (currentYearMonth.month - previousYearMonth.month);
            if (monthsBetween > 1) {
                //add missing months to uniqYearMonths
                for (let i = 1; i < monthsBetween; i++) {
                    let missingMonth = (previousYearMonth.month + i) % 12;
                    let missingYear = previousYearMonth.year + Math.floor((previousYearMonth.month + i) / 12);
                    uniqYearMonths.splice(index, 0, { year: missingYear, month: missingMonth });
                }
            }
        };
    });
    return uniqYearMonths;
}

export function convertMeterDataToSite(calanderizedMeterData: Array<CalanderizedMeter>, neededUnits: string): Array<CalanderizedMeter> {
    let convertedData: Array<CalanderizedMeter> = new Array();
    calanderizedMeterData.forEach(cMeter => {
        let cMeterCopy: CalanderizedMeter = _.cloneDeep(cMeter);
        if (cMeterCopy.energyIsSource) {
            cMeterCopy.monthlyData.forEach(monthData => {
                monthData.energyUse = monthData.energyUse / cMeterCopy.meter.siteToSource;
                return monthData;
            });
            cMeterCopy.energyIsSource = false;
        }

        if (cMeterCopy.energyUnit != neededUnits) {
            cMeterCopy.monthlyData.forEach(monthData => {
                monthData.energyUse = new ConvertValue(monthData.energyUse, cMeterCopy.energyUnit, neededUnits).convertedValue;
                return monthData;
            });
            cMeterCopy.energyUnit = neededUnits;
        }
        convertedData.push(cMeterCopy);
    });
    return convertedData;
}
