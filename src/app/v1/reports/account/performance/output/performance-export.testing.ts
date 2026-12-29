import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculatePerformanceReport } from '@domain/reports/performance-report-calculation';
import { performanceDraft } from '../editing/performance-editor.service';
import { performanceContentPresetChanges } from '../setup/performance-content-options';
import { performanceDocumentSections } from '../performance-document.view';
import { performanceOverview } from '../overview/performance-overview.view';
import { PerformanceExportSnapshot } from './performance-report-pdf';

export function performanceExportFixture(category: 'energy' | 'water' = 'energy') {
  const original = analysisReportFixture(category), saved = original.accountReports[0];
  const report = { ...saved, reportType: 'performance' as const, name: 'Corporate performance',
    performanceReportSetup: { ...saved.performanceReportSetup, ...performanceContentPresetChanges('all'), analysisItemId: 'account-analysis', includeActual: true } };
  const workspace = { ...original, accountReports: [report] };
  const inputs = buildAnalysisReportInputs(workspace, 'account-analysis'), result = calculatePerformanceReport(inputs, 2023);
  const settings = performanceDraft(report), context = { baselineYear: 2022, fiscal: false, water: category === 'water',
    unit: category === 'water' ? 'kgal' : 'MMBtu', facilities: workspace.facilities, groupNames: { group: 'Main meters' }, goal: 25 };
  const snapshot: PerformanceExportSnapshot = { identity: 'account:report', name: report.name, scopeName: 'Portfolio', description: `${category} 2022-2023`,
    reportYear: 2023, count: settings.numberOfTopPerformers, heatmap: true,
    overview: performanceOverview(result, workspace.facilities, context),
    sections: performanceDocumentSections(result, { ...report.performanceReportSetup, ...settings }, context) };
  return { workspace, report, inputs, result, settings, context, snapshot };
}
