import { AnalysisTableColumns } from '@data/models/analysis';
import { BackupFile } from '@data/models/backup-file';
import { IdbAccountReport, getNewIdbAccountReport, resolveEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { IdbFacilityReport, getDataQualityReportSettings } from '@data/models/idbModels/facilityReport';

export function prepareProductionReports(source: BackupFile, warnings: string[]):
  Pick<BackupFile, 'accountReports' | 'facilityReports'> {
  const facilityNames = new Map(source.facilities.map(facility => [facility.guid, facility.name]));
  const facilityAnalyses = new Map(source.facilityAnalysisItems.map(analysis => [analysis.guid, analysis.facilityId]));
  const accountAnalyses = new Set(source.accountAnalysisItems.map(analysis => analysis.guid));
  const accountReports: IdbAccountReport[] = [];
  const facilityReports: IdbFacilityReport[] = [];

  for (const report of source.accountReports) {
    const label = `Account report “${report.name}”`;
    const setup = report.dataOverviewReportSetup;
    if (report.accountId !== source.account.guid || (report.reportType === 'dataOverview' && !setup?.includeAllMeterData)
      || (report.reportType === 'betterPlants' && !report.betterPlantsReportSetup)
      || (report.reportType === 'performance' && !report.performanceReportSetup)) {
      warnings.push(`${label} is omitted. Recreate it in production.`);
      continue;
    }

    // Production restores facility IDs for Overview reports but leaves their nested meter-group IDs unchanged.
    const overview = setup ?? getNewIdbAccountReport(source.account, source.facilities, []).dataOverviewReportSetup;
    const copy = {
      ...report,
      dataOverviewReportSetup: {
        ...overview,
        includedFacilities: (overview.includedFacilities ?? [])
          .filter(facility => facilityNames.has(facility.facilityId))
          .map(facility => ({ ...facility, includedGroups: [] }))
      }
    };
    if (report.reportType === 'dataOverview' && overview.includedFacilities?.some(facility => facility.includedGroups?.length)) {
      warnings.push(`${label} keeps all-meter-data scope. Recreate it in production to choose individual meter groups.`);
    }
    if (report.reportType === 'betterClimate') {
      copy.betterClimateReportSetup = resolveEmissionsReportSetup(report.betterClimateReportSetup);
    }
    if (report.reportType === 'analysis' && report.analysisReportSetup?.analysisItemId) {
      copy.analysisReportSetup = { ...report.analysisReportSetup, analysisItemId: undefined };
      warnings.push(`${label} needs its account analysis selected again in production.`);
    }
    if (report.reportType === 'accountSavings' && report.accountSavingsReportSetup) {
      const { analysisItemId, analysisTableColumns } = report.accountSavingsReportSetup;
      if (analysisItemId || hasTableSelections(analysisTableColumns)) {
        copy.accountSavingsReportSetup = {
          ...report.accountSavingsReportSetup,
          analysisItemId: undefined,
          analysisTableColumns: resetTableSelections(analysisTableColumns)
        };
        warnings.push(`${label} needs its account analysis and any custom predictor columns selected again in production.`);
      }
    }
    const mappedAnalysisId = report.reportType === 'performance' ? report.performanceReportSetup.analysisItemId
      : report.reportType === 'betterPlants' ? report.betterPlantsReportSetup.analysisItemId : undefined;
    if (mappedAnalysisId && !accountAnalyses.has(mappedAnalysisId)) {
      warnings.push(`${label} needs a valid account analysis selected in production.`);
    }
    accountReports.push(copy);
  }

  for (const report of source.facilityReports) {
    const facilityName = facilityNames.get(report.facilityId);
    const label = `Facility report “${report.name}”${facilityName ? ` in ${facilityName}` : ''}`;
    const overview = report.dataOverviewReportSettings;
    const costs = report.costSavingsReportSettings;
    if (!facilityNames.has(report.facilityId) || report.accountId !== source.account.guid
      || (report.facilityReportType === 'overview' && !overview?.includeAllMeterData)
      || (report.facilityReportType === 'costSavings' && (!costs
        || Object.keys(costs.groupUnits ?? {}).length || Object.keys(costs.unitCostTable ?? {}).length
        || Object.keys(costs.calendarizedMetersActualCost ?? {}).length))) {
      warnings.push(`${label} is omitted. Recreate it in production.`);
      continue;
    }
    const copy = { ...report };
    if (overview) {
      copy.dataOverviewReportSettings = { ...overview, includedGroups: [] };
      if (report.facilityReportType === 'overview' && overview.includedGroups?.length) {
        warnings.push(`${label} keeps all-meter-data scope. Recreate it in production to choose individual meter groups.`);
      }
    }

    if (report.facilityReportType === 'analysis' && report.analysisReportSettings) {
      const { facilityGroupContributions, facilityGroupContributionsTable, facilityGroupContributionsGraphs,
        ...analysisSettings } = report.analysisReportSettings;
      copy.analysisReportSettings = analysisSettings;
      if (facilityGroupContributions) {
        warnings.push(`${label} omits its v1 group contribution section. Use the full v1 backup to keep that section.`);
      }
    }

    if (report.facilityReportType === 'dataQuality') {
      const quality = { ...getDataQualityReportSettings(), ...report.dataQualityReportSettings };
      copy.dataQualityReportSettings = {
        ...quality,
        missingSelection: true,
        selectedAnalysisItemId: undefined,
        selectedMeterIds: [],
        selectedPredictorIds: []
      };
      if (quality.selectedAnalysisItemId || quality.selectedMeterIds?.length || quality.selectedPredictorIds?.length) {
        warnings.push(`${label} needs its analysis, meters, or predictors selected again in production.`);
      }
    }

    const table = report.facilityReportType === 'analysis' ? report.analysisReportSettings
      : report.facilityReportType === 'savings' ? report.savingsReportSettings : undefined;
    if (hasTableSelections(table?.analysisTableColumns)) {
      const analysisTableColumns = resetTableSelections(table.analysisTableColumns);
      if (report.facilityReportType === 'analysis') {
        copy.analysisReportSettings = { ...copy.analysisReportSettings, analysisTableColumns };
      } else {
        copy.savingsReportSettings = { ...report.savingsReportSettings, analysisTableColumns };
      }
      warnings.push(`${label} needs its custom predictor columns selected again in production.`);
    }
    if (report.analysisItemId && facilityAnalyses.get(report.analysisItemId) !== report.facilityId) {
      copy.analysisItemId = undefined;
      warnings.push(`${label} needs a valid facility analysis selected in production.`);
    }
    facilityReports.push(copy);
  }
  return { accountReports, facilityReports };
}

function hasTableSelections(columns?: AnalysisTableColumns): boolean {
  return !!(columns?.predictorGroupId || columns?.predictors?.length);
}

function resetTableSelections(columns?: AnalysisTableColumns): AnalysisTableColumns | undefined {
  return columns && { ...columns, predictorGroupId: undefined, predictors: [] };
}
