import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { AnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { Months } from '@shared/form-data/months';
import { SavingsDocument, SavingsSection, savingsSection } from '@app/v1/reports/shared/savings/savings-document';
import { savingsPredictorSelections } from '@app/v1/reports/shared/savings/savings-columns';
import { analysisGroupIssues } from '@app/v1/reports/shared/analysis-checks/analysis-checks.models';
import { savingsDraft } from './savings-report-settings';
import { facilitySavingsPredictors } from './savings-predictors';

export function facilitySavingsDocument(report: IdbFacilityReport, facility: IdbFacility, analysis: IdbAnalysisItem,
  results: FacilitySavingsResult, groupNames: Readonly<Record<string, string>>, checks: readonly AnalysisDataChecks[] = []): SavingsDocument {
  const settings = savingsDraft(report).settings;
  const category = analysis.analysisCategory === 'water' ? 'water' : 'energy';
  const unit = category === 'water' ? analysis.waterUnit : analysis.energyUnit;
  const basis = category === 'water' ? 'Water' : analysis.energyIsSource ? 'Source energy' : 'Site energy';
  const month = Months.find(option => option.monthNumValue === settings.endMonth)?.name;
  const period = [month, (facility.fiscalYear === 'nonCalendarYear' ? 'FY ' : '') + settings.endYear].filter(Boolean).join(' ');
  const columns = { ...settings.analysisTableColumns,
    predictors: savingsPredictorSelections(facilitySavingsPredictors(analysis), settings.analysisTableColumns) };
  const display = { category, unit, columns, calendar: facility, banking: analysis.hasBanking } as const;
  const sections: SavingsSection[] = [];
  if (settings.facilityAnnualResults) {
    const section = savingsSection('facility', 'Facility results', results.total, {
      annualTable: settings.facilityAnnualResultsTable,
      monthlyTable: settings.facilityMonthlyResults && settings.facilityMonthlyResultsTable,
      monthlyCharts: settings.facilityMonthlyResults && settings.facilityMonthlyResultsGraphs,
      rollingConsumption: settings.facilityMonthlyResults && settings.facilityTrailingTwelveMonthsConsumption,
      rollingSavings: settings.facilityMonthlyResults && settings.facilityTrailingTwelveMonthsSavings
    }, display);
    if (section) sections.push(section);
  }
  if (settings.groupReports) {
    const options = {
      annualTable: settings.groupAnnualResultsTable,
      monthlyTable: settings.groupMonthlyResults && settings.groupMonthlyResultsTable,
      monthlyCharts: settings.groupMonthlyResults && settings.groupMonthlyResultsGraphs,
      rollingConsumption: settings.groupMonthlyResults && settings.groupTrailingTwelveMonthsConsumption,
      rollingSavings: settings.groupMonthlyResults && settings.groupTrailingTwelveMonthsSavings
    };
    const byGroup = new Map(results.groups.map(item => [item.group.idbGroupId, item]));
    for (const group of analysis.groups) {
      const result = byGroup.get(group.idbGroupId);
      if (!result) continue;
      const section = savingsSection('group-' + group.idbGroupId, groupNames[group.idbGroupId] ?? 'Analysis group',
        result.summary, options, { ...display, group });
      if (section) sections.push(section);
    }
  }
  const modelIssues = checks.flatMap(check => check.groups.flatMap(group => {
    const { moderate, minor } = analysisGroupIssues(group);
    return moderate.length || minor.length ? [{ facility: facility.name, group: groupNames[group.group.idbGroupId] ?? 'Analysis group', moderate, minor }] : [];
  }));
  const previewSubtitle = [analysis.name, basis + ' (' + unit + ')'].join(' · ');
  return { title: report.name, subtitle: [facility.name, previewSubtitle, 'Through ' + period].join(' · '),
    previewSubtitle, unit, category, sections, modelIssues };
}
