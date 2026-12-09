import { IdbFacility } from '@data/models/idbModels/facility';
import { IdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import { FacilitySavingsResult } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { AnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { getMonthlyStartAndEndDate } from '@domain/calculations/shared-calculations/calculationsHelpers';
import { SavingsDocument, SavingsSection, savingsSection } from '@app/v1/reports/shared/savings/savings-document';
import { savingsPredictorSelections } from '@app/v1/reports/shared/savings/savings-columns';
import { analysisGroupIssues } from '@app/v1/reports/shared/analysis-checks/analysis-checks.models';
import { savingsDraft } from './savings-report-settings';
import { facilitySavingsPredictors } from './savings-predictors';

const monthAndYear = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });

export function facilitySavingsDocument(report: IdbFacilityReport, facility: IdbFacility, analysis: IdbAnalysisItem,
  results: FacilitySavingsResult, groupNames: Readonly<Record<string, string>>, checks: readonly AnalysisDataChecks[] = []): SavingsDocument {
  const settings = savingsDraft(report).settings;
  const category = analysis.analysisCategory === 'water' ? 'water' : 'energy';
  const unit = category === 'water' ? analysis.waterUnit : analysis.energyUnit;
  const basis = category === 'water' ? 'Water' : analysis.energyIsSource ? 'Source energy' : 'Site energy';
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
        result.summary, options, { ...display, group: result.group });
      if (section) sections.push(section);
    }
  }
  const modelIssues = checks.flatMap(check => check.groups.flatMap(group => {
    const { moderate, minor } = analysisGroupIssues(group);
    return moderate.length || minor.length ? [{ facility: facility.name, group: groupNames[group.group.idbGroupId] ?? 'Analysis group', moderate, minor }] : [];
  }));
  const previewSubtitle = [analysis.name, basis + ' (' + unit + ')'].join(' · ');
  const subtitle = [facility.name, previewSubtitle];
  const entries = sections.flatMap(section => section.entries);
  const fiscalLabel = (year: number) => facility.fiscalYear === 'nonCalendarYear' ? ' (FY ' + year + ')' : '';
  const annual = results.total.annual.at(-1);
  if (annual && entries.some(entry => entry.kind === 'table' && entry.period === 'annual')) {
    const { endDate } = getMonthlyStartAndEndDate(facility, analysis, undefined, annual.year);
    const cutoff = new Date(endDate.getFullYear(), endDate.getMonth() - 1, 1);
    subtitle.push('Annual through ' + monthAndYear.format(cutoff) + fiscalLabel(annual.year));
  }
  const monthly = results.total.monthly.at(-1);
  if (monthly && entries.some(entry => entry.kind === 'chart'
    || entry.kind === 'table' && (entry.period === 'monthly' || entry.view.rows.some(row => row.latestMonth)))) {
    subtitle.push('Monthly through ' + monthAndYear.format(monthly.date) + fiscalLabel(monthly.fiscalYear));
  }
  return { title: report.name, subtitle: subtitle.join(' · '),
    previewSubtitle, unit, category, sections, modelIssues };
}
