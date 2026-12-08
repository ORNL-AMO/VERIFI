import { getNewAnalysisGroup } from '@data/models/idbModels/analysisItem';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { analysisReportFixture, regressionAnalysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { savingsPredictorSelections } from '@app/v1/reports/shared/savings/savings-columns';
import { facilitySavingsDocument } from './facility-savings-document';
import { facilitySavingsPredictors } from './savings-predictors';

describe('Facility Savings annual predictor markers', () => {
  it('shows report-selected predictors and marks their usage at the facility and group scopes', () => {
    const snapshot = analysisReportFixture();
    const facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const predictors = ['Production', 'CDD', 'HDD', 'Operating hours'].map(name => ({
      id: name, name, unit: '', production: name === 'Production', productionInAnalysis: true, regressionCoefficient: 1
    }));
    analysis.groups[0].analysisType = 'energyIntensity';
    analysis.groups[0].predictorVariables = predictors.map((predictor, index) => ({
      ...predictor, productionInAnalysis: index < 2
    }));
    analysis.groups.push({ ...getNewAnalysisGroup('other-group', []), analysisType: 'regression',
      predictorVariables: [predictors[2]] });
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    report.savingsReportSettings.analysisTableColumns.predictors = predictors.map(predictor => ({
      predictor, display: true, usedInAnalysis: true
    }));

    const summary = { annual: [], monthly: [] };
    const results = { total: summary, groups: analysis.groups.map(group => ({ group, summary })) };
    const document = facilitySavingsDocument(report, facility, analysis, results, {});
    const annual = document.sections[0]?.entries.find(entry => entry.kind === 'table' && entry.period === 'annual');
    expect(annual?.kind === 'table' && annual.view.headers.filter(column => column.section === 'predictors')
      .map(column => [column.label, column.usedInAnalysis])).toEqual([
      ['Production', true], ['CDD', true], ['HDD', true], ['Operating hours', false]
    ]);
    const groupTables = document.sections.slice(1).flatMap(section => section.entries.filter(entry => entry.kind === 'table'));
    expect(groupTables.map(table => table.period)).toEqual(['annual', 'monthly', 'annual', 'monthly']);
    for (const table of groupTables) {
      expect(table.view.headers.filter(column => column.section === 'predictors').map(column => column.label))
        .toEqual(['Production', 'CDD', 'HDD', 'Operating hours']);
    }
    expect(groupTables.map(table => table.view.headers.filter(column => column.usedInAnalysis).map(column => column.label)))
      .toEqual([['Production', 'CDD'], ['Production', 'CDD'], ['HDD'], ['HDD']]);
  });

  it('preserves saved column visibility after a group switches to Absolute Consumption', () => {
    const snapshot = regressionAnalysisReportFixture();
    const facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const group = analysis.groups[0];
    group.analysisType = 'absoluteEnergyConsumption';
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    const period = { endMonth: 11, endYear: 2023 };
    Object.assign(report.savingsReportSettings, period);
    const columns = report.savingsReportSettings.analysisTableColumns;
    columns.predictors = group.predictorVariables.map((predictor, index) => ({
      predictor, display: index === 0, usedInAnalysis: true
    }));

    const choices = savingsPredictorSelections(facilitySavingsPredictors(analysis), columns);
    expect(choices.map(({ display, usedInAnalysis }) => [display, usedInAnalysis])).toEqual([[true, false], [false, false]]);
    const results = calculateFacilitySavings(structuredClone({ analysis, dependencies: [analysis], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [...snapshot.predictors], predictorData: [...snapshot.predictorData], period }));
    const document = facilitySavingsDocument(report, facility, analysis, results, {});
    const tables = document.sections.flatMap(section => section.entries.filter(entry => entry.kind === 'table'));
    expect(tables.map(table => table.period)).toEqual(['annual', 'monthly', 'annual', 'monthly']);
    for (const table of tables) {
      expect(table.view.headers.filter(column => column.section === 'predictors')).toMatchObject([
        { id: group.predictorVariables[0].id, usedInAnalysis: false }
      ]);
    }
    expect(group.predictorVariables.every(predictor => predictor.productionInAnalysis)).toBe(true);
  });
});

describe('Facility Savings export date', () => {
  it('uses the last calendar month in a complete fiscal year on the cover', () => {
    const snapshot = analysisReportFixture();
    const facility = { ...snapshot.facilities[0], fiscalYear: 'nonCalendarYear' as const,
      fiscalYearMonth: 6, fiscalYearCalendarEnd: true };
    const analysis = snapshot.facilityAnalyses[0];
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    const period = { endMonth: 11, endYear: 2023 };
    Object.assign(report.savingsReportSettings, period);
    const results = calculateFacilitySavings({ analysis, dependencies: [analysis], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period });

    expect(facilitySavingsDocument(report, facility, analysis, results, {}).subtitle).toContain('Through June 2023 (FY 2023)');
    expect(facilitySavingsDocument(report, facility, analysis, { ...results, total: { annual: [], monthly: [] } }, {}).subtitle)
      .toContain('Through June 2023 (FY 2023)');
  });
});
