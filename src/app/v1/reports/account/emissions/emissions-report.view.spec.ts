import { getEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { legacyEmissionsReport, emissionsReportFixture, emissionsReportSummary, emissionsWithSteamFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { buildEmissionsReportView, emissionsCell, emissionsComparisonCell, emissionsTableYears, formatEmissionsTooltipValue } from './emissions-report.view';
import { EMISSIONS_SECTION_OPTIONS } from './emissions-report-options';

describe('Emissions report presentation', () => {
  it.each(['market', 'location'] as const)('counts electricity and purchased steam once in the %s Absolute Emissions chart', basis => {
    const snapshot = emissionsWithSteamFixture(), settings = snapshot.accountReports[0].betterClimateReportSetup;
    settings.emissionsDisplay = basis;
    const summary = emissionsReportSummary(snapshot), sections = buildEmissionsReportView(summary, settings);
    const section = sections.find(section => section.title.startsWith('Absolute Emissions'))!;
    const chart = section.charts[0], electricity = basis === 'market' ? 'marketElectricityEmissions' : 'locationElectricityEmissions';
    const series = chart.option.series as { name: string; data: number[] }[];
    for (const [index, year] of summary.portfolioYearDetails.entries()) {
      const electric = series.find(item => item.name.startsWith('Scope 2: Electricity'))!.data[index];
      const steam = series.find(item => item.name === 'Scope 2: Other')!.data[index];
      expect(electric).toBeGreaterThan(0); expect(steam).toBeGreaterThan(0);
      expect(electric).toBe(year.emissionsResults[electricity]);
      expect(steam).toBe(year.emissionsResults.otherScope2Emissions);
      expect(electric + steam).toBeCloseTo(year.totalEmissions, 8);
      const tableRow = section.tables[0].rows.find(row => row[0].value === `Scope 2 Emissions (${basis === 'market' ? 'Market' : 'Location'}-Based) from Electricity & District Energy`)!;
      expect(tableRow[index + 1].value).toBe(electric);
    }
    snapshot.meters = snapshot.meters.filter(meter => meter.source !== 'Electricity');
    const steamOnly = buildEmissionsReportView(emissionsReportSummary(snapshot), settings).find(section => section.title.startsWith('Absolute Emissions'))!;
    const steamSeries = steamOnly.charts[0].option.series as { name: string; data: number[] }[];
    expect(steamSeries.map(item => item.name)).toEqual(['Scope 2: Other']);
  });
  it.each([...EMISSIONS_SECTION_OPTIONS.map(item => item.key), 'includeCalculationsForGraphs'] as const)('renders the saved %s section independently', key => {
    const settings = getEmissionsReportSetup();
    for (const section of EMISSIONS_SECTION_OPTIONS) settings[section.key] = false;
    settings[key] = true;
    const sections = buildEmissionsReportView(legacyEmissionsReport(), settings);
    expect(sections.length).toBe(key === 'includeFacilitySummaries' ? 3 : 1);
    expect(sections.every(section => section.tables.length > 0 || !!section.facilityTable)).toBe(true);
  });
  it('preserves full chart history while filtering tables only for spans over three years', () => {
    const snapshot = emissionsReportFixture(); snapshot.accountReports[0].reportYear = 2026;
    const report = legacyEmissionsReport(snapshot), settings = { ...getEmissionsReportSetup(), skipIntermediateYears: true };
    expect(emissionsTableYears(report, true)).toEqual([2022, 2025, 2026]);
    const view = buildEmissionsReportView(report, settings);
    const chart = view.find(section => section.title === 'Absolute Emissions (Metric tonne CO₂e)')!.charts[0];
    expect(chart.data.rows.map(row => row[0].value)).toEqual(['2022', '2023', '2024', '2025', '2026']);
    expect(emissionsTableYears(legacyEmissionsReport(), true)).toEqual([2022, 2023, 2024]);
  });
  it('keeps all facility scopes and an accessible chart table with numeric series', () => {
    const report = legacyEmissionsReport(), settings = getEmissionsReportSetup();
    settings.emissionsDisplay = 'market'; settings.numberOfTopPerformers = 0;
    const sections = buildEmissionsReportView(report, settings);
    expect(sections.slice(-3).map(section => section.title)).toEqual(['Scope 1 Facility Emissions',
      'Scope 2 Market Based Facility Emissions', 'Scope 2 Location Based Facility Emissions']);
    expect(sections.at(-1)!.tables[0].rows).toEqual([]);
    const chart = sections.find(section => section.title === 'GHG Emissions Reductions')!.charts[0];
    expect(chart.data.rows).toHaveLength(3);
    expect(chart.data.rows[1][1].value).toBe(report.portfolioYearDetails[1].totalEmissionsReduction);
  });
  it('preserves missing/zero placeholders and distinct percent/custom-number precision', () => {
    expect(emissionsCell(0).text).toBe('—'); expect(emissionsCell(NaN).text).toBe('—');
    expect(emissionsCell(0, false, true).text).toBe('0');
    expect(emissionsCell(12.345678, true).text).toContain('12.35');
    expect(emissionsCell(12.345678).value).toBe(12.345678);
  });
  it('retains the v0 facility table/chart order, grouped years, totals, and emission fill bars', () => {
    const report = legacyEmissionsReport(), view = buildEmissionsReportView(report, getEmissionsReportSetup());
    const facility = view.at(-1)!;
    expect(facility.tables).toHaveLength(2); expect(facility.charts).toHaveLength(2);
    expect(facility.facilityTable?.columnGroups?.map(group => group.label)).toEqual([
      'Emissions (Metric tons CO₂e)', 'Percent Reduction', 'Percent Contribution'
    ]);
    expect(facility.facilityTable?.rows[0][1].fillPercent).toBe(100);
    expect(facility.facilityTable?.totals?.[1].value).toBe(report.portfolioYearDetails[0].emissionsResults.scope2LocationEmissions);
    const settings = { ...getEmissionsReportSetup(), includeCalculationsForGraphs: true };
    expect(buildEmissionsReportView(report, settings).find(section => section.title === 'Calculations for Graphs')?.tables).toHaveLength(2);
  });
  it('shades gains and losses relative to each year’s extremes without coloring zero or unavailable values', () => {
    expect(emissionsComparisonCell(10, -20, 20)).toMatchObject({ shade: 'positive', shadePercent: 15 });
    expect(emissionsComparisonCell(-20, -20, 20)).toMatchObject({ shade: 'negative', shadePercent: 30 });
    expect(emissionsComparisonCell(0, -20, 20).shade).toBeUndefined();
    expect(emissionsComparisonCell(NaN, 0, 0).shade).toBeUndefined();
  });
  it('formats chart hover values to four decimal places without changing the plotted values', () => {
    expect(formatEmissionsTooltipValue(12.345678, 'tonne CO₂e')).toBe('12.3457 tonne CO₂e');
    expect(formatEmissionsTooltipValue(-1.5, '%')).toBe('-1.5000 %');
    expect(formatEmissionsTooltipValue(0, '%')).toBe('0.0000 %');
    expect(formatEmissionsTooltipValue(null, '%')).toBe('—');
    expect(formatEmissionsTooltipValue(NaN, '%')).toBe('—');
    const chart = buildEmissionsReportView(legacyEmissionsReport(), getEmissionsReportSetup())
      .find(section => section.title === 'GHG Emissions Reductions')!.charts[0];
    const series = chart.option.series as { tooltip: { valueFormatter: (value: number) => string } }[];
    expect(series[0].tooltip.valueFormatter(1.25)).toBe('1.2500 tonne CO₂e');
    expect(series[1].tooltip.valueFormatter(1.25)).toBe('1.2500 %');
  });
  it('uses a dashed theme-aware Corporate reference in every facility savings chart', () => {
    const view = buildEmissionsReportView(legacyEmissionsReport(), getEmissionsReportSetup());
    for (const section of view.filter(section => !!section.facilityTable)) {
      const chart = section.charts.find(chart => chart.title === 'Savings By Facility')!;
      expect(chart.option.series).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Corporate',
        lineStyle: { type: 'dashed', width: 3, color: 'var(--v1-text)' }, itemStyle: { color: 'var(--v1-text)' } })]));
      expect(chart.option.series).toEqual(expect.arrayContaining([expect.objectContaining({
        tooltip: { valueFormatter: expect.any(Function) }
      })]));
    }
  });
  it('retains v0 absolute headings, a blank row-label header, and indented normal-weight subrows', () => {
    const report = legacyEmissionsReport();
    report.portfolioYearDetails[0].emissionsResults.stationaryEmissions = 12;
    report.portfolioYearDetails[0].emissionsResults.locationElectricityEmissions = 40;
    report.portfolioYearDetails[0].emissionsResults.otherScope2Emissions = 10;
    report.portfolioYearDetails[0].emissionsResults.scope2LocationEmissions = 50;
    const section = buildEmissionsReportView(report, getEmissionsReportSetup())
      .find(section => section.title === 'Absolute Emissions (Metric tonne CO₂e)')!;
    const table = section.tables[0];
    expect(table.columns[0]).toBe(''); expect(table.columnHeadings?.[0]).toBe('');
    expect(table.columnGroups?.[0].label).toBe('Emissions (Metric tons CO₂e)');
    expect(table.rows.find(row => row[0].value === 'Stationary Emissions')?.[0]).toMatchObject({ indent: 1, emphasized: false });
    expect(table.rows.find(row => row[0].value === 'Other Scope 2 Emissions')?.[0]).toMatchObject({ indent: 1, emphasized: false });
    expect(table.rows.find(row => row[0].value === 'Scope 1 Emissions')?.[0].emphasized).toBe(true);
    expect(table.rows.find(row => row[0].value === 'Scope 2 Emissions (Location-Based) from Electricity & District Energy')?.[1].value).toBe(40);
    expect(section.charts[0].data.rows[0][1].value).toBe(40);
  });
});
