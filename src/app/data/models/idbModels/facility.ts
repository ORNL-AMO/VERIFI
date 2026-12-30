import { FacilityClassification } from "../constantsAndTypes";
import { ElectricityDataFilters, GeneralUtilityDataFilters, VehicleDataFilters } from "../meterDataFilter";
import { IdbAccount } from "./account";
import { AccountAndFacility } from "./accountAndFacility";
import { getNewIdbEntry, IdbEntry } from "./idbEntry";
import { DEFAULT_DATA_STALENESS_MONTHS } from "@domain/calculations/status-check-calculations/statusCheckModels";

export type FacilityFloorAreaUnit = 'ft2' | 'm2';

export interface IdbFacility extends IdbEntry, AccountAndFacility {
    accountId: string,
    //TODO: remove wizardID when deleting wizard
    wizardId?: string,
    /** Floor area in square feet. */
    size?: number,
    floorAreaUnit?: FacilityFloorAreaUnit,
    tableElectricityFilters?: ElectricityDataFilters,
    electricityInputFilters?: ElectricityDataFilters,
    tableGeneralUtilityFilters?: GeneralUtilityDataFilters,
    tableVehicleDataFilters?: VehicleDataFilters,
    selected?: boolean,
    facilityOrder?: number,
    isNewFacility?: boolean,
    /** Final expected reporting month in YYYY-MM. When omitted, the facility continues reporting. */
    closureMonth?: string,
    classification?: FacilityClassification,
    sidebarOpen?: boolean,
    sidebarMetersOpen?: boolean,
    sidebarPredictorsOpen?: boolean,
    sidebarEnergyUsesOpen?: boolean
}

export function getNewIdbFacility(account: IdbAccount): IdbFacility {
    let idbEntry: IdbEntry = getNewIdbEntry();
    const sustainabilityQuestions = { ...account.sustainabilityQuestions };
    if (!account.isSingleFacilityCompany) {
        delete sustainabilityQuestions.energyGoalOffConfirmed;
        delete sustainabilityQuestions.waterGoalOffConfirmed;
    }
    return {
        ...idbEntry,
        accountId: account.guid,
        name: 'New Facility',
        country: 'US',
        color: '#' + (Math.random() * 0xFFFFFF << 0).toString(16).padStart(6, '0'),
        city: account.city,
        state: account.state,
        zip: account.zip,
        address: account.address,
        naics1: account.naics1,
        naics2: account.naics2,
        naics3: account.naics3,
        size: undefined,
        notes: undefined,
        // id: undefined
        unitsOfMeasure: account.unitsOfMeasure,
        energyUnit: account.energyUnit,
        electricityUnit: account.electricityUnit,
        volumeLiquidUnit: account.volumeLiquidUnit,
        volumeGasUnit: account.volumeGasUnit,
        massUnit: account.massUnit,
        sustainabilityQuestions,
        fiscalYear: account.fiscalYear,
        fiscalYearMonth: account.fiscalYearMonth,
        fiscalYearCalendarEnd: account.fiscalYearCalendarEnd,
        energyIsSource: account.energyIsSource,
        contactName: undefined,
        contactEmail: undefined,
        contactPhone: undefined,
        facilityOrder: undefined,
        classification: 'Manufacturing',
        expectedRangeSettings: { enabled: account.expectedRangeSettings?.enabled ?? true, useAccountSettings: true },
        dataStalenessSettings: {
            enabled: true,
            thresholdMonths: DEFAULT_DATA_STALENESS_MONTHS,
            useAccountSettings: true
        }
    }
}
