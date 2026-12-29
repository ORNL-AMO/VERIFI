import { AccountAndFacility } from "./accountAndFacility"
import { getNewIdbEntry, IdbEntry } from "./idbEntry";
import { DEFAULT_DATA_STALENESS_MONTHS } from "@domain/calculations/status-check-calculations/statusCheckModels";
import { StatusWarningDismissal } from "@data/models/status-warning-dismissal";



export interface IdbAccount extends IdbEntry, AccountAndFacility {
    portfolioFacilityOrder?: readonly string[],
    name: string,
    numberOfFacilities?: string,
    lastBackup?: Date,
    dataBackupFilePath?: string,
    dataBackupId?: string,
    archiveOption: 'always' | 'never' | 'justOnce' | 'skip',
    isSharedBackupFile?: boolean,
    sharedFileAuthor?: string
    deleteAccount?: boolean,
    sidebarFacilitiesOpen?: boolean,
    isBetterPlantsPartner?: boolean,
    assessmentReportVersion?: AssessmentReportVersion,
    sidebarCustomDataOpen?: boolean,
    toDoListOutdatedDays?: number
    migratedDates?: boolean,
    displayEmissions: boolean,
    isSingleFacilityCompany?: boolean,
    /** V1 warnings discarded for their current evidence occurrence. */
    statusWarningDismissals?: ReadonlyArray<StatusWarningDismissal>
}

export function getNewIdbAccount(): IdbAccount {
    let idbEntry: IdbEntry = getNewIdbEntry();
    const baselineYear = new Date().getFullYear();
    const targetYear = Math.min(baselineYear + 10, 2050);
    return {
        ...idbEntry,
        name: 'New Account',
        city: '',
        state: '',
        zip: undefined,
        country: 'US',
        address: '',
        size: 0,
        naics1: undefined,
        naics2: undefined,
        naics3: undefined,
        notes: '',
        // id: undefined,            
        unitsOfMeasure: 'Imperial',
        energyUnit: 'MMBtu',
        electricityUnit: 'kWh',
        volumeLiquidUnit: 'gal',
        volumeGasUnit: 'SCF',
        massUnit: 'lb',
        sustainabilityQuestions: {
            energyReductionGoal: true,
            energyReductionPercent: 25,
            energyReductionBaselineYear: baselineYear,
            energyReductionTargetYear: targetYear,
            energyIsAbsolute: false,
            greenhouseReductionGoal: false,
            greenhouseReductionPercent: 0,
            greenhouseReductionBaselineYear: baselineYear,
            greenhouseReductionTargetYear: targetYear,
            greenhouseIsAbsolute: true,
            waterReductionGoal: false,
            waterReductionPercent: 0,
            waterReductionBaselineYear: baselineYear,
            waterReductionTargetYear: targetYear,
            waterIsAbsolute: false
        },
        fiscalYear: 'calendarYear',
        fiscalYearMonth: 0,
        fiscalYearCalendarEnd: true,
        energyIsSource: true,
        contactName: undefined,
        contactEmail: undefined,
        contactPhone: undefined,
        archiveOption: 'skip',
        isSharedBackupFile: false,
        color: undefined,
        assessmentReportVersion: 'AR6',
        displayEmissions: false,
        isSingleFacilityCompany: false,
        statusWarningDismissals: [],
        expectedRangeSettings: { enabled: true },
        dataStalenessSettings: {
            enabled: true,
            thresholdMonths: DEFAULT_DATA_STALENESS_MONTHS
        }
    }
}

export type AssessmentReportVersion = 'AR4' | 'AR5' | 'AR6';
