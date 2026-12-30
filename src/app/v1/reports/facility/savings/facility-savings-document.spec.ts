import { getNewAnalysisGroup } from '@data/models/idbModels/analysisItem';
import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { analysisReportFixture, regressionAnalysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { calculateFacilitySavings } from '@domain/calculations/savings-report-calculations/facility-savings-calculation';
import { savingsPredictorSelections } from '@app/v1/reports/shared/savings/savings-columns';
import { savingsPdf, savingsPowerPoint } from '@app/v1/reports/shared/savings/savings-report-output';
import { facilitySavingsDocument } from './facility-savings-document';
import { savingsPredictors } from '@app/v1/reports/shared/savings/savings-predictors';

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

  it.each(['absoluteEnergyConsumption', 'skipAnalysis'] as const)('preserves saved column visibility after switching a group to %s', method => {
    const snapshot = regressionAnalysisReportFixture();
    const facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const group = analysis.groups[0];
    group.analysisType = method;
    const activeGroup = { ...getNewAnalysisGroup('active-group', []), analysisType: 'absoluteEnergyConsumption' as const };
    analysis.groups.push(activeGroup);
    const activeMeter = { ...snapshot.meters[0], guid: 'active-meter', groupId: activeGroup.idbGroupId };
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    const period = { endMonth: 11, endYear: 2023 };
    Object.assign(report.savingsReportSettings, period);
    const columns = report.savingsReportSettings.analysisTableColumns;
    columns.predictors = group.predictorVariables.map((predictor, index) => ({
      predictor, display: index === 0, usedInAnalysis: true
    }));

    const choices = savingsPredictorSelections(savingsPredictors(analysis), columns);
    expect(choices.map(({ display, usedInAnalysis }) => [display, usedInAnalysis])).toEqual([[true, false], [false, false]]);
    const results = calculateFacilitySavings(structuredClone({ analysis, dependencies: [analysis], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters, activeMeter],
      readings: [...snapshot.meterData, ...snapshot.meterData.map(reading => ({ ...reading, meterId: activeMeter.guid }))],
      predictors: [...snapshot.predictors], predictorData: [...snapshot.predictorData], period }));
    const document = facilitySavingsDocument(report, facility, analysis, results, {});
    const tables = document.sections.flatMap(section => section.entries.filter(entry => entry.kind === 'table'));
    expect(tables.map(table => table.period)).toEqual(method === 'skipAnalysis'
      ? ['annual', 'monthly', 'annual', 'monthly'] : ['annual', 'monthly', 'annual', 'monthly', 'annual', 'monthly']);
    for (const table of tables) {
      expect(table.view.headers.filter(column => column.section === 'predictors')).toMatchObject([
        { id: group.predictorVariables[0].id, usedInAnalysis: false }
      ]);
    }
    expect(group.predictorVariables.every(predictor => predictor.productionInAnalysis)).toBe(true);
  });
});

describe('Facility Savings export date', () => {
  it.each([2022, 2023])('shows the June %i rollup cutoff on annual-only PDF and PowerPoint covers', endYear => {
    const snapshot = analysisReportFixture();
    const facility = snapshot.facilities[0], analysis = snapshot.facilityAnalyses[0];
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    const period = { endMonth: 5, endYear };
    Object.assign(report.savingsReportSettings, period, { facilityMonthlyResults: false, groupReports: false });
    const results = calculateFacilitySavings({ analysis, dependencies: [analysis], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period });
    const document = facilitySavingsDocument(report, facility, analysis, results, {});
    const [table] = document.sections[0].entries;
    expect(document.sections[0].entries).toHaveLength(1);
    expect(table.kind === 'table' && table.view.rows.at(-1)).toMatchObject({ label: 'Jun ' + endYear, latestMonth: true });
    const capture = () => async () => '';
    const subtitles = [savingsPdf(document, capture).metadata.subtitle, savingsPowerPoint(document, capture).metadata.subtitle];
    for (const subtitle of subtitles) {
      expect(subtitle).toContain('Monthly through June ' + endYear);
      if (endYear === 2023) expect(subtitle).toContain('Annual through December 2022');
      else expect(subtitle).not.toContain('Annual through');
    }
  });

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

    const { subtitle } = facilitySavingsDocument(report, facility, analysis, results, {});
    expect(subtitle).toContain('Annual through June 2023 (FY 2023)');
    expect(subtitle).toContain('Monthly through June 2023 (FY 2023)');
  });

  it('labels different legacy annual and monthly cutoffs and rejects dates before the fiscal baseline', () => {
    const snapshot = analysisReportFixture();
    const facility = { ...snapshot.facilities[0], fiscalYear: 'nonCalendarYear' as const,
      fiscalYearMonth: 9, fiscalYearCalendarEnd: false };
    const analysis = snapshot.facilityAnalyses[0];
    const report = getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'savings', []);
    const period = { endMonth: 5, endYear: 2024 };
    Object.assign(report.savingsReportSettings, period);
    const input = { analysis, dependencies: [analysis], facility,
      assessmentVersion: snapshot.account.assessmentReportVersion, meters: [...snapshot.meters], readings: [...snapshot.meterData],
      predictors: [], predictorData: [], period };
    const results = calculateFacilitySavings(input);
    expect(results.total.annual.at(-1)?.energyUse).toBeCloseTo(12 * 80.125);
    const { subtitle } = facilitySavingsDocument(report, facility, analysis, results, {});
    expect(subtitle).toContain('Annual through September 2024 (FY 2023)');
    expect(subtitle).toContain('Monthly through June 2024 (FY 2023)');
    expect(() => calculateFacilitySavings({ ...input, period: { endMonth: 5, endYear: analysis.baselineYear } }))
      .toThrow('at or after the analysis baseline');
    expect(calculateFacilitySavings({ ...input, period: { endMonth: 9, endYear: analysis.baselineYear } }).total.monthly).toHaveLength(1);
  });
});
