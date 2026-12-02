import { AnnualAnalysisSummary } from "@data/models/analysis";
import { CalanderizedMeter } from "@data/models/calanderization";
import { BetterPlantsSummary } from "@data/models/overview-report";
import { AnnualAccountAnalysisSummaryClass } from "@domain/calculations/analysis-calculations/annualAccountAnalysisSummaryClass";
import { AnnualFacilityAnalysisSummaryClass } from "@domain/calculations/analysis-calculations/annualFacilityAnalysisSummaryClass";
import { BetterPlantsEnergySummaryClass } from "./betterPlantsEnergySummaryClass";
import { BetterPlantsWaterSummaryClass } from "./betterPlantsWaterSummaryClass";
import { getCalanderizedMeterData } from "../calanderization/calanderizeMeters";
import { getNeededUnits } from "../shared-calculations/calanderizationFunctions";
import { getIncludedMeters } from "../shared-calculations/calculationsHelpers";
import { AssessmentReportVersion, IdbAccount } from "@data/models/idbModels/account";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbUtilityMeter } from "@data/models/idbModels/utilityMeter";
import { IdbUtilityMeterData } from "@data/models/idbModels/utilityMeterData";
import { IdbPredictorData } from "@data/models/idbModels/predictorData";
import { IdbPredictor } from "@data/models/idbModels/predictor";
import { IdbAccountAnalysisItem } from "@data/models/idbModels/accountAnalysisItem";
import { IdbAnalysisItem } from "@data/models/idbModels/analysisItem";
import { FacilityAnalysisLink } from "../analysis-calculations/analysisCalculationOptions";
import { convertBetterPlantsAnnualSummary } from "./betterPlantsReportHelpers";

/** Reuse only within a single request with a fixed analysis and baseline. */
export interface BetterPlantsReportCache {
    facilityMeters: Map<FacilityAnalysisLink, Array<CalanderizedMeter>>;
    accountMeters: Map<IdbUtilityMeter, CalanderizedMeter>;
    baseline?: { energy: BetterPlantsEnergySummaryClass, water: BetterPlantsWaterSummaryClass };
}

export class BetterPlantsReportClass {

    facilityPerformance: Array<{ facility: IdbFacility, performance: number }>;
    reportYearAnalysisSummary: AnnualAnalysisSummary;
    baselineYearAnalysisSummary: AnnualAnalysisSummary;
    reportYearEnergySummaryClass: BetterPlantsEnergySummaryClass;
    baselineYearEnergySummaryClass: BetterPlantsEnergySummaryClass;
    reportYearWaterSummaryClass: BetterPlantsWaterSummaryClass;
    baselineYearWaterSummaryClass: BetterPlantsWaterSummaryClass;
    adjustedBaselinePrimaryEnergy: number;
    totalEnergySavings: number;
    totalUnbankedEnergySavings: number;
    totalBankedEnergySavings: number;
    percentTotalEnergyImprovement: number;
    totalWaterSavings: number;
    totalUnbankedWaterSavings: number;
    totalBankedWaterSavings: number;
    percentTotalWaterImprovement: number;
    adjustedBaselinePrimaryWater: number;
    reportYear: number;
    constructor(
        baselineYear: number,
        reportYear: number,
        selectedAnalysisItem: IdbAccountAnalysisItem,
        accountPredictorEntries: Array<IdbPredictorData>,
        account: IdbAccount,
        facilities: Array<IdbFacility>,
        accountAnalysisItems: Array<IdbAnalysisItem>,
        meters: Array<IdbUtilityMeter>,
        meterData: Array<IdbUtilityMeterData>,
        accountPredictors: Array<IdbPredictor>,
        private readonly cache?: BetterPlantsReportCache
    ) {
        this.reportYear = reportYear;
        this.setFacilityPerformance(selectedAnalysisItem, facilities, accountPredictorEntries, accountAnalysisItems, meters, meterData, accountPredictors, account.assessmentReportVersion, cache?.facilityMeters);

        this.setReportAndBaselineYearSummaries(selectedAnalysisItem, account, facilities, accountPredictorEntries, accountAnalysisItems, baselineYear, reportYear, meters, meterData, accountPredictors, cache?.facilityMeters);

        const neededUnits = selectedAnalysisItem.analysisCategory === 'water' ? 'kgal' : 'MMBtu';
        const calendarize = (includedMeters: Array<IdbUtilityMeter>) => getCalanderizedMeterData(includedMeters, meterData, account, false,
            { energyIsSource: selectedAnalysisItem.energyIsSource, neededUnits }, [], [], facilities, account.assessmentReportVersion, []);
        const calendarizeAccountMeters = (includedMeters: Array<IdbUtilityMeter>) => {
            if (!cache) return calendarize(includedMeters);
            return includedMeters.map(meter => {
                let prepared = cache.accountMeters.get(meter);
                if (!prepared) {
                    [prepared] = calendarize([meter]);
                    cache.accountMeters.set(meter, prepared);
                }
                return prepared;
            });
        };

        let baseline = cache?.baseline;
        if (!baseline) {
            const includedBaselineMeters = getIncludedMeters(meters, selectedAnalysisItem, accountAnalysisItems, baselineYear, reportYear);
            const calanderizedBaselineMeters = calendarizeAccountMeters(includedBaselineMeters);
            baseline = {
                energy: new BetterPlantsEnergySummaryClass(calanderizedBaselineMeters, baselineYear),
                water: new BetterPlantsWaterSummaryClass(calanderizedBaselineMeters, baselineYear, facilities, selectedAnalysisItem, accountAnalysisItems)
            };
            if (cache) cache.baseline = baseline;
        }
        this.baselineYearEnergySummaryClass = baseline.energy;
        this.baselineYearWaterSummaryClass = baseline.water;
        const includedReportMeters = getIncludedMeters(meters, selectedAnalysisItem, accountAnalysisItems, reportYear, reportYear);
        const calanderizedReportMeters = calendarizeAccountMeters(includedReportMeters);
        this.setReportYearEnergySummaryClass(calanderizedReportMeters, reportYear);
        this.setAdjustBaselinePrimaryEnergy();
        this.setTotalEnergySavings();
        this.setPercentTotalEnergyImprovement();

        this.setReportYearWaterSummaryClass(calanderizedReportMeters, reportYear, facilities, selectedAnalysisItem, accountAnalysisItems);
        this.setAdjustBaselinePrimaryWater();
        this.setTotalWaterSavings();
        this.setPercentTotalWaterImprovement();
    }

    setFacilityPerformance(
        selectedAnalysisItem: IdbAccountAnalysisItem,
        facilities: Array<IdbFacility>,
        accountPredictorEntries: Array<IdbPredictorData>,
        accountAnalysisItems: Array<IdbAnalysisItem>,
        meters: Array<IdbUtilityMeter>,
        meterData: Array<IdbUtilityMeterData>,
        accountPredictors: Array<IdbPredictor>,
        assessmentReportVersion: AssessmentReportVersion,
        preparedFacilityMeters?: BetterPlantsReportCache['facilityMeters']) {

        this.facilityPerformance = new Array();
        selectedAnalysisItem.facilityAnalysisItems.forEach(item => {
            if (item.analysisItemId != undefined && item.analysisItemId != 'skip') {
                let facilityAnalysisItem: IdbAnalysisItem = accountAnalysisItems.find(accountItem => { return accountItem.guid == item.analysisItemId });
                let facility: IdbFacility = facilities.find(facility => { return facility.guid == item.facilityId });
                let calanderizedMeters = preparedFacilityMeters?.get(item);
                if (!calanderizedMeters) {
                    let facilityMeters: Array<IdbUtilityMeter> = meters.filter(meter => { return meter.facilityId == item.facilityId });
                    calanderizedMeters = getCalanderizedMeterData(facilityMeters, meterData, facility, false, { energyIsSource: facilityAnalysisItem.energyIsSource, neededUnits: getNeededUnits(facilityAnalysisItem) }, [], [], facilities, assessmentReportVersion, []);
                    preparedFacilityMeters?.set(item, calanderizedMeters);
                }
                let facilityAnalysisSummaryClass: AnnualFacilityAnalysisSummaryClass = new AnnualFacilityAnalysisSummaryClass(
                    facilityAnalysisItem,
                    facility,
                    calanderizedMeters,
                    accountPredictorEntries,
                    false,
                    accountPredictors,
                    accountAnalysisItems,
                    false,
                    { reportYear: this.reportYear }
                );
                let annualAnalysisSummary: Array<AnnualAnalysisSummary> = facilityAnalysisSummaryClass.getAnnualAnalysisSummaries();
                let reportYearSummary: AnnualAnalysisSummary = annualAnalysisSummary.find(summary => { return summary.year == this.reportYear });
                if (reportYearSummary) {
                    this.facilityPerformance.push({
                        facility: facility,
                        performance: reportYearSummary.totalSavingsPercentImprovement
                    });
                }
            }
        })
    }

    setReportAndBaselineYearSummaries(
        accountAnalysisItem: IdbAccountAnalysisItem,
        account: IdbAccount,
        accountFacilities: Array<IdbFacility>,
        accountPredictorEntries: Array<IdbPredictorData>,
        allAccountAnalysisItems: Array<IdbAnalysisItem>,
        baselineYear: number,
        reportYear: number,
        meters: Array<IdbUtilityMeter>,
        meterData: Array<IdbUtilityMeterData>,
        accountPredictors: Array<IdbPredictor>,
        facilityMeters?: ReadonlyMap<FacilityAnalysisLink, Array<CalanderizedMeter>>) {
        let annualAccountAnalysisSummaryClass: AnnualAccountAnalysisSummaryClass = new AnnualAccountAnalysisSummaryClass(
            accountAnalysisItem,
            account,
            accountFacilities,
            accountPredictorEntries,
            allAccountAnalysisItems,
            false,
            meters,
            meterData,
            accountPredictors,
            { reportYear, facilityMeters }
        );
        let annualAnalysisSummaries: Array<AnnualAnalysisSummary> = annualAccountAnalysisSummaryClass.getAnnualAnalysisSummaries();
        //report
        this.reportYearAnalysisSummary = annualAnalysisSummaries.find(summary => { return summary.year == reportYear });
        this.reportYearAnalysisSummary = convertBetterPlantsAnnualSummary(this.reportYearAnalysisSummary, accountAnalysisItem);
        //baseline
        this.baselineYearAnalysisSummary = annualAnalysisSummaries.find(summary => { return summary.year == baselineYear });
        this.baselineYearAnalysisSummary = convertBetterPlantsAnnualSummary(this.baselineYearAnalysisSummary, accountAnalysisItem);
    }

    //Energy
    setReportYearEnergySummaryClass(calanderizedMeters: Array<CalanderizedMeter>, year: number) {
        this.reportYearEnergySummaryClass = new BetterPlantsEnergySummaryClass(calanderizedMeters, year);
    }

    setAdjustBaselinePrimaryEnergy() {
        this.adjustedBaselinePrimaryEnergy = this.reportYearAnalysisSummary.baselineAdjustmentForOtherV2 + this.baselineYearEnergySummaryClass.totalEnergyUse + this.reportYearAnalysisSummary.baselineAdjustmentForNormalization;
    }

    setTotalEnergySavings() {
        this.totalBankedEnergySavings = this.reportYearAnalysisSummary.savingsBanked;
        this.totalUnbankedEnergySavings = this.adjustedBaselinePrimaryEnergy - this.reportYearEnergySummaryClass.totalEnergyUse;
        this.totalEnergySavings = this.totalUnbankedEnergySavings + this.totalBankedEnergySavings;
    }

    setPercentTotalEnergyImprovement() {
        this.percentTotalEnergyImprovement = (this.totalEnergySavings / this.adjustedBaselinePrimaryEnergy) * 100
    }

    //water
    setReportYearWaterSummaryClass(calanderizedMeters: Array<CalanderizedMeter>, year: number, facilities: Array<IdbFacility>, selectedAnalysisItem: IdbAccountAnalysisItem, accountAnalysisItems: Array<IdbAnalysisItem>) {
        this.reportYearWaterSummaryClass = new BetterPlantsWaterSummaryClass(calanderizedMeters, year, facilities, selectedAnalysisItem, accountAnalysisItems);
    }

    setAdjustBaselinePrimaryWater() {
        this.adjustedBaselinePrimaryWater = this.reportYearAnalysisSummary.baselineAdjustmentForOtherV2 + this.baselineYearWaterSummaryClass.totalWaterIntake + this.reportYearAnalysisSummary.baselineAdjustmentForNormalization;
    }

    setTotalWaterSavings() {
        this.totalBankedWaterSavings = this.reportYearAnalysisSummary.savingsBanked;
        this.totalUnbankedWaterSavings = this.adjustedBaselinePrimaryWater - this.reportYearWaterSummaryClass.totalWaterIntake;
        this.totalWaterSavings = this.totalUnbankedWaterSavings + this.totalBankedWaterSavings;
    }

    setPercentTotalWaterImprovement() {
        this.percentTotalWaterImprovement = (this.totalWaterSavings / this.adjustedBaselinePrimaryWater) * 100
    }

    getBetterPlantsSummary(): BetterPlantsSummary {
        const baselineEnergy = this.baselineYearEnergySummaryClass.getBetterPlantsEnergySummary();
        const baselineWater = this.baselineYearWaterSummaryClass.getBetterPlantsWaterSummary();
        return {
            reportYear: this.reportYear,
            facilityPerformance: this.facilityPerformance,
            percentAnnualImprovement: this.reportYearAnalysisSummary.annualSavingsPercentImprovement,
            percentTotalEnergyImprovement: this.percentTotalEnergyImprovement,
            percentTotalWaterImprovement: this.percentTotalWaterImprovement,
            adjustedBaselinePrimaryEnergy: this.adjustedBaselinePrimaryEnergy,
            adjustedBaselinePrimaryWater: this.adjustedBaselinePrimaryWater,
            reportYearAnalysisSummary: this.reportYearAnalysisSummary,
            baselineYearAnalysisSummary: this.baselineYearAnalysisSummary,
            totalEnergySavings: this.totalEnergySavings,
            totalWaterSavings: this.totalWaterSavings,
            baselineYearEnergyResults: this.cache ? structuredClone(baselineEnergy) : baselineEnergy,
            reportYearEnergyResults: this.reportYearEnergySummaryClass.getBetterPlantsEnergySummary(),
            baselineYearWaterResults: this.cache ? structuredClone(baselineWater) : baselineWater,
            reportYearWaterResults: this.reportYearWaterSummaryClass.getBetterPlantsWaterSummary(),
            totalEnergySavingsBanked: this.totalBankedEnergySavings,
            totalWaterSavingsBanked: this.totalBankedWaterSavings,
            totalEnergySavingsUnbanked: this.totalUnbankedEnergySavings,
            totalWaterSavingsUnbanked: this.totalUnbankedWaterSavings
        }
    }

}
