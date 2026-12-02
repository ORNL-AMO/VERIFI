import { AnalysisGroup, MonthlyAnalysisSummaryData } from "@data/models/analysis";
import { CalanderizedMeter, MonthlyData } from "@data/models/calanderization";
import { getFiscalYear, getLastBillEntryFromCalanderizedMeterData } from "../shared-calculations/calanderizationFunctions";
import { checkAnalysisValue, getIncludedAnalysisInputIds, getLatestCompleteAnalysisYear, getMonthlyStartAndEndDate } from "../shared-calculations/calculationsHelpers";
import { MonthlyAnalysisSummaryClass } from "./monthlyAnalysisSummaryClass";
import { MonthlyAnalysisSummaryDataClass } from "./monthlyAnalysisSummaryDataClass";
import { MonthlyFacilityAnalysisDataClass } from "./monthlyFacilityAnalysisDataClass";
import * as _ from 'lodash';
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbPredictorData } from "@data/models/idbModels/predictorData";
import { IdbPredictor } from "@data/models/idbModels/predictor";
import { IdbAnalysisItem } from "@data/models/idbModels/analysisItem";
import { getDateFromPredictorData, getLatestPredictorData } from "@shared/dateHelperFunctions";
import { AnalysisCalculationOptions } from "./analysisCalculationOptions";

export class MonthlyFacilityAnalysisClass {

    bankedFacilityAnalysisClass: MonthlyFacilityAnalysisClass;


    allFacilityAnalysisData: Array<MonthlyAnalysisSummaryDataClass>;
    facilityMonthSummaries: Array<MonthlyFacilityAnalysisDataClass>;
    groupMonthlySummariesClasses: Array<MonthlyAnalysisSummaryClass>;
    startDate: Date;
    endDate: Date;
    facilityPredictorEntries: Array<IdbPredictorData>;
    facilityPredictors: Array<IdbPredictor>;
    baselineYear: number;
    reportYear: number;
    facility: IdbFacility;
    analysisItem: IdbAnalysisItem;
    private readonly meterMonths: readonly ReadonlySet<number>[];
    private readonly predictorMonths: readonly ReadonlyMap<number, boolean>[];
    constructor(analysisItem: IdbAnalysisItem, facility: IdbFacility, calanderizedMeters: Array<CalanderizedMeter>, accountPredictorEntries: Array<IdbPredictorData>, calculateAllMonthlyData: boolean, accountPredictors: Array<IdbPredictor>, accountAnalysisItems: Array<IdbAnalysisItem>, options: AnalysisCalculationOptions = {}) {
        this.facility = facility;
        this.analysisItem = analysisItem;
        if (analysisItem.hasBanking) {
            let bankedAnalysisItem: IdbAnalysisItem = accountAnalysisItems.find(item => { return item.guid == analysisItem.bankedAnalysisItemId });
            this.bankedFacilityAnalysisClass = new MonthlyFacilityAnalysisClass(bankedAnalysisItem, facility, calanderizedMeters, accountPredictorEntries, false, accountPredictors, accountAnalysisItems);
        }
        let calanderizedFacilityMeters: Array<CalanderizedMeter> = calanderizedMeters.filter(cMeter => { return cMeter.meter.facilityId == facility.guid })
        const { includedMeterIds, includedPredictorIds } = getIncludedAnalysisInputIds(analysisItem.groups, calanderizedFacilityMeters);
        const meterIds = new Set(includedMeterIds);
        this.meterMonths = calanderizedFacilityMeters.filter(entry => meterIds.has(entry.meter.guid)).map(entry => new Set(entry.monthlyData
            .filter(month => month.hasMeterData !== false && Number.isFinite(analysisItem.analysisCategory === 'water' ? month.energyConsumption : month.energyUse))
            .map(month => month.year * 12 + month.monthNumValue)));
        this.setReportYear(options.reportYear, analysisItem.groups, calanderizedFacilityMeters, accountPredictorEntries)
        this.setFacilityPredictorEntries(accountPredictorEntries, facility);
        const predictorMonths = new Map(includedPredictorIds.map(id => [id, new Map<number, boolean>()]));
        for (const entry of this.facilityPredictorEntries) {
            const months = predictorMonths.get(entry.predictorId);
            if (months) {
                const month = entry.year * 12 + entry.month - 1;
                months.set(month, months.get(month) !== false && Number.isFinite(entry.amount));
            }
        }
        this.predictorMonths = [...predictorMonths.values()];
        this.setFacilityPredictors(accountPredictors, facility);
        this.setStartAndEndDate(facility, analysisItem, calculateAllMonthlyData, calanderizedFacilityMeters);
        this.setGroupSummaries(analysisItem, facility, calanderizedFacilityMeters, calculateAllMonthlyData, accountAnalysisItems);
        this.setBaselineYear(facility);
        this.setFacilityMonthSummaries(facility);
    }

    setStartAndEndDate(facility: IdbFacility, analysisItem: IdbAnalysisItem, calculateAllMonthlyData: boolean, calanderizedMeters: Array<CalanderizedMeter>) {
        let monthlyStartAndEndDate: { baselineDate: Date, endDate: Date } = getMonthlyStartAndEndDate(facility, analysisItem, undefined, this.reportYear);
        this.startDate = monthlyStartAndEndDate.baselineDate;
        if (calculateAllMonthlyData) {
            let includedCalanderizedMeters: Array<CalanderizedMeter> = new Array();
            let includedDates: Array<Date> = new Array();
            analysisItem.groups.forEach(group => {
                if (group.analysisType != 'skip' && group.analysisType != 'skipAnalysis') {
                    let groupMeters: Array<CalanderizedMeter> = calanderizedMeters.filter(cMeter => { return cMeter.meter.groupId == group.idbGroupId });
                    includedCalanderizedMeters = includedCalanderizedMeters.concat(groupMeters);
                    let lastBill: MonthlyData = getLastBillEntryFromCalanderizedMeterData(groupMeters);
                    includedDates.push(new Date(lastBill.date));

                    group.predictorVariables.forEach(variable => {
                        if (group.analysisType != 'absoluteEnergyConsumption' && variable.productionInAnalysis) {
                            let predictorData: Array<IdbPredictorData> = this.facilityPredictorEntries.filter(entry => { return entry.predictorId == variable.id });
                            let latestReading: IdbPredictorData = getLatestPredictorData(predictorData);
                            if (latestReading) {
                                let pDate: Date = getDateFromPredictorData(latestReading);
                                includedDates.push(pDate);
                            }
                        }
                    });
                }
            });
            // Get the earliest last bill date from all group meters and predictors
            // we want the latest date that has data for all group meters and predictors
            if (includedDates.length > 0) {
                let lastBill: Date = _.min(includedDates);
                this.endDate = new Date(lastBill);
                this.endDate.setMonth(this.endDate.getMonth() + 1);
                this.endDate.setDate(1);
            } else {
                this.endDate = monthlyStartAndEndDate.endDate;
            }
        } else {
            this.endDate = monthlyStartAndEndDate.endDate;
        }
    }

    setReportYear(reportYear: number | undefined, groups: Array<AnalysisGroup>, calanderizedMeters: Array<CalanderizedMeter>, predictorData: Array<IdbPredictorData>) {
        this.reportYear = reportYear ?? getLatestCompleteAnalysisYear(groups, calanderizedMeters, predictorData, [this.facility]);
    }

    setGroupSummaries(analysisItem: IdbAnalysisItem, facility: IdbFacility, calanderizedMeters: Array<CalanderizedMeter>, calculateAllMonthlyData: boolean, accountAnalysisItems: Array<IdbAnalysisItem>) {
        this.groupMonthlySummariesClasses = new Array();
        analysisItem.groups.forEach(group => {
            if (group.analysisType != 'skip' && group.analysisType != 'skipAnalysis') {
                let monthlySummary: MonthlyAnalysisSummaryClass = new MonthlyAnalysisSummaryClass(
                    group,
                    analysisItem,
                    facility,
                    calanderizedMeters,
                    this.facilityPredictorEntries,
                    calculateAllMonthlyData,
                    accountAnalysisItems,
                    { reportYear: this.reportYear }
                );
                this.groupMonthlySummariesClasses.push(monthlySummary);
            }
        });

        let allMonthlyAnalysisSummaryData: Array<Array<MonthlyAnalysisSummaryDataClass>> = [];
        this.groupMonthlySummariesClasses.forEach(groupSummaryClass => {
            if (groupSummaryClass.bankedMonthlyAnalysisSummaryClass) {
                allMonthlyAnalysisSummaryData.push(groupSummaryClass.bankedMonthlyAnalysisSummaryClass.monthlyAnalysisSummaryData);
            }
            allMonthlyAnalysisSummaryData.push(groupSummaryClass.monthlyAnalysisSummaryData)
        })
        this.allFacilityAnalysisData = allMonthlyAnalysisSummaryData.flatMap(summary => { return summary });
    }

    setFacilityPredictorEntries(accountPredictorEntries: Array<IdbPredictorData>, facility: IdbFacility) {
        this.facilityPredictorEntries = accountPredictorEntries.filter(entry => {
            return entry.facilityId == facility.guid;
        })
    }

    setFacilityPredictors(accountPredictors: Array<IdbPredictor>, facility: IdbFacility) {
        this.facilityPredictors = accountPredictors.filter(predictor => {
            return predictor.facilityId == facility.guid;
        })
    }


    setBaselineYear(facility: IdbFacility) {
        this.baselineYear = getFiscalYear(this.startDate, facility);
    }

    setFacilityMonthSummaries(facility: IdbFacility) {
        this.facilityMonthSummaries = new Array();
        let monthDate: Date = new Date(this.startDate);
        while (monthDate < this.endDate) {
            let monthSummary: MonthlyFacilityAnalysisDataClass = new MonthlyFacilityAnalysisDataClass(
                this.allFacilityAnalysisData,
                monthDate,
                this.facilityPredictorEntries,
                facility,
                this.facilityMonthSummaries,
                this.analysisItem.baselineYear,
                this.facilityPredictors
            );
            this.facilityMonthSummaries.push(monthSummary);
            let currentMonth: number = monthDate.getMonth()
            let nextMonth: number = currentMonth + 1;
            monthDate = new Date(monthDate.getFullYear(), nextMonth, 1);
        }
    }

    hasCompleteMeterData(date: Date): boolean {
        const month = date.getFullYear() * 12 + date.getMonth();
        return this.meterMonths.length > 0 && this.meterMonths.every(months => months.has(month));
    }

    hasCompletePredictorData(date: Date): boolean {
        const month = date.getFullYear() * 12 + date.getMonth();
        return this.predictorMonths.every(months => months.get(month) === true);
    }

    getMonthlyAnalysisSummaryData(): Array<MonthlyAnalysisSummaryData> {
        return this.facilityMonthSummaries.map(summaryDataItem => {
            return {
                date: summaryDataItem.date,
                energyUse: summaryDataItem.monthlyAnalysisCalculatedValues.energyUse,
                modeledEnergy: undefined,
                adjusted: summaryDataItem.monthlyAnalysisCalculatedValues.adjusted,
                baselineAdjustmentForNormalization: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.baselineAdjustmentForNormalization),
                baselineAdjustmentForOtherV2: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.baselineAdjustmentForOtherV2),
                baselineAdjustment: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.baselineAdjustment),
                predictorUsage: summaryDataItem.predictorUsage,
                fiscalYear: summaryDataItem.fiscalYear,
                group: undefined,
                SEnPI: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.SEnPI),
                savings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.savings),
                percentSavingsComparedToBaseline: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.percentSavingsComparedToBaseline) * 100,
                yearToDateSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.yearToDateSavings),
                yearToDatePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.yearToDatePercentSavings) * 100,
                rollingSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.rollingSavings),
                rolling12MonthImprovement: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.rolling12MonthImprovement) * 100,
                rollingAdjusted: summaryDataItem.monthlyAnalysisCalculatedValues.rollingAdjusted,
                meterDataComplete: this.hasCompleteMeterData(summaryDataItem.date),
                predictorDataComplete: this.hasCompletePredictorData(summaryDataItem.date),
                dataAdjustment: summaryDataItem.dataAdjustment,
                modelYearDataAdjustment: summaryDataItem.modelYearDataAdjustment,
                baselineAdjustmentInput: summaryDataItem.baselineAdjustmentInput,
                isBanked: false,
                isIntermediateBanked: false,
                savingsBanked: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.savingsBanked),
                savingsUnbanked: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.savingsUnbanked),
                //1964
                fivePercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.fivePercentTarget),
                tenPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.tenPercentTarget),
                fifteenPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.fifteenPercentTarget),
                twentyPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.twentyPercentTarget),
                twentyFivePercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.twentyFivePercentTarget),
                rollingActual: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.rollingActual),
                fivePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.fivePercentSavings),
                tenPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.tenPercentSavings),
                fifteenPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.fifteenPercentSavings),
                twentyPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.twentyPercentSavings),
                twentyFivePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.twentyFivePercentSavings),
                thirtyPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.thirtyPercentTarget),
                thirtyPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisCalculatedValues.thirtyPercentSavings),
                missingValueWarning: summaryDataItem.missingValueWarning,
                missingPredictors: summaryDataItem.monthlyAnalysisCalculatedValues.missingPredictors
            }
        })
    }




    convertResults(startingUnit: string, endingUnit: string) {
        for (let i = 0; i < this.facilityMonthSummaries.length; i++) {
            this.facilityMonthSummaries[i].convertResults(startingUnit, endingUnit);
        }
        for (let i = 0; i < this.allFacilityAnalysisData.length; i++) {
            this.allFacilityAnalysisData[i].convertResults(startingUnit, endingUnit);
        }
    }
}
