import { calculateCostSavingsReport } from '@domain/reports/cost-savings-report';
import { costSavingsReportFixture } from '@domain/reports/testing/cost-savings-report-fixture';
import { savingsPdf } from '@app/v1/reports/shared/savings/savings-report-output';
import { SavingsDataTable, savingsEntryGroups } from '@app/v1/reports/shared/savings/savings-document';
import { SavingsChart, savingsChartOption, nativeSavingsChart } from '@app/v1/reports/shared/savings/savings-charts';
import { costSavingsDocument } from './cost-savings-document';

describe('Cost Savings presentation and PDF projection', () => {
  it('retains cents in chart data and formats every monetary table column to two decimals for preview and PDF', () => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    Object.assign(report.costSavingsReportSettings, { monthlySavingsTable: true, monthlySavingsGraph: true, groupMonthlyTable: true });
    const result = calculateCostSavingsReport(request);
    result.tables.costSavingsTable[2023].group = 1234.56789;
    result.tables.monthlyCostSavingsTable['2023-0'].group = -12.345;
    result.tables.monthlyEnergyUseTable['2023-0'].group = 80.1234;
    const view = costSavingsDocument(report, facility, analysis, result, {});
    const facilityEntries = view.sections[0].entries;
    const annual = facilityEntries.find(entry => entry.id === 'annual-savings') as SavingsDataTable;
    expect(annual.rows[0]).toEqual(['2023', '$ 1,234.57', '$ 1,234.57']);
    const monthly = facilityEntries.find(entry => entry.id === 'monthly-savings') as SavingsDataTable;
    expect(monthly.rows[0]).toEqual(['January, 2023', '$ -12.35', '$ -12.35']);
    expect((facilityEntries.find(entry => entry.id === 'annual-savings-chart') as SavingsChart).series[0].values).toEqual([1234.56789]);
    expect((facilityEntries.find(entry => entry.id === 'monthly-savings-chart') as SavingsChart).series[0].values[0]).toBe(-12.345);
    const details = view.sections.find(section => section.id === 'group')!.entries.find(entry => entry.id === 'monthly-details') as SavingsDataTable;
    const january = details.rows.find(row => row[0] === 'January, 2023')!;
    expect(january[1]).toBe('80.1234'); expect(january[6]).toBe('-12.35');
    for (const section of view.sections) for (const entry of section.entries) {
      if (entry.kind !== 'data-table') continue;
      const monetary = entry.id.endsWith('-details') ? [2, 4, 6, 7] : entry.headers.slice(1).map((_, column) => column + 1);
      for (const row of entry.rows) for (const column of monetary) {
        if (row[column] !== '\u2014') expect(row[column]).toMatch(/^(?:\$ )?-?[\d,]+\.\d{2}$/);
      }
    }
    expect(savingsPdf(view, () => async () => 'chart').sections).toContainEqual(expect.objectContaining({ type: 'table', title: annual.title, rows: annual.rows }));
  });

  it.each(['energy', 'water'] as const)('keeps units on their own header rows, labels full months, and separates calendar years for %s', category => {
    const { request, report, facility, analysis } = costSavingsReportFixture(category);
    Object.assign(report.costSavingsReportSettings, { monthlySavingsTable: true, monthlyCumulativeSavingsTable: true, groupMonthlyTable: true, endYear: 2024, endMonth: 0 });
    report.costSavingsReportSettings.unitCostTable[2024] = { group: 2 };
    report.costSavingsReportSettings.groupUnits.group = category === 'energy' ? 'kWh' : 'gal';
    const calculated = calculateCostSavingsReport(request);
    const result = { ...calculated, tables: { ...calculated.tables, monthKeys: [...new Set([...calculated.tables.monthKeys, '2024-0'])] } };
    const view = costSavingsDocument(report, facility, analysis, result, { group: 'Utilities' });
    const summaries = view.sections[0].entries.filter((entry): entry is SavingsDataTable => entry.kind === 'data-table');
    expect(summaries.find(entry => entry.id === 'entered-rates')).toMatchObject({ headers: ['Year', 'Utilities'], units: ['', '$/' + report.costSavingsReportSettings.groupUnits.group] });
    expect(summaries.find(entry => entry.id === 'converted-rates')).toMatchObject({ headers: ['Year', 'Utilities'], units: ['', '$/' + result.unit] });
    for (const id of ['monthly-savings', 'monthly-cumulative']) {
      const table = summaries.find(entry => entry.id === id)!;
      expect(table.rows[0][0]).toBe('January, 2023');
      expect(table.rows.at(-1)![0]).toBe('January, 2024');
      expect(table.rowGroupKeys.slice(0, 12)).toEqual(Array(12).fill(2023));
      expect(table.rowGroupKeys.at(-1)).toBe(2024);
    }
    const details = view.sections.find(section => section.id === 'group')!.entries.find(entry => entry.id === 'monthly-details') as SavingsDataTable;
    expect(details.rows[0][0]).toBe('January, 2022');
    expect(details.rows[12][0]).toBe('January, 2023');
    expect(details.headers[1]).toBe('Actual Use');
    expect(details.units).toEqual(['', result.unit, '$', result.unit, '$', result.unit, '$', '$']);
    const pdf = savingsPdf(view, () => async () => 'chart');
    expect(pdf.sections).toContainEqual(expect.objectContaining({ type: 'table', title: 'Monthly Details', subHeaders: [...details.units], rowDividers: [12, 24] }));
    expect(pdf.sections).toContainEqual(expect.objectContaining({ type: 'table', title: 'Summary of Calculated Costs', subHeaders: ['', '$/' + result.unit] }));
    const chart = view.sections.find(section => section.id === 'group')!.entries.find(entry => entry.id === 'comparison-chart') as SavingsChart;
    expect(chart.type).toBe('line');
    expect(chart.savingsArea).toEqual({ actualSeries: 0, adjustedSeries: 1 });
    expect(savingsChartOption(chart).yAxis).toMatchObject({ scale: true });
    expect(savingsChartOption(chart).series).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'line', name: 'Actual Cost', data: result.years.map(year => result.tables.estimatedEnergyCostTable[year]?.group ?? null) }),
      expect.objectContaining({ type: 'line', name: 'Adjusted Cost' })
    ]));
  });
  it.each([[true, false], [false, true], [false, false], [true, true]])('selects group comparison table (%s) and chart (%s) independently in every output', (table, chart) => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    Object.assign(report.costSavingsReportSettings, { groupActualVsAdjustedTable: table, groupActualVsAdjustedGraph: chart });
    const view = costSavingsDocument(report, facility, analysis, calculateCostSavingsReport(request), {});
    const entries = view.sections.find(section => section.id === 'group')!.entries;
    expect(entries.some(entry => entry.id === 'comparison')).toBe(table);
    expect(entries.some(entry => entry.id === 'comparison-chart')).toBe(chart);
    const pdf = savingsPdf(view, () => async () => 'chart');
    expect(pdf.sections.filter(section => section.title === 'Actual vs Adjusted Costs')).toHaveLength(table || chart ? 1 : 0);
  });

  it.each([true, false])('preserves older reports combined comparison choice (%s)', combined => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    delete report.costSavingsReportSettings.groupActualVsAdjustedGraph;
    report.costSavingsReportSettings.groupActualVsAdjustedTable = combined;
    const view = costSavingsDocument(report, facility, analysis, calculateCostSavingsReport(request), {});
    const entries = view.sections.find(section => section.id === 'group')!.entries;
    expect(entries.some(entry => entry.id === 'comparison')).toBe(combined);
    expect(entries.some(entry => entry.id === 'comparison-chart')).toBe(combined);
  });
  it('shares section values with PDF and retains baseline omissions in charts', () => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    const view = costSavingsDocument(report, facility, analysis, calculateCostSavingsReport(request), { group: 'Electricity' });
    const entries = view.sections[0].entries;
    const annual = entries.find(entry => entry.id === 'annual-savings') as SavingsDataTable;
    expect(annual.rows).toEqual([['2023', '$ 483.00', '$ 483.00']]);
    expect(entries.find(entry => entry.id === 'annual-savings-chart')).toMatchObject({ labels: ['2023'] });
    const pdf = savingsPdf(view, () => async () => 'chart');
    expect(pdf.sections).toContainEqual(expect.objectContaining({ type: 'table', title: annual.title, rows: annual.rows }));
    expect(pdf.sections.some(section => section['title'] === 'Actual vs Adjusted Costs')).toBe(true);
  });

  it('groups related outputs under one heading, emphasizes period/total columns, and retains the exact v0 notice', () => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    const view = costSavingsDocument(report, facility, analysis, calculateCostSavingsReport(request), {});
    expect(view.introduction).toBe('The below cost savings are the estimated savings from avoided utility costs. They use the adjusted energy consumption (based on the selected model) and the blended utility rates provided in report setup (based on monthly data when provided). These avoided costs reflect the true energy cost savings as projects are completed.');
    expect(view.sections[0].hideTitle).toBe(true);
    const groups = savingsEntryGroups(view.sections[0]);
    expect(groups[0].entries.map(entry => entry.id)).toEqual(['annual-savings', 'annual-savings-chart']);
    expect((groups[0].entries[0] as SavingsDataTable).shadedColumns).toEqual([0, 2]);
    const pdf = savingsPdf(view, () => async () => 'chart');
    expect(pdf.sections.filter(section => section.title === 'Annual Avoided Cost Savings')).toHaveLength(1);
    expect(pdf.sections).toContainEqual(expect.objectContaining({ type: 'table', shadedColumns: [0, 2] }));
    expect(pdf.sections.some(section => section.title === 'Facility results')).toBe(false);
    expect(savingsEntryGroups({ ...view.sections[0], groupRelatedContent: false })[0].entries).toHaveLength(1);
  });

  it.each([[20.4, 30.4], [0, 0], [-15, 10], [-15, -10]])('places the total around per-year group bars (%s, %s) without adding it to savings', (first, second) => {
    const { request, report, facility, analysis } = costSavingsReportFixture();
    const calculated = calculateCostSavingsReport(request);
    const result = { ...calculated, groups: [...calculated.groups, { ...calculated.groups[0], idbGroupId: 'second' }],
      tables: { ...calculated.tables, costSavingsTable: { ...calculated.tables.costSavingsTable, 2023: { group: first, second } } } };
    const view = costSavingsDocument(report, facility, analysis, result, {});
    const chart = view.sections[0].entries.find(entry => entry.id === 'annual-savings-chart') as SavingsChart;
    expect(chart.series.at(-1)).toMatchObject({ name: 'Total', total: true, values: [first + second] });
    const option = savingsChartOption(chart);
    expect(option.yAxis).toMatchObject({ scale: false });
    expect(option.xAxis).toHaveLength(2);
    expect(option.series).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Total', xAxisIndex: 1, z: 1, barWidth: '60%' }),
      expect.objectContaining({ name: 'group', xAxisIndex: 0, z: 3 })
    ]));
    expect(nativeSavingsChart(chart, chart.title)).toBeUndefined();
  });

  it('preserves independent rate summaries and disabled child content settings', () => {
    const { request, report, facility, analysis } = costSavingsReportFixture('water');
    Object.assign(report.costSavingsReportSettings, { includeFacility: false, includeGroup: false });
    const projected = () => costSavingsDocument(report, facility, analysis, calculateCostSavingsReport(request), {});
    expect(projected().sections[0].entries.filter(entry => entry.kind !== 'notice').map(entry => entry.id)).toEqual(['entered-rates', 'converted-rates']);
    report.costSavingsReportSettings.userCostSummary = false;
    report.costSavingsReportSettings.calculatedCostSummary = false;
    expect(projected().sections).toEqual([]);
    expect(report.costSavingsReportSettings.annualSavingsTable).toBe(true);
  });
});
