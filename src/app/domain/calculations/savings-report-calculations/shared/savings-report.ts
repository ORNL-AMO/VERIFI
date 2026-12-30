import { AnnualAnalysisSummary, MonthlyAnalysisSummaryData } from "@data/models/analysis";
import type { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { IdbAccount } from '@data/models/idbModels/account';
import type { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { getMonthlyStartAndEndDate } from '../../shared-calculations/calculationsHelpers';

export interface SavingsPeriod {
    readonly endMonth: number;
    readonly endYear: number;
}

export interface SavingsSummary {
    readonly annual: readonly AnnualAnalysisSummary[];
    readonly monthly: readonly MonthlyAnalysisSummaryData[];
    readonly latestMonth?: MonthlyAnalysisSummaryData;
}

export function validSavingsEndMonth(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 11;
}

export function validSavingsEndYear(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1800 && value <= 9999;
}

export function savingsPeriodEndsBeforeBaseline(facility: IdbFacility | IdbAccount, analysis: IdbAnalysisItem | IdbAccountAnalysisItem,
    period: { readonly endMonth: number | null; readonly endYear: number | null }): boolean {
    if (!validSavingsEndYear(period?.endYear) || !validSavingsEndYear(analysis.baselineYear)) return false;
    if (period.endYear < analysis.baselineYear) return true;
    if (!validSavingsEndMonth(period.endMonth) || period.endMonth === 11) return false;
    const { baselineDate } = getMonthlyStartAndEndDate(facility, analysis, undefined, period.endYear);
    return new Date(period.endYear, period.endMonth, 1) < baselineDate;
}

export function getSavingsReportAnnualAnalysisSummaries(annualAnalysisSummaryData: Array<AnnualAnalysisSummary>, endMonth: number, endYear: number): Array<AnnualAnalysisSummary> {
    if (endMonth != 11) {
        //savings report ends mid-year, remove partial year summary
        return annualAnalysisSummaryData.filter((summary: AnnualAnalysisSummary) => {
            return summary.year != endYear;
        });
    } else {
        //savings report ends at year-end, keep all summaries
        return annualAnalysisSummaryData;
    }
}

export function getSavingsReportMonthlyAnalysisSummaryData(monthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData>, endMonth: number, endYear: number): Array<MonthlyAnalysisSummaryData> {
    if (endMonth != 11) {
        //savings report ends mid-year, remove monthly data past end month
        return monthlyAnalysisSummaryData.filter((summary: MonthlyAnalysisSummaryData) => {
            let date: Date = new Date(summary.date);
            if (date.getFullYear() < endYear) {
                return true;
            } else if (date.getFullYear() == endYear) {
                return date.getMonth() <= endMonth;
            }
            return false;
        });
    } else {
        //savings report ends at year-end, keep all summaries
        return monthlyAnalysisSummaryData;
    }
}

export function getLatestMonthSummary(monthlyAnalysisSummaryData: Array<MonthlyAnalysisSummaryData>): MonthlyAnalysisSummaryData {
    return monthlyAnalysisSummaryData[monthlyAnalysisSummaryData.length - 1];
}
