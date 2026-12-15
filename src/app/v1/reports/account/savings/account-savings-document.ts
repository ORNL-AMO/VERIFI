import { savingsCoverage } from '@app/v1/reports/shared/savings/savings-coverage';
import { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { IdbAccountReport } from '@data/models/idbModels/accountReport';
import { AccountSavingsResult } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { SavingsSummary } from '@domain/calculations/savings-report-calculations/shared/savings-report';
import { AnalysisDataChecks } from '@domain/reports/analysis-data-checks';
import { SavingsDocument, SavingsSection, savingsSection } from '@app/v1/reports/shared/savings/savings-document';
import { annualSavingsCharts } from '@app/v1/reports/shared/savings/savings-charts';
import { performanceReportEntries } from '@app/v1/reports/shared/performance/performance-report-presentation';
import { analysisGroupIssues } from '@app/v1/reports/shared/analysis-checks/analysis-checks.models';
import { accountSavingsSettings } from './savings-report-settings';

export function accountSavingsDocument(report: IdbAccountReport, snapshot: AccountWorkspaceSnapshot,
  results: AccountSavingsResult, checks: readonly AnalysisDataChecks[] = []): SavingsDocument {
  const settings = accountSavingsSettings(report.accountSavingsReportSetup);
  const analysis = snapshot.accountAnalyses.find(item => item.guid === settings.analysisItemId)!;
  const category = analysis.analysisCategory === 'water' ? 'water' : 'energy';
  const unit = category === 'water' ? analysis.waterUnit : analysis.energyUnit;
  const selected = analysis.facilityAnalysisItems.flatMap(link => snapshot.facilityAnalyses.filter(item => item.guid === link.analysisItemId && item.facilityId === link.facilityId));
  const basis = category === 'water' ? 'Water' : analysis.energyIsSource ? 'Source energy' : 'Site energy';
  const columns: typeof settings.analysisTableColumns = { ...settings.analysisTableColumns, productionVariables: false, predictors: [] };
  const display = (calendar: typeof snapshot.account | typeof snapshot.facilities[number], analyses = selected) => ({
    category, unit, calendar, banking: analyses.some(item => item.hasBanking), columns
  } as const);
  const sections: SavingsSection[] = [];
  const append = (id: string, title: string, summary: SavingsSummary, annualTable: boolean, annualCharts: boolean,
    monthlyTable: boolean, monthlyCharts: boolean, context: ReturnType<typeof display>) => {
    const section = savingsSection(id, title, summary, { annualTable, monthlyTable, monthlyCharts, rollingConsumption: false, rollingSavings: false }, context);
    const entries = [...(section?.entries ?? [])];
    if (annualCharts) entries.splice(annualTable ? 1 : 0, 0, ...(summary.annual.length ? annualSavingsCharts(summary.annual, unit)
      : [{ kind: 'notice' as const, id: 'annual-empty', message: 'No annual values are available for the charts.' }]));
    if (entries.length) sections.push({ id, title, entries });
  };
  if (settings.includeAnnualResults) append('account', 'Account results', results.total,
    settings.includeAnnualResultsTable, settings.includeAnnualResultsGraph, settings.includeAccountMonthlyTable, settings.includeAccountMonthlyResults, display(snapshot.account));
  if (settings.includeFacilityResults) for (const row of results.facilities) {
    const facility = snapshot.facilities.find(item => item.guid === row.facilityGuid), linked = selected.find(item => item.guid === row.analysisGuid);
    if (facility && linked) append('facility-' + facility.guid, facility.name, row.summary, settings.includeFacilityResultsTable,
      settings.includeFacilityResultsGraph, false, settings.includeFacilityMonthlyResultsGraph, display(facility, [linked]));
  }
  const names = Object.fromEntries(snapshot.facilities.map(item => [item.guid, item.name]));
  if (settings.includePerformanceResults) {
    const units = Object.fromEntries(selected.map(item => [item.facilityId, category === 'water' ? item.waterUnit : item.energyUnit]));
    const goal = category === 'water' ? snapshot.account.sustainabilityQuestions.waterReductionPercent
      : snapshot.account.sustainabilityQuestions.energyReductionPercent;
    const entries = performanceReportEntries(results.performance, settings, names, units, goal);
    if (entries.length) sections.push({ id: 'performance', title: 'Facility performance analysis', entries });
  }
  const groupNames = Object.fromEntries(snapshot.meterGroups.map(item => [item.guid, item.name]));
  const modelIssues = checks.flatMap(check => check.groups.flatMap(group => {
    const { moderate, minor } = analysisGroupIssues(group);
    return moderate.length || minor.length ? [{ facility: names[group.facilityGuid] ?? 'Facility', group: groupNames[group.group.idbGroupId] ?? 'Analysis group', moderate, minor }] : [];
  }));
  const previewSubtitle = analysis.name + ' \u00b7 ' + basis + ' (' + unit + ')';
  const coverage = savingsCoverage(results.total, snapshot.account, analysis, sections);
  return { title: report.name, accountName: snapshot.account.name, previewSubtitle,
    subtitle: [snapshot.account.name, previewSubtitle, ...coverage].filter(Boolean).join(' \u00b7 '), unit, category, sections, modelIssues };
}
