import { buildAnalysisReportInputs } from '@domain/reports/analysis-report-inputs';
import { calculateAccountSavings } from '@domain/calculations/savings-report-calculations/account-savings-calculation';
import { savingsPdf, savingsPowerPoint } from '@app/v1/reports/shared/savings/savings-report-output';
import { accountSavingsSnapshot } from './testing/savings-report-fixtures';
import { accountSavingsDocument } from './account-savings-document';
import { regressionAnalysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';

describe('account Savings document', () => {
  it.each(['energy', 'water'] as const)('omits production variables from every %s results table and file while preserving model inputs and saved choices', category => {
    const regression = regressionAnalysisReportFixture(), snapshot = accountSavingsSnapshot(category);
    snapshot.facilityAnalyses[0].groups = structuredClone(regression.facilityAnalyses[0].groups);
    snapshot.predictors = regression.predictors;
    snapshot.predictorData = regression.predictorData;
    const report = snapshot.accountReports[0], variables = snapshot.facilityAnalyses[0].groups[0].predictorVariables;
    report.accountSavingsReportSetup.analysisTableColumns.productionVariables = true;
    report.accountSavingsReportSetup.analysisTableColumns.predictors = variables.map(predictor => ({ predictor, display: true, usedInAnalysis: true }));
    const saved = structuredClone(report);
    const inputs = buildAnalysisReportInputs(snapshot, 'account-analysis');
    const results = calculateAccountSavings({ inputs, period: { endMonth: 11, endYear: 2023 } });
    expect(inputs.predictors).toHaveLength(2);
    expect(results.facilities[0].summary.latestMonth?.predictorUsage).toHaveLength(2);
    const document = accountSavingsDocument(report, snapshot, results);
    const tables = document.sections.flatMap(section => section.entries.filter(entry => entry.kind === 'table'));
    expect(tables.map(table => table.period)).toEqual(['annual', 'monthly', 'annual']);
    for (const table of tables) {
      expect(table.view.headers.some(header => header.section === 'predictors')).toBe(false);
      expect(table.view.rows.every(row => row.cells.length === table.view.headers.length)).toBe(true);
    }
    const pdf = savingsPdf(document, () => async () => 'image'), ppt = savingsPowerPoint(document, () => async () => 'image');
    for (const output of [pdf, ppt]) {
      expect(JSON.stringify(output)).not.toContain('Production Variables');
      for (const variable of variables) expect(JSON.stringify(output)).not.toContain(variable.name);
    }
    expect(report).toEqual(saved);
  });
  it.each(['energy', 'water'] as const)('shares enabled %s content across preview and file output', category => {
    const snapshot = accountSavingsSnapshot(category), record = snapshot.accountReports[0];
    record.endMonth = 5;
    const results = calculateAccountSavings({ inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 5, endYear: 2023 } });
    const document = accountSavingsDocument(record, snapshot, results);
    expect(document.sections.map(section => section.id)).toEqual(['account', 'facility-facility', 'performance']);
    expect(document.unit).toBe(category === 'water' ? 'kgal' : 'MMBtu');
    const account = document.sections[0];
    expect(account.entries.filter(entry => entry.kind === 'table').map(table => table.period)).toEqual(['annual', 'monthly']);
    expect(account.entries.filter(entry => entry.kind === 'chart').map(chart => chart.id)).toEqual(['annual-use', 'annual-improvement', 'monthly-use', 'monthly-improvement']);
    const pdf = savingsPdf(document, () => async () => 'image'), ppt = savingsPowerPoint(document, () => async () => 'image');
    expect(pdf.sections.some(section => section.type === 'table' && section.title?.includes('Facility performance'))).toBe(true);
    expect(ppt.slides.some(slide => slide.type === 'chart' && slide.title === 'Annual actual and adjusted baseline use')).toBe(true);
    expect(document.subtitle).toContain('June 2023');
    Object.assign(record.accountSavingsReportSetup, { includeAnnualResults: false, includeFacilityResults: false, includePerformanceResults: false });
    expect(accountSavingsDocument(record, snapshot, results).sections).toEqual([]);
  });
  it('reprojects renamed facilities and labels converted breakdowns with account units', () => {
    const snapshot = accountSavingsSnapshot(); snapshot.facilityAnalyses[0].energyUnit = 'kWh';
    const results = calculateAccountSavings({ inputs: buildAnalysisReportInputs(snapshot, 'account-analysis'), period: { endMonth: 11, endYear: 2023 } });
    snapshot.facilities[0].name = 'Renamed plant';
    const document = accountSavingsDocument(snapshot.accountReports[0], snapshot, results);
    expect(document.sections[1].title).toBe('Renamed plant'); expect(document.unit).toBe('MMBtu');
    const chart = document.sections[1].entries.find(entry => entry.kind === 'chart'); expect(chart?.unit).toBe('MMBtu');
    const performance = document.sections[2].entries.find(entry => entry.kind === 'data-table');
    expect(performance?.headerGroups).toContainEqual({ label: 'Actual (kWh)', span: 2 });
  });
});
