import { IdbAccount } from "./account";
import { IdbFacility } from "./facility";
import { getNewIdbEntry, IdbEntry } from "./idbEntry";
import { IdbUtilityMeterGroup } from "./utilityMeterGroup";
import { AccountSavingsReportSetup, AnalysisReportSetup, BetterClimateReportSetup, BetterPlantsReportSetup, DataOverviewReportSetup, PerformanceReportSetup } from '../overview-report';
import { ReportType } from "../constantsAndTypes";

export interface IdbAccountReport extends IdbEntry {
    id?: number,
    guid: string,
    accountId: string,
    overviewReportId?: string,
    baselineYear: number,
    reportYear: number,
    startMonth: number,
    startYear: number,
    endMonth: number,
    endYear: number,
    name: string,
    checked?: boolean,
    reportType: ReportType,
    betterPlantsReportSetup: BetterPlantsReportSetup,
    dataOverviewReportSetup: DataOverviewReportSetup,
    performanceReportSetup: PerformanceReportSetup,
    betterClimateReportSetup: BetterClimateReportSetup,
    analysisReportSetup: AnalysisReportSetup,
    accountSavingsReportSetup: AccountSavingsReportSetup
}

export function accountReportReferencesAnalysis(report: IdbAccountReport, analysisGuid: string): boolean {
    if (report.reportType === 'betterPlants') {
        return report.betterPlantsReportSetup?.analysisItemId === analysisGuid;
    }
    if (report.reportType === 'performance') {
        return report.performanceReportSetup?.analysisItemId === analysisGuid;
    }
    if (report.reportType === 'analysis') {
        return report.analysisReportSetup?.analysisItemId === analysisGuid;
    }
    if (report.reportType === 'accountSavings') {
        return report.accountSavingsReportSetup?.analysisItemId === analysisGuid;
    }
    return false;
}

export function getNewIdbAccountReport(account: IdbAccount, facilities: Array<IdbFacility>, groups: Array<IdbUtilityMeterGroup>): IdbAccountReport {
    let idbEntry: IdbEntry = getNewIdbEntry();
    return {
        ...idbEntry,
        accountId: account.guid,
        name: 'Account Report',
        reportType: undefined,
        reportYear: undefined,
        baselineYear: undefined,
        startYear: undefined,
        startMonth: undefined,
        endYear: undefined,
        endMonth: undefined,
        checked: false,
        betterPlantsReportSetup: {
            analysisItemId: undefined,
            includeFacilityNames: true,
            modificationNotes: undefined,
            baselineAdjustmentNotes: undefined,
        },
        dataOverviewReportSetup: {
            energyIsSource: account.energyIsSource,
            emissionsDisplay: 'location',
            includeMap: true,
            includeFacilityTable: true,
            includeFacilityDonut: true,
            includeUtilityTable: true,
            includeStackedBarChart: true,
            includeMonthlyLineChart: true,
            includeCostsSection: true,
            includeEmissionsSection: account.displayEmissions,
            includeEnergySection: true,
            includeWaterSection: true,
            includeAllMeterData: true,
            includedFacilities: facilities.map(facility => {
                return {
                    facilityId: facility.guid,
                    included: true,
                    includedGroups: getFacilityGroups(facility.guid, groups)
                }
            }),
            includeAccountReport: true,
            includeFacilityReports: true,
            includeMeterUsageStackedLineChart: true,
            includeMeterUsageTable: true,
            includeMeterUsageDonut: true,
            includeUtilityTableForFacility: true,
            includeAnnualBarChart: true,
            includeMonthlyLineChartForFacility: true
        },
        performanceReportSetup: {
            analysisItemId: undefined,
            includeOverview: true,
            includeOverviewMetrics: true,
            includeOverviewContributions: true,
            includeOverviewWaterfall: true,
            includeOverviewRankedChart: true,
            includeUtilityTable: true,
            includeUtilitySavingsChart: true,
            includeUtilityContributionChart: true,
            includeFacilityTable: true,
            includeFacilitySavingsChart: true,
            includeFacilityContributionChart: true,
            includeFacilityRankings: true,
            includeFacilityHeatmap: true,
            includeFacilityFocusedTrend: true,
            includeGroupTable: true,
            includeGroupSavingsChart: true,
            includeGroupContributionChart: true,
            includeGroupRankings: true,
            includeGroupBreakdown: true,
            includeGroupRankedChart: true,
            includeFacilityPerformanceDetails: true,
            includeUtilityPerformanceDetails: true,
            includeGroupPerformanceDetails: false,
            groupPerformanceByYear: false,
            includeTopPerformersTable: true,
            numberOfTopPerformers: 5,
            includeActual: false,
            includeAdjusted: true,
            includeContribution: true,
            includeSavings: true,
        },
        betterClimateReportSetup: getEmissionsReportSetup(facilities, groups),
        analysisReportSetup: {
            analysisItemId: undefined,
            includeProblemsInformation: true,
            includeExecutiveSummary: true,
            includeDataValidationTables: true
        },
        accountSavingsReportSetup: getAccountSavingsReportSetup()
    }
}

export function getFacilityGroups(facilityId: string, groups: Array<IdbUtilityMeterGroup>): Array<{ groupId: string, include: boolean }> {
    let facilityGroups: Array<{ groupId: string, include: boolean }> = new Array();
    groups.forEach(group => {
        if (group.facilityId == facilityId) {
            facilityGroups.push({
                groupId: group.guid,
                include: true
            });
        }
    });
    return facilityGroups;
}

/** Resolve saved Emissions settings without persisting defaults or discarding unknown fields. */
export function resolveEmissionsReportSetup(settings?: Partial<BetterClimateReportSetup> | null): BetterClimateReportSetup {
    return { ...getEmissionsReportSetup(), ...settings };
}

/** Defaults for a new report, optionally including its current facility groups. */
export function getEmissionsReportSetup(facilities: IdbFacility[] = [], groups: IdbUtilityMeterGroup[] = []): BetterClimateReportSetup {
    return {
        emissionsDisplay: 'location',
        initiativeNotes: [],
        includePortfolioInformation: true,
        includeAbsoluteEmissions: true,
        includeGHGEmissionsReductions: true,
        includePortfolioEnergyUse: true,
        includeCalculationsForGraphs: false,
        includeFacilitySummaries: true,
        numberOfTopPerformers: 5,
        skipIntermediateYears: false,
        includeEmissionsInTables: true,
        includePercentReductionsInTables: true,
        includePercentContributionsInTables: true,
        includeVehicleEnergyUse: true,
        includeStationaryEnergyUse: true,
        selectMeterData: false,
        includedFacilityGroups: facilities.map(facility => {
            return {
                facilityId: facility.guid,
                include: true,
                groups: getFacilityGroups(facility.guid, groups)
            }
        }),
    };
}

export function getAccountSavingsReportSetup(): AccountSavingsReportSetup {
    return {
            analysisItemId: undefined,
            includeAnnualResults: true,
            includeAnnualResultsTable: true,
            includeAnnualResultsGraph: true,
            includeAccountMonthlyTable: true,
            includeAccountMonthlyResults: true,
            includeFacilityResults: true,
            includeFacilityResultsTable: true,
            includeFacilityResultsGraph: true,
            includeFacilityMonthlyResultsGraph: true,
            includePerformanceResults: true,
            includePerformanceResultsTable: true,
            includePerformanceResultsGraph: true,
            includePerformanceActual: true,
            includePerformanceAdjusted: true,
            includePerformanceContribution: true,
            includePerformanceSavings: true,
            numberOfTopPerformers: 5,
            analysisTableColumns: {
                incrementalImprovement: false,
                SEnPI: false,
                savings: false,
                percentSavingsComparedToBaseline: false,
                yearToDateSavings: false,
                yearToDatePercentSavings: false,
                rollingSavings: false,
                rolling12MonthImprovement: false,
                productionVariables: false,
                energy: true,
                actualEnergy: true,
                modeledEnergy: true,
                adjusted: true,
                baselineAdjustmentForNormalization: true,
                baselineAdjustmentForOther: true,
                baselineAdjustment: true,
                totalSavingsPercentImprovement: true,
                annualSavingsPercentImprovement: true,
                cummulativeSavings: true,
                newSavings: true,
                predictors: [],
                predictorGroupId: undefined,
                bankedSavings: false,
                savingsUnbanked: false
            }
        };
}
