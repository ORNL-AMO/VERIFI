import { getEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { legacyEmissionsReport, emissionsReportFixture, emissionsWithSteamFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { ChartSection, TableSection } from '@shared/report-output/report-section.model';
import { EMISSIONS_SECTION_OPTIONS } from '../emissions-report-options';
import { emissionsOutputSnapshot } from '../testing/emissions-report-output-fixture';
import { buildEmissionsReportView } from '../emissions-report.view';
import { emissionsPdfDocument } from './emissions-report-output.view';

describe('Emissions PDF content', () => {
  it.each(['market', 'location'] as const)('keeps %s PDF table values independent of the account energy display unit', basis => {
    const workspace = emissionsWithSteamFixture();
    workspace.accountReports[0].betterClimateReportSetup.emissionsDisplay = basis;
    const tables = () => emissionsPdfDocument(emissionsOutputSnapshot(workspace), () => async () => 'chart')
      .sections.filter(section => section.type === 'table');
    const expected = tables();
    for (const unit of ['MMBtu', 'GJ', 'kWh']) {
      workspace.account.energyUnit = unit;
      expect(tables()).toEqual(expected);
    }
  });
  it.each([...EMISSIONS_SECTION_OPTIONS.map(option => option.key), 'includeCalculationsForGraphs'] as const)(
    'includes only the enabled %s content, including saved graph calculations', key => {
      const snapshot = emissionsOutputSnapshot(), settings = getEmissionsReportSetup();
      for (const section of EMISSIONS_SECTION_OPTIONS) settings[section.key] = false;
      settings[key] = true;
      snapshot.report.betterClimateReportSetup = settings;
      const document = emissionsPdfDocument(snapshot, () => vi.fn(async () => 'chart'));
      expect(document.sections.filter(section => section.type === 'heading')).toHaveLength(key === 'includeFacilitySummaries' ? 3 : 1);
      expect(document.sections.filter(section => section.type === 'table')).toHaveLength(
        key === 'includeFacilitySummaries' ? 15 : key === 'includeCalculationsForGraphs' ? 2 : key === 'includeAbsoluteEmissions' ? 3 : 1);
    });

  it.each(['market', 'location'] as const)('preserves %s values, split metrics, facility ordering and Totals', basis => {
    const snapshot = emissionsOutputSnapshot();
    snapshot.report.betterClimateReportSetup.emissionsDisplay = basis;
    for (const [scopeIndex, key] of (['totalScope1Emissions', 'scope2MarketEmissions', 'scope2LocationEmissions'] as const).entries()) {
      for (const [yearIndex, year] of snapshot.summary.annualFacilitiesSummaries[0].betterClimateYearDetails.entries()) {
        year.emissionsResults[key] = 100 * (scopeIndex + 1) + yearIndex;
        year.percentReductions[key] = 10 * (scopeIndex + 1) + yearIndex;
        year.relativeContribution[key] = 20 * (scopeIndex + 1) + yearIndex;
      }
    }
    const view = buildEmissionsReportView(snapshot.summary, snapshot.report.betterClimateReportSetup);
    const document = emissionsPdfDocument(snapshot, chart => async () => chart.title);
    const tables = document.sections.filter((section): section is TableSection => section.type === 'table');
    const absolute = tables.slice(1, 4), source = view[1].tables[0];
    expect(absolute.map(table => table.title)).toEqual(['Emissions (Metric tons CO2e)', 'Percent Reduction', 'Percent Contribution']);
    for (const [index, table] of absolute.entries()) {
      expect(table.headers).toEqual(['', '2022', '2023', '2024']);
      expect(table.subHeaders).toBeUndefined();
      expect(table.rows).toEqual(source.rows.map(row => [row[0], ...row.slice(1 + index * 3, 4 + index * 3)]
        .map(cell => `${cell.indent ? '  '.repeat(cell.indent) : ''}${cell.text.replace(/\u2014/g, '-')}`)));
    }
    for (const facility of view.filter(section => !!section.facilityTable)) {
      const start = document.sections.findIndex(section => section.type === 'heading' && section.title === facility.title);
      expect(document.sections.slice(start, start + 8).map(section => section.type))
        .toEqual(['heading', 'table', 'table', 'chart', 'chart', 'table', 'table', 'table']);
      const split = document.sections.slice(start + 5, start + 8) as TableSection[];
      expect(split.map(table => table.title)).toEqual(['Emissions (Metric tons CO2e)', 'Percent Reduction', 'Percent Contribution']);
      const source = facility.facilityTable!;
      for (const [index, table] of split.entries()) {
        expect(table.headers).toEqual(['Facility Name', '2022', '2023', '2024']);
        expect(table.rows).toEqual([...source.rows, source.totals!].map(row => [row[0], ...row.slice(1 + index * 3, 4 + index * 3)]
          .map(cell => cell.text.replace(/\u2014/g, '-'))));
        expect(table.rows.at(-1)?.[0]).toBe('Totals');
      }
    }
    const chart = document.sections.find((section): section is ChartSection => section.type === 'chart')!;
    expect(chart.caption).toBe(`Total Emissions shown using ${basis === 'market' ? 'Market' : 'Location'}-Based Scope 2 Emissions.`);
  });

  it('filters table years without shortening chart history and keeps charts lazy', async () => {
    const fixture = emissionsReportFixture();
    fixture.accountReports[0].reportYear = 2026;
    const snapshot = emissionsOutputSnapshot(), summary = legacyEmissionsReport(fixture);
    snapshot.report.reportYear = 2026;
    snapshot.summary.portfolioYearDetails = summary.portfolioYearDetails;
    snapshot.summary.reportYear = 2026;
    snapshot.summary.annualFacilitiesSummaries = summary.annualFacilitiesSummaries;
    snapshot.report.betterClimateReportSetup.skipIntermediateYears = true;
    const capture = vi.fn(async (_rows: number) => 'chart-image');
    const document = emissionsPdfDocument(snapshot, chart => () => capture(chart.data.rows.length));
    const absolute = document.sections.find((section): section is TableSection => section.type === 'table' && section.title === 'Emissions (Metric tons CO2e)')!;
    expect(absolute.headers).toEqual(['', '2022', '2025', '2026']);
    const facilityTables = document.sections.filter((section): section is TableSection => section.type === 'table')
      .filter(table => table.headers[0] === 'Facility Name');
    expect(facilityTables).toHaveLength(9);
    for (const table of facilityTables) expect(table.headers).toEqual(['Facility Name', '2022', '2025', '2026']);
    expect(capture).not.toHaveBeenCalled();
    const chart = document.sections.find((section): section is ChartSection => section.type === 'chart')!;
    expect(await chart.imageDataProvider!()).toBe('chart-image');
    expect(capture).toHaveBeenCalledWith(5);
  });

  it('does not repeat section headings in matching table and chart titles', () => {
    const document = emissionsPdfDocument(emissionsOutputSnapshot(), () => async () => 'chart');
    let heading: string | undefined;
    for (const section of document.sections) {
      if (section.type === 'heading') heading = section.title;
      else if (section.title) expect(section.title).not.toBe(heading);
    }
    const reductions = document.sections.filter((section): section is ChartSection => section.type === 'chart')
      .find(section => section.caption?.startsWith('Emissions reductions calculated'));
    expect(reductions?.caption).toBe('Emissions reductions calculated using Location-Based Scope 2 Emissions.');
    expect(document.sections.some(section => section.type === 'text')).toBe(false);
  });

  it.each([
    ['includeEmissionsInTables', 'Emissions (Metric tons CO2e)'],
    ['includePercentReductionsInTables', 'Percent Reduction'],
    ['includePercentContributionsInTables', 'Percent Contribution']
  ] as const)('splits only the enabled %s metric without mixing values', (key, title) => {
    const snapshot = emissionsOutputSnapshot(), settings = snapshot.report.betterClimateReportSetup;
    settings.includeEmissionsInTables = false;
    settings.includePercentReductionsInTables = false;
    settings.includePercentContributionsInTables = false;
    settings[key] = true;
    const document = emissionsPdfDocument(snapshot, () => async () => 'chart');
    const start = document.sections.findIndex(section => section.type === 'heading' && section.title?.startsWith('Absolute Emissions'));
    expect(document.sections[start + 1]).toMatchObject({ type: 'table', title, headers: ['', '2022', '2023', '2024'] });
    expect(document.sections[start + 2].type).toBe('chart');
    const facilityTables = document.sections.filter((section): section is TableSection => section.type === 'table')
      .filter(table => table.headers[0] === 'Facility Name');
    expect(facilityTables).toHaveLength(3);
    for (const table of facilityTables) {
      expect(table.title).toBe(title);
      expect(table.headers).toEqual(['Facility Name', '2022', '2023', '2024']);
      expect(table.rows.at(-1)?.[0]).toBe('Totals');
    }
  });
});
