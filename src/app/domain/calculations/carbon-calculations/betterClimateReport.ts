import { CalanderizedMeter } from "@data/models/calanderization";
import { getCalanderizedMeterData } from "../calanderization/calanderizeMeters";
import { SubregionEmissions } from "@data/models/eGridEmissions";
import { BetterClimateReportSetup } from "@data/models/overview-report";
import { IdbAccount } from "@data/models/idbModels/account";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData";
import { IdbCustomFuel } from "@data/models/idbModels/customFuel";
import { IdbCustomGWP } from "@data/models/idbModels/customGWP";

import { EmissionsReportSummary } from '@domain/reports/emissions/emissions-report-summary';
export { BetterClimateAnnualFacilitySummary, BetterClimateFacilityMaxMin, MaxMinTypes } from '@domain/reports/emissions/emissions-report-summary';

export class BetterClimateReport extends EmissionsReportSummary {
    constructor(account: IdbAccount, accountFacilities: Array<IdbFacility>, accountMeters: Array<IdbUtilityMeter>, meterData: Array<IdbUtilityMeterData>, baselineYear: number, reportYear: number,
        co2Emissions: Array<SubregionEmissions>, emissionsDisplay: 'market' | 'location', emissionsGoal: number, customFuels: Array<IdbCustomFuel>,
        betterClimateReportSetup: BetterClimateReportSetup,
        customGWPs: Array<IdbCustomGWP>) {
        const reportFacilities = selectedFacilities(betterClimateReportSetup, accountFacilities);
        const reportMeters = selectedMeters(betterClimateReportSetup, accountMeters);
        // Emissions must use the same unit as the report's converted readings.
        const siteAccount = { ...account, energyUnit: 'MMBtu', energyIsSource: false };
        const calanderizedMeters: Array<CalanderizedMeter> = getCalanderizedMeterData(reportMeters, meterData, siteAccount, false, { energyIsSource: false, neededUnits: 'MMBtu' }, co2Emissions, customFuels, reportFacilities, account.assessmentReportVersion, customGWPs);
        super(calanderizedMeters, reportFacilities, baselineYear, reportYear, emissionsDisplay, emissionsGoal);
    }
}

function selectedFacilities(betterClimateReportSetup: BetterClimateReportSetup, facilities: Array<IdbFacility>): Array<IdbFacility> {
    if (!betterClimateReportSetup.selectMeterData) return facilities;
    return betterClimateReportSetup.includedFacilityGroups.filter(facility => facility.include)
        .map(facility => facilities.find(item => item.guid === facility.facilityId));
}

function selectedMeters(betterClimateReportSetup: BetterClimateReportSetup, meters: Array<IdbUtilityMeter>): Array<IdbUtilityMeter> {
    if (!betterClimateReportSetup.selectMeterData) return meters;
    return betterClimateReportSetup.includedFacilityGroups.filter(facility => facility.include)
        .flatMap(facility => facility.groups.filter(group => group.include)
            .flatMap(group => meters.filter(meter => meter.groupId === group.groupId)));
}
