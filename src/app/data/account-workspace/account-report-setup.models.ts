import { ReportType } from '@data/models/constantsAndTypes';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import { AnalysisReportSetup, BetterPlantsReportSetup, PerformanceReportSetup } from '@data/models/overview-report';
import { EmissionsSetupChanges } from './emissions-report-setup.models';
import { AccountSavingsReportSetup } from '@data/models/overview-report';
import { AnalysisTableColumns } from '@data/models/analysis';

export type PerformanceSetupChanges = Partial<Omit<PerformanceReportSetup, 'analysisItemId'>>;

export type BetterPlantsSetupChanges = {
  readonly [K in Exclude<keyof BetterPlantsReportSetup, 'analysisItemId'>]?: K extends 'includeFacilityNames' | 'includeAllYears' | 'includePerformanceTable' ? boolean : BetterPlantsReportSetup[K] | null;
};

export type ModelingSetupChanges = Partial<Pick<AnalysisReportSetup,
  'includeProblemsInformation' | 'includeExecutiveSummary' | 'includeDataValidationTables'>>;

export type ReportAnalysisSelection =
  | { readonly scope: 'account'; readonly analysisGuid: string }
  | { readonly scope: 'facility'; readonly facilityGuid: string; readonly analysisGuid: string };

/** Omitted fields are preserved; null explicitly clears the report's analysis link. */
export interface AccountReportSetupChanges {
  readonly name?: string;
  readonly startYear?: number | null;
  readonly endYear?: number | null;
  readonly endMonth?: number | null;
  readonly analysis?: ReportAnalysisSelection | null;
  readonly reportYear?: number | null;
  readonly baselineYear?: number | null;
  readonly betterClimate?: EmissionsSetupChanges;
  readonly betterPlants?: BetterPlantsSetupChanges;
  readonly modeling?: ModelingSetupChanges;
  readonly savings?: Partial<Omit<AccountSavingsReportSetup, 'analysisItemId' | 'analysisTableColumns'>> & {
    readonly analysisTableColumns?: Partial<AnalysisTableColumns>;
  };
  readonly performance?: PerformanceSetupChanges;
}
export interface AccountReportSetupResult {
  readonly report: IdbAccountReport;
  /** Selected durable analyses to publish, including unchanged records reused from storage. */
  readonly accountAnalyses: readonly IdbAccountAnalysisItem[];
}
export function accountReportAnalysisIsEligible(analysis: Pick<IdbAccountAnalysisItem, 'analysisCategory' | 'energyIsSource'>): boolean {
  return analysis.analysisCategory === 'water' || analysis.energyIsSource;
}
export function accountReportAnalysisSetupKey(type: ReportType) {
  switch (type) {
    case 'betterPlants': return 'betterPlantsReportSetup';
    case 'performance': return 'performanceReportSetup';
    case 'analysis': return 'analysisReportSetup';
    case 'accountSavings': return 'accountSavingsReportSetup';
    default: return undefined;
  }
}
export function accountReportAnalysisGuid(report: IdbAccountReport): string | undefined {
  const key = accountReportAnalysisSetupKey(report.reportType);
  return key ? report[key]?.analysisItemId : undefined;
}
