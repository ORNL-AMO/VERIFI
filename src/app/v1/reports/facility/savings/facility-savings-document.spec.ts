import { getNewAnalysisGroup } from '@data/models/idbModels/analysisItem';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { facilitySavingsDocument } from './facility-savings-document';

describe('Facility Savings annual predictor markers', () => {
  it('shows report-selected predictors and marks their usage at the facility and group scopes', () => {
    const snapshot = analysisReportFixture();
    const facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const predictors = ['Production', 'CDD', 'HDD', 'Operating hours'].map(name => ({
      id: name, name, unit: '', production: name === 'Production', productionInAnalysis: true, regressionCoefficient: 1
    }));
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
});
