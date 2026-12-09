import { AnalysisGroup, MonthlyAnalysisSummary, MonthlyAnalysisSummaryData } from "@data/models/analysis";
import { CalanderizedMeter } from "@data/models/calanderization";
import { checkAnalysisValue, getLatestCompleteAnalysisYear, getMonthlyStartAndEndDate } from "../shared-calculations/calculationsHelpers";
import { MonthlyAnalysisSummaryDataClass } from "./monthlyAnalysisSummaryDataClass";
import { MonthlyGroupAnalysisClass } from "./monthlyGroupAnalysisClass";
import { IdbFacility } from "@data/models/idbModels/facility";
import { IdbPredictorData } from "@data/models/idbModels/predictorData";
import { IdbAnalysisItem } from "@data/models/idbModels/analysisItem";
import { checkSameMonth } from "@shared/meter-date-helpers";
import * as _ from 'lodash';
import { AnalysisCalculationOptions } from "./analysisCalculationOptions";

export class MonthlyAnalysisSummaryClass {

    bankedMonthlyAnalysisSummaryClass: MonthlyAnalysisSummaryClass
    lastBankedMonthSummaryData: MonthlyAnalysisSummaryDataClass;

    monthlyGroupAnalysisClass: MonthlyGroupAnalysisClass;
    monthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryDataClass>;
    group: AnalysisGroup;
    facility: IdbFacility;
    reportYear: number;
    constructor(selectedGroup: AnalysisGroup, analysisItem: IdbAnalysisItem, facility: IdbFacility, calanderizedMeters: Array<CalanderizedMeter>, accountPredictorEntries: Array<IdbPredictorData>, calculateAllMonthlyData: boolean, accountAnalysisItems: Array<IdbAnalysisItem>, options: AnalysisCalculationOptions = {}) {
        this.group = selectedGroup;
        this.facility = facility;
        this.setReportYear(options.reportYear, selectedGroup, calanderizedMeters, accountPredictorEntries, facility);

        if (analysisItem.hasBanking && this.group.applyBanking) {
            let bankedAnalysisItem: IdbAnalysisItem = accountAnalysisItems.find(item => {
                return item.guid == analysisItem.bankedAnalysisItemId
            });
            let bankedGroup: AnalysisGroup = bankedAnalysisItem.groups.find(group => {
                return group.idbGroupId == this.group.idbGroupId;
            });
            this.bankedMonthlyAnalysisSummaryClass = new MonthlyAnalysisSummaryClass(
                bankedGroup,
                bankedAnalysisItem,
                this.facility,
                calanderizedMeters,
                accountPredictorEntries,
                false,
                accountAnalysisItems,
                { reportYear: this.group.bankedAnalysisYear }
            );
            this.setBankedMonthlyAnalysisSummaryData(this.bankedMonthlyAnalysisSummaryClass, selectedGroup.bankedAnalysisYear);
        }
        this.monthlyGroupAnalysisClass = new MonthlyGroupAnalysisClass(
            selectedGroup,
            analysisItem,
            this.facility,
            calanderizedMeters,
            accountPredictorEntries,
            calculateAllMonthlyData,
            { reportYear: this.reportYear }
        );
        this.setMonthlyAnalysisSummaryData(analysisItem);
    }

    setReportYear(reportYear: number | undefined, selectedGroup: AnalysisGroup, calanderizedMeters: Array<CalanderizedMeter>, predictorData: Array<IdbPredictorData>, facility: IdbFacility) {
        this.reportYear = reportYear ?? getLatestCompleteAnalysisYear([selectedGroup], calanderizedMeters, predictorData, [facility]);
    }

    setMonthlyAnalysisSummaryData(analysisItem: IdbAnalysisItem) {
        let baselineActualSummaryData: Array<MonthlyAnalysisSummaryDataClass>;

        this.monthlyAnalysisSummaryData = new Array();
        let startDate: Date;
        if (this.monthlyGroupAnalysisClass.bankedAnalysisDate) {
            startDate = new Date(this.monthlyGroupAnalysisClass.bankedAnalysisDate);
            //needed for baseline energy use or original baseline year
            let tempAnalysisItem: IdbAnalysisItem = { ...analysisItem };
            tempAnalysisItem.hasBanking = false;
            let monthlyStartAndEndDate: { baselineDate: Date, endDate: Date, bankedAnalysisDate: Date } = getMonthlyStartAndEndDate(this.facility, tempAnalysisItem, this.group, this.reportYear);
            let baselineDate: Date = new Date(monthlyStartAndEndDate.baselineDate);
            let baselineYearEndDate: Date = new Date(baselineDate);
            baselineYearEndDate.setFullYear(baselineYearEndDate.getFullYear() + 1);
            baselineActualSummaryData = new Array();
            while (baselineDate < baselineYearEndDate) {
                let monthlyAnalysisSummaryDataClass: MonthlyAnalysisSummaryDataClass = new MonthlyAnalysisSummaryDataClass(this.monthlyGroupAnalysisClass, baselineDate, baselineActualSummaryData, this.facility, this.lastBankedMonthSummaryData, undefined);
                baselineActualSummaryData.push(monthlyAnalysisSummaryDataClass);
                let currentMonth: number = baselineDate.getMonth()
                let nextMonth: number = currentMonth + 1;
                baselineDate = new Date(baselineDate.getFullYear(), nextMonth, 1);
            }
        } else {
            startDate = new Date(this.monthlyGroupAnalysisClass.baselineDate);
        }
        while (startDate < this.monthlyGroupAnalysisClass.endDate) {
            let monthlyAnalysisSummaryDataClass: MonthlyAnalysisSummaryDataClass = new MonthlyAnalysisSummaryDataClass(this.monthlyGroupAnalysisClass, startDate, this.monthlyAnalysisSummaryData, this.facility, this.lastBankedMonthSummaryData, baselineActualSummaryData)
            this.monthlyAnalysisSummaryData.push(monthlyAnalysisSummaryDataClass);
            let currentMonth: number = startDate.getMonth()
            let nextMonth: number = currentMonth + 1;
            startDate = new Date(startDate.getFullYear(), nextMonth, 1);
        }
    }

    setBankedMonthlyAnalysisSummaryData(bankedMonthlyGroupAnalysisClass: MonthlyAnalysisSummaryClass, bankedAnalysisYear: number) {
        let bankedMonthlyAnalysisSummaryData = bankedMonthlyGroupAnalysisClass.monthlyAnalysisSummaryData;
        let previousYearMonthlySummaryData: Array<MonthlyAnalysisSummaryDataClass> = bankedMonthlyAnalysisSummaryData.filter(data => {
            return data.fiscalYear == bankedAnalysisYear;
        });
        this.lastBankedMonthSummaryData = _.maxBy(previousYearMonthlySummaryData, (summaryData: MonthlyAnalysisSummaryDataClass) => {
            return new Date(summaryData.date)
        });
    }

    getResults(): MonthlyAnalysisSummary {
        let unbankedMonthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData> = this.getUnbankedMonthlyAnalysisSummaryData();
        let bankedMonthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData> = this.getBankedMonthlyAnalysisSummaryData();
        return {
            predictorVariables: this.monthlyGroupAnalysisClass.predictorVariables,
            monthlyAnalysisSummaryData: this.getMonthlyAnalysisSummaryData(unbankedMonthlyAnalysisSummaryData, bankedMonthlyAnalysisSummaryData),
            unbankedMonthlyAnalysisSummaryData: unbankedMonthlyAnalysisSummaryData,
            bankedMonthlyAnalysisSummaryData: bankedMonthlyAnalysisSummaryData,
            modelYear: undefined,
            group: this.group
        }
    }

    getFacilityMonthlyData(): Array<MonthlyAnalysisSummaryDataClass> {
        const current = this.monthlyAnalysisSummaryData;
        if (!this.bankedMonthlyAnalysisSummaryClass) return current;
        const boundary = current[0]?.date ?? this.monthlyGroupAnalysisClass.endDate;
        const banked = this.bankedMonthlyAnalysisSummaryClass.getFacilityMonthlyData()
            .filter(row => new Date(row.date) < new Date(boundary));
        return [...banked, ...current];
    }


    getMonthlyAnalysisSummaryData(unbankedMonthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData>, bankedMonthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData>): Array<MonthlyAnalysisSummaryData> {
        if (bankedMonthlyAnalysisSummaryData && bankedMonthlyAnalysisSummaryData.length > 0) {
            if (unbankedMonthlyAnalysisSummaryData.length === 0) {
                const endDate = this.monthlyGroupAnalysisClass.endDate;
                return bankedMonthlyAnalysisSummaryData.filter(row => new Date(row.date) < endDate);
            }
            let startUnbankedDate: Date = new Date(unbankedMonthlyAnalysisSummaryData[0].date);
            let startBankedDate: Date = new Date(bankedMonthlyAnalysisSummaryData[0].date);
            let combinedData: Array<MonthlyAnalysisSummaryData> = new Array();
            while (startBankedDate < startUnbankedDate) {
                let bankedData: MonthlyAnalysisSummaryData = bankedMonthlyAnalysisSummaryData.find(data => {
                    return checkSameMonth(new Date(data.date), startBankedDate);
                });
                bankedData.isBanked = true;
                combinedData.push(bankedData);
                let currentMonth: number = startBankedDate.getMonth()
                let nextMonth: number = currentMonth + 1;
                startBankedDate = new Date(startBankedDate.getFullYear(), nextMonth, 1);
            }
            unbankedMonthlyAnalysisSummaryData.forEach(data => {
                combinedData.push(data);
            });
            return combinedData;
        } else {
            return unbankedMonthlyAnalysisSummaryData;
        }
    }

    getUnbankedMonthlyAnalysisSummaryData(): Array<MonthlyAnalysisSummaryData> {
        return this.monthlyAnalysisSummaryData.map(summaryDataItem => {
            return {
                date: summaryDataItem.date,
                energyUse: summaryDataItem.energyUse,
                modeledEnergy: summaryDataItem.modeledEnergy,
                adjusted: summaryDataItem.monthlyAnalysisRollingValues.adjusted,
                baselineAdjustmentForNormalization: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.baselineAdjustmentForNormalization),
                baselineAdjustmentForOtherV2: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.baselineAdjustmentForOtherV2),
                baselineAdjustment: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.baselineAdjustment),
                predictorUsage: summaryDataItem.predictorUsage,
                fiscalYear: summaryDataItem.fiscalYear,
                group: summaryDataItem.group,
                SEnPI: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.SEnPI),
                savings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.savings),
                percentSavingsComparedToBaseline: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.percentSavingsComparedToBaseline) * 100,
                yearToDateSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.yearToDateSavings),
                yearToDatePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.yearToDatePercentSavings) * 100,
                rollingSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.rollingSavings),
                rolling12MonthImprovement: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.rolling12MonthImprovement) * 100,
                modelYearDataAdjustment: summaryDataItem.modelYearDataAdjustment,
                dataAdjustment: summaryDataItem.dataAdjustment,
                baselineAdjustmentInput: summaryDataItem.baselineAdjustmentInput,
                isBanked: summaryDataItem.isBankedAnalysis,
                isIntermediateBanked: summaryDataItem.isBankedAnalysis,
                savingsBanked: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.savingsBanked),
                savingsUnbanked: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.savingsUnbanked),
                fivePercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.fivePercentTarget),
                tenPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.tenPercentTarget),
                fifteenPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.fifteenPercentTarget),
                twentyPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.twentyPercentTarget),
                twentyFivePercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.twentyFivePercentTarget),
                rollingActual: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.rollingActual),
                fivePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.fivePercentSavings),
                tenPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.tenPercentSavings),
                twentyFivePercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.twentyFivePercentSavings),
                twentyPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.twentyPercentSavings),
                fifteenPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.fifteenPercentSavings),
                thirtyPercentTarget: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.thirtyPercentTarget),
                thirtyPercentSavings: checkAnalysisValue(summaryDataItem.monthlyAnalysisRollingValues.thirtyPercentSavings),
                missingValueWarning: summaryDataItem.missingValueWarning,
                missingPredictors: summaryDataItem.missingPredictors
            }
        })
    }

    getBankedMonthlyAnalysisSummaryData(): Array<MonthlyAnalysisSummaryData> {
        if (this.bankedMonthlyAnalysisSummaryClass) {
            let monthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData> = this.bankedMonthlyAnalysisSummaryClass.getResults().monthlyAnalysisSummaryData;
            return monthlyAnalysisSummaryData.map(data => {
                data.isBanked = true;
                return data;
            })
        } else {
            return [];
        }
    }
}
