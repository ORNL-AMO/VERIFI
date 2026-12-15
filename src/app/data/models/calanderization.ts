import { MeterSource } from "./constantsAndTypes";
import { EmissionsResults } from "./eGridEmissions";
import { IdbUtilityMeter } from "./idbModels/utilityMeter";
import { IdbUtilityMeterGroup } from "./idbModels/utilityMeterGroup";

export interface CalanderizedMeter {
    meter: IdbUtilityMeter,
    consumptionUnit: string,
    monthlyData: Array<MonthlyData>,
    showConsumption: boolean,
    showEnergyUse: boolean,
    showElectricalEmissions: boolean,
    showOtherScope2Emissions: boolean,
    showStationaryEmissions: boolean,
    showFugitiveEmissions: boolean,
    showProcessEmissions: boolean,
    showMobileEmissions: boolean,
    energyUnit: string,
    energyIsSource: boolean
}

export interface MonthlyData extends EmissionsResults {
    month: string,
    monthNumValue: number,
    year: number,
    fiscalYear: number,
    energyConsumption: number,
    energyUse: number,
    energyCost: number,
    date: Date,
    /** True when saved readings contribute to the calendarized month. */
    hasMeterData?: boolean,
    readingType: 'mixed' | 'metered' | 'estimated'
}

export interface CalanderizationFilters {
    showAllSources: boolean;
    selectedSources: Array<{
      source: MeterSource,
      selected: boolean
    }>;
    selectedDateMin: {
      year: number,
      month: number
    },
    selectedDateMax: {
      year: number,
      month: number
    },
    dataDateRange: {
      minDate: Date,
      maxDate: Date
    }
  }

  export interface MeterGroupType {
    meterGroups: Array<IdbUtilityMeterGroup>,
    groupType: 'Energy' | 'Water' | 'Other',
    id: string,
    meterGroupIds: Array<string>,
    totalUsage: number
  }


  export interface CalanderizationOptions {
    energyIsSource: boolean,
    neededUnits: string
  }
