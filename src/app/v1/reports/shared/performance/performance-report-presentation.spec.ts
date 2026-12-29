import { TableSection } from '@shared/report-output/report-section.model';
import { PerformanceReport } from '@domain/calculations/performance-report-calculations/performanceReport';
import { IdbFacility } from '@data/models/idbModels/facility';
import { getAccountSavingsReportSetup } from '@data/models/idbModels/accountReport';
import { performanceCellShading, performanceReportEntries, performanceSavingsChart } from './performance-report-presentation';
import { SavingsDocument } from '../savings/savings-document';
import { savingsPdf, savingsPowerPoint } from '../savings/savings-report-output';
import { nativeSavingsChart, savingsChartOption } from '../savings/savings-charts';

describe('performance savings rankings', () => {
  const performance = { reportYear: 2024,
    annualFacilityData: [10, -5, 20].map((savings, index) => ({ facility: { guid: String(index), name: 'Plant ' + index, color: '#123456' } as IdbFacility,
      annualData: [{ year: 2023, savings: 0 }, { year: 2024, savings }] })),
    facilityTotals: [{ year: 2023, savings: 0 }, { year: 2024, savings: 8.5 }]
  } as Pick<PerformanceReport, 'reportYear' | 'annualFacilityData' | 'facilityTotals'>;
  it('initially selects each top and bottom facility once, retains every legend series, and aligns native output', () => {
    const chart = performanceSavingsChart(performance, 1, { '1': 'Renamed' });
    expect(chart.series.map(series => [series.name, series.selected !== false])).toEqual([
      ['Plant 0', false], ['Renamed', true], ['Plant 2', true], ['Corporate', true] ]);
    expect(savingsChartOption(chart).legend).toMatchObject({ selected: { 'Plant 0': false, Renamed: true } });
    expect(nativeSavingsChart(chart, chart.title)?.series.map(series => series.name)).toEqual(['Renamed', 'Plant 2', 'Corporate']);
  });
  it('retains latest-year changes even when all optional performance metrics are disabled', () => {
    const settings = { ...getAccountSavingsReportSetup(), includePerformanceResultsTable: true, includePerformanceResultsGraph: false,
      includePerformanceActual: false, includePerformanceAdjusted: false, includePerformanceSavings: false, includePerformanceContribution: false };
    const entries = performanceReportEntries(performance, settings, {}, {});
    expect(entries).toHaveLength(1); expect(entries[0]).toMatchObject({ kind: 'data-table', id: 'performance',
      headers: ['Facility', 'State', 'Savings', 'Contribution'], headerGroups: [{ label: '', span: 2 }, { label: 'Change (%)', span: 2 }] });
  });
  it('preserves zero performers as corporate-only initial visibility', () => {
    const chart = performanceSavingsChart(performance, 0, {});
    expect(nativeSavingsChart(chart, chart.title)?.series.map(series => series.name)).toEqual(['Corporate']);
  });
  it('keeps duplicate facility names and a facility named Corporate independently selectable in preview and output', () => {
    const chart = performanceSavingsChart(performance, 1, { '0': 'Plant', '1': 'Plant', '2': 'Corporate' });
    expect(chart.series.map(series => series.name)).toEqual(['Plant', 'Plant (2)', 'Corporate (facility)', 'Corporate']);
    expect(savingsChartOption(chart).legend).toMatchObject({ selected: {
      Plant: false, 'Plant (2)': true, 'Corporate (facility)': true, Corporate: true
    } });
    expect(nativeSavingsChart(chart, chart.title)?.series.map(series => series.name)).toEqual(['Plant (2)', 'Corporate (facility)', 'Corporate']);
  });
});

describe('combined performance table', () => {
  it('keeps all selected metrics and changes together with legacy shading and unshaded totals', () => {
    const settings = { ...getAccountSavingsReportSetup(), includePerformanceResultsGraph: false,
      includePerformanceResultsTable: true, includePerformanceActual: true, includePerformanceAdjusted: true,
      includePerformanceSavings: true, includePerformanceContribution: true };
    const performance = { reportYear: 2024, facilityTotals: [
      { year: 2023, actual: 200, adjusted: 250, savings: 20, contribution: 100, minContribution: -5, maxContribution: 25 },
      { year: 2024, actual: 400, adjusted: 500, savings: 20, contribution: 100, minContribution: -10, maxContribution: 50,
        minChangeInSavings: -10, maxChangeInSavings: 10, minChangeInContribution: -20, maxChangeInContribution: 20, changeInSavings: 0, changeInContribution: 0 }
    ], annualFacilityData: [{ facility: { guid: 'a', name: 'Plant A', state: 'TN' }, annualData: [
      { year: 2023, actual: 100, adjusted: 125, savings: 10, contribution: 25 },
      { year: 2024, actual: 100, adjusted: 250, savings: -5, contribution: -5, changeInSavings: -5, changeInContribution: 10 }
    ] }] } as Pick<PerformanceReport, 'reportYear' | 'annualFacilityData' | 'facilityTotals'>;
    const entries = performanceReportEntries(performance, settings, {}, { a: 'MMBtu' }, 20);
    expect(entries).toHaveLength(1);
    const table = entries[0]; if (table.kind !== 'data-table') throw new Error('Expected combined table');
    expect(table.headerGroups).toEqual([{ label: '', span: 2 }, { label: 'Actual (MMBtu)', span: 2 },
      { label: 'Adjusted baseline use (MMBtu)', span: 2 }, { label: 'Savings (%)', span: 2 },
      { label: 'Contribution (%)', span: 2 }, { label: 'Change (%)', span: 2 }]);
    expect(table.headers).toEqual(['Facility', 'State', '2023', '2024', '2023', '2024', '2023', '2024', '2023', '2024', 'Savings', 'Contribution']);
    expect(table.rows.every(row => row.length === table.headers.length)).toBe(true);
    expect(table.rows[0].slice(-6)).toEqual(['10%', '-5%', '25%', '-5%', '-5%', '10%']);
    expect(table.cellStyles?.[0].slice(2, 6)).toEqual([{ fill: 50 }, { fill: 25 }, { fill: 50 }, { fill: 50 }]);
    expect(table.cellStyles?.[0].slice(6)).toEqual([
      { background: 'rgba(39, 174, 96, 0.5)' }, { background: 'rgba(236, 112, 99, 0.25)' },
      { background: 'rgba(39, 174, 96, 1)' }, { background: 'rgba(236, 112, 99, 0.5)' },
      { background: 'rgba(236, 112, 99, 0.5)' }, { background: 'rgba(39, 174, 96, 0.5)' }
    ]);
    expect(table.rows.at(-1)?.[0]).toBe('Totals'); expect(table.totalsRow).toBe(true);
    expect(table.cellStyles).toHaveLength(1);
    settings.includePerformanceActual = false;
    expect(performanceReportEntries(performance, settings, {}, { a: 'MMBtu' }, 20)[0]).not.toHaveProperty('id', 'performance-actual');
  });
  it('clamps saturation and handles zero, missing and invalid bounds without invalid CSS', () => {
    expect(performanceCellShading(30, 20, 20)).toBe('rgba(39, 174, 96, 1)');
    expect(performanceCellShading(-10, 0, 0)).toBe('rgba(236, 112, 99, 1)');
    for (const value of [0, undefined, NaN, Infinity]) expect(performanceCellShading(value, 0, 0)).toBeUndefined();
  });
});

describe('performance PDF metric blocks', () => {
  function document(unit = 'MMBtu', flags = {}, mixed = false) {
    const annualData = [
      { year: 2023, actual: 100, adjusted: 110, savings: 10, contribution: 5, changeInSavings: 0, changeInContribution: 0 },
      { year: 2024, actual: 75, adjusted: 100, savings: 25, contribution: 20, changeInSavings: 15, changeInContribution: 12 }
    ];
    const performance = { reportYear: 2024, annualFacilityData: [{ facility: { guid: 'a', name: 'Plant A', state: 'TN' }, annualData }],
      facilityTotals: annualData } as Pick<PerformanceReport, 'reportYear' | 'annualFacilityData' | 'facilityTotals'>;
    if (mixed) performance.annualFacilityData.push({ ...performance.annualFacilityData[0],
      facility: { ...performance.annualFacilityData[0].facility, guid: 'b', name: 'Plant B', state: 'OH' } });
    const settings = { ...getAccountSavingsReportSetup(), includePerformanceResultsGraph: false,
      includePerformanceResultsTable: true, includePerformanceActual: true, includePerformanceAdjusted: true,
      includePerformanceSavings: true, includePerformanceContribution: true, ...flags };
    const entries = performanceReportEntries(performance, settings, {}, { a: unit, b: 'kWh' }, 20);
    return { title: 'Savings', subtitle: '', previewSubtitle: '', unit, category: unit === 'kgal' ? 'water' : 'energy',
      sections: [{ id: 'performance', title: 'Facility performance analysis', entries }] } satisfies SavingsDocument;
  }
  it.each(['MMBtu', 'kgal'])('splits %s PDF into four complete tables and pairs each change with its metric', unit => {
    const source = document(unit), before = structuredClone(source);
    const pdf = savingsPdf(source, () => async () => '');
    const tables = pdf.sections.filter((section): section is TableSection => section.type === 'table');
    expect(tables.map(table => table.title)).toEqual(['Facility performance - Actual', 'Facility performance - Adjusted baseline use',
      'Facility performance - Savings (%)', 'Facility performance - Contribution (%)']);
    expect(tables.map(table => table.subHeaders)).toEqual([
      ['Facility', 'State', '2023', '2024'], ['Facility', 'State', '2023', '2024'],
      ['Facility', 'State', '2023', '2024', 'Savings'], ['Facility', 'State', '2023', '2024', 'Contribution']
    ]);
    expect(tables.map(table => table.rows[0])).toEqual([
      ['Plant A', 'TN', '100', '75'], ['Plant A', 'TN', '110', '100'],
      ['Plant A', 'TN', '10%', '25%', '15%'], ['Plant A', 'TN', '5%', '20%', '12%']
    ]);
    expect(tables.map(table => table.headers)).toEqual([
      [{ content: '', colSpan: 2 }, { content: 'Actual (' + unit + ')', colSpan: 2 }],
      [{ content: '', colSpan: 2 }, { content: 'Adjusted baseline use (' + unit + ')', colSpan: 2 }],
      [{ content: '', colSpan: 2 }, { content: 'Savings (%)', colSpan: 2 }, { content: 'Change (%)', colSpan: 1 }],
      [{ content: '', colSpan: 2 }, { content: 'Contribution (%)', colSpan: 2 }, { content: 'Change (%)', colSpan: 1 }]
    ]);
    for (const table of tables) {
      expect(table.rows.at(-1)?.[0]).toBe('Totals');
      expect(table.rows.every(row => row.length === table.subHeaders?.length)).toBe(true);
      expect(table.pageBreakBefore).toBe(true);
    }
    expect(pdf.sections.filter(section => section.tocInclude).map(section => [section.tocLabel, section.bookmarkLevel]))
      .toEqual([['Facility performance analysis', 0], ['Facility performance', 1]]);
    const slides = savingsPowerPoint(source, () => async () => '').slides.filter(slide => slide.type === 'table');
    expect(slides).toHaveLength(1);
    expect(slides[0].rows[0]).toEqual(['Plant A', 'TN', '100', '75', '110', '100', '10%', '25%', '5%', '20%', '15%', '12%']);
    expect(source).toEqual(before);
  });
  it.each(['Actual', 'Adjusted', 'Savings', 'Contribution'])('respects the disabled %s metric without dropping or mispairing changes', metric => {
    const source = document('MMBtu', { ['includePerformance' + metric]: false });
    const tables = savingsPdf(source, () => async () => '').sections.filter((section): section is TableSection => section.type === 'table');
    if (metric === 'Actual' || metric === 'Adjusted') {
      expect(tables).toHaveLength(3);
      expect(tables.some(table => table.title === 'Facility performance - ' + (metric === 'Adjusted' ? 'Adjusted baseline use' : metric))).toBe(false);
    } else {
      const table = tables.find(table => table.title === 'Facility performance - ' + (metric === 'Adjusted' ? 'Adjusted baseline use' : metric) + ' (%)')!;
      expect(table.subHeaders).toEqual(['Facility', 'State', metric]);
      expect(table.rows[0]).toEqual(['Plant A', 'TN', metric === 'Savings' ? '15%' : '12%']);
    }
    const savings = tables.find(table => table.title === 'Facility performance - Savings (%)')!;
    const contribution = tables.find(table => table.title === 'Facility performance - Contribution (%)')!;
    expect(savings.rows[0].at(-1)).toBe('15%');
    expect(contribution.rows[0].at(-1)).toBe('12%');
  });
  it('retains both changes when all annual metrics are disabled', () => {
    const source = document('MMBtu', { includePerformanceActual: false, includePerformanceAdjusted: false,
      includePerformanceSavings: false, includePerformanceContribution: false });
    const tables = savingsPdf(source, () => async () => '').sections.filter((section): section is TableSection => section.type === 'table');
    expect(tables.map(table => table.rows[0])).toEqual([['Plant A', 'TN', '15%'], ['Plant A', 'TN', '12%']]);
  });
  it('keeps mixed facility units on use blocks and omits the unit column from percentage blocks', () => {
    const tables = savingsPdf(document('MMBtu', {}, true), () => async () => '').sections.filter((section): section is TableSection => section.type === 'table');
    for (const table of tables.slice(0, 2)) {
      expect(table.subHeaders).toEqual(['Facility', 'State', 'Unit', '2023', '2024']);
      expect(table.rows.map(row => row[2])).toEqual(['MMBtu', 'kWh', 'Mixed units']);
    }
    expect(tables[2].rows[0]).toEqual(['Plant A', 'TN', '10%', '25%', '15%']);
    expect(tables[3].rows[1]).toEqual(['Plant B', 'OH', '5%', '20%', '12%']);
  });
});
