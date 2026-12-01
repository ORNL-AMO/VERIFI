import { BetterClimateReportSetup } from '@data/models/overview-report';
import { EmissionsResults } from '@data/models/eGridEmissions';
import { BetterClimateYearDetails } from '@domain/calculations/carbon-calculations/betterClimateYearsDetails';
import { EmissionsReportSummary } from '@domain/reports/emissions/emissions-report-summary';
import { V1EChartsOption } from '@app/v1/shared/charts/echarts';

export interface EmissionsCell {
  readonly value: string | number;
  readonly text: string;
  readonly fillPercent?: number;
  readonly shade?: 'positive' | 'negative';
  readonly shadePercent?: number;
  readonly indent?: 1 | 2;
  readonly emphasized?: boolean;
}
export interface EmissionsTable {
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly EmissionsCell[])[];
  readonly sortable?: boolean;
  readonly columnGroups?: readonly { readonly label: string; readonly span: number }[];
  readonly columnHeadings?: readonly string[];
  readonly totals?: readonly EmissionsCell[];
}
export interface EmissionsChart {
  readonly title: string;
  readonly option: V1EChartsOption;
  readonly data: EmissionsTable;
}
export interface EmissionsSection {
  readonly title: string;
  readonly tables: readonly EmissionsTable[];
  readonly charts: readonly EmissionsChart[];
  readonly note?: string;
  readonly facilityTable?: EmissionsTable;
  readonly noteBeforeCharts?: boolean;
}
type Year = BetterClimateYearDetails;
type EmissionsKey = keyof EmissionsResults;

export function emissionsCell(value: number | string, percent = false, showZero = false): EmissionsCell {
  if (typeof value === 'string') return { value, text: value };
  const text = !Number.isFinite(value) || (!value && !showZero) ? '—'
    : percent ? `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} %`
    : Math.abs(value) < .00001 ? '0'
    : Math.abs(value) < 10000 ? value.toLocaleString(undefined, { maximumSignificantDigits: 5 })
    : value.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return { value, text };
}

export function emissionsTableYears(report: EmissionsReportSummary, skip: boolean): number[] {
  return report.portfolioYearDetails.filter(year => !skip || report.reportYear - report.baselineYear <= 3
    || [report.baselineYear, report.reportYear - 1, report.reportYear].includes(year.year)).map(year => year.year);
}

function yearTable(title: string, years: Year[], rows: readonly { label: string; value: (year: Year) => number; percent?: boolean; showZero?: boolean; indent?: 1 | 2; emphasized?: boolean }[]): EmissionsTable {
  return { title, columns: ['', ...years.map(year => String(year.year))],
    rows: rows.map(row => [{ ...emissionsCell(row.label), indent: row.indent }, ...years.map(year => emissionsCell(row.value(year), row.percent, row.showZero))]
      .map(cell => row.emphasized ? { ...cell, emphasized: true } : cell)) };
}

function metricColumns(years: Year[], settings: BetterClimateReportSetup) {
  return [
    ...(settings.includeEmissionsInTables ? years.map(year => ({ year: year.year, label: `${year.year} · Emissions (Metric tons CO₂e)`, kind: 'emissionsResults' as const })) : []),
    ...(settings.includePercentReductionsInTables ? years.map(year => ({ year: year.year, label: `${year.year} · Reduction (%)`, kind: 'percentReductions' as const })) : []),
    ...(settings.includePercentContributionsInTables ? years.map(year => ({ year: year.year, label: `${year.year} · Contribution (%)`, kind: 'relativeContribution' as const })) : [])
  ];
}

function metricHeaders(years: Year[], settings: BetterClimateReportSetup, firstColumn: string) {
  const groups = [
    ...(settings.includeEmissionsInTables ? [{ label: 'Emissions (Metric tons CO₂e)', span: years.length }] : []),
    ...(settings.includePercentReductionsInTables ? [{ label: 'Percent Reduction', span: years.length }] : []),
    ...(settings.includePercentContributionsInTables ? [{ label: 'Percent Contribution', span: years.length }] : [])
  ];
  return { columnGroups: groups, columnHeadings: [firstColumn, ...groups.flatMap(() => years.map(year => String(year.year)))] };
}

export function emissionsComparisonCell(value: number, minimum: number, maximum: number): EmissionsCell {
  const cell = emissionsCell(value, true);
  const limit = value > 0 ? maximum : minimum;
  if (!Number.isFinite(value) || value === 0 || !Number.isFinite(limit) || limit === 0) return cell;
  return { ...cell, shade: value > 0 ? 'positive' : 'negative', shadePercent: Math.min(1, Math.abs(value / limit)) * 30 };
}

export function formatEmissionsTooltipValue(value: unknown, unit: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(4)} ${unit}` : '—';
}

function timeChart(title: string, years: Year[], series: { name: string; values: number[]; type: 'bar' | 'line'; percent?: boolean; color?: string; hidden?: boolean; dashed?: boolean }[], unit: string): EmissionsChart {
  const data: EmissionsTable = { title: `${title} data`, columns: ['Year', ...series.map(item => `${item.name}${item.percent ? ' (%)' : ` (${unit})`}`)],
    rows: years.map((year, index) => [emissionsCell(String(year.year)), ...series.map(item => emissionsCell(item.values[index], item.percent, true))]) };
  return { title, data, option: {
    animation: false, aria: { enabled: true }, tooltip: { trigger: 'axis', confine: true },
    legend: { type: 'scroll', bottom: 0, selected: Object.fromEntries(series.map(item => [item.name, !item.hidden])) },
    grid: { left: 70, right: series.some(item => item.percent) ? 65 : 25, top: 45, bottom: 85 },
    xAxis: { type: 'category', data: years.map(year => String(year.year)), axisLabel: { hideOverlap: true } },
    yAxis: [{ type: 'value', name: unit }, ...(series.some(item => item.percent) ? [{ type: 'value' as const, name: '%' }] : [])],
    series: series.map(item => ({ name: item.name, type: item.type, yAxisIndex: item.percent ? 1 : 0,
      tooltip: { valueFormatter: value => formatEmissionsTooltipValue(value, item.percent ? '%' : unit) },
      data: item.values.map(value => Number.isFinite(value) ? value : null),
      ...(item.dashed ? { lineStyle: { type: 'dashed' as const, width: 3, color: item.color }, z: 3 } : {}),
      ...(item.color ? { itemStyle: { color: item.color } } : {}) }))
  } };
}

function energyTable(title: string, years: Year[], kind: 'total' | 'stationary' | 'vehicle'): EmissionsTable {
  const fuelKey = kind === 'total' ? 'fuelTotals' : kind === 'stationary' ? 'stationaryFuelTotals' : 'vehicleFuelTotals';
  const electricity: { label: string; value: (year: Year) => number; indent?: 1 | 2 }[] = kind === 'vehicle' ? [] : [
    { label: 'Total Electricity Consumption (MWh)', value: year => year.totalElectricity },
    { label: 'Renewable Energy Generated and Used On-site (MWh)', value: year => year.onSiteGeneratedElectricity, indent: 1 },
    { label: 'Purchased or Acquired Electricity (MWh)', value: year => year.purchasedElectricity, indent: 1 },
    { label: 'Physical PPAs, Competitive or Utility Products, CCAs, Self-supply (MWh)', value: year => year.pppaElectricity, indent: 2 },
    { label: 'Financial / Virtual PPAs (MWh)', value: year => year.vppaElectricity, indent: 2 },
    { label: 'Unbundle RECs (MWh)', value: year => year.RECs, indent: 2 },
    { label: 'Remaining Grid (MWh)', value: year => year.gridElectricity, indent: 2 }
  ];
  return yearTable(title, years, [...electricity,
    ...(years[0]?.[fuelKey] ?? []).map((fuel, index) => ({ label: `${fuel.fuelType} (MMBtu)`, value: (year: Year) => year[fuelKey][index]?.total })),
    { label: 'Total Energy Use (MMBtu)', value: year => kind === 'total' ? year.totalEnergyUse : kind === 'stationary' ? year.totalStationaryEnergyUse : year.totalVehicleEnergyUse, emphasized: true }
  ]);
}

function facilitySection(report: EmissionsReportSummary, years: Year[], settings: BetterClimateReportSetup, key: EmissionsKey, title: string): EmissionsSection {
  const columns = metricColumns(years, settings);
  const ranges = columns.map(column => {
    const values = report.annualFacilitiesSummaries.map(facility => facility.betterClimateYearDetails
      .find(year => year.year === column.year)?.[column.kind][key]).filter(Number.isFinite);
    return { minimum: Math.min(0, ...values), maximum: Math.max(0, ...values) };
  });
  const facilities = [...report.annualFacilitiesSummaries].sort((a, b) =>
    (b.betterClimateYearDetails.at(-1)?.emissionsResults[key] ?? 0) - (a.betterClimateYearDetails.at(-1)?.emissionsResults[key] ?? 0));
  const annual: EmissionsTable = { title: `${title} by facility`, columns: ['Facility Name', ...columns.map(column => column.label)], sortable: true,
    ...metricHeaders(years, settings, 'Facility Name'),
    totals: [emissionsCell('Totals'), ...columns.map(column => {
      const year = report.portfolioYearDetails.find(year => year.year === column.year)!;
      return emissionsCell(column.kind === 'emissionsResults' ? year.emissionsResults[key] : year.percentReductions[key], column.kind !== 'emissionsResults');
    })],
    rows: facilities.map(facility => [emissionsCell(facility.facility.name), ...columns.map((column, index) => {
      const year = facility.betterClimateYearDetails.find(item => item.year === column.year);
      const value = year?.[column.kind][key];
      if (column.kind !== 'emissionsResults') return emissionsComparisonCell(value, ranges[index].minimum, ranges[index].maximum);
      const total = report.portfolioYearDetails.find(year => year.year === column.year)?.emissionsResults[key];
      return { ...emissionsCell(value), fillPercent: Number.isFinite(value) && Number.isFinite(total) && total > 0
        ? Math.min(100, Math.abs(value) / total * 100) : undefined };
    })]) };
  const tables: EmissionsTable[] = [], charts: EmissionsChart[] = [];
  for (const metric of ['percentReductions', 'relativeContribution'] as const) {
    if (metric === 'percentReductions' ? !settings.includePercentReductionsInTables : !settings.includePercentContributionsInTables) continue;
    const label = metric === 'percentReductions' ? 'Savings' : 'Contribution';
    const ranked = [...report.annualFacilitiesSummaries].sort((a, b) =>
      b.betterClimateYearDetails.at(-1)?.[metric][key] - a.betterClimateYearDetails.at(-1)?.[metric][key]);
    const count = Math.min(settings.numberOfTopPerformers, ranked.length);
    const selected = new Set([...ranked.slice(0, count), ...ranked.slice(-count || ranked.length)].map(item => item.facility.guid));
    tables.push({ title: `Top and bottom performers · ${label}`, columns: ['Change', `Top ${settings.numberOfTopPerformers}`, label, `Low ${settings.numberOfTopPerformers}`, label], sortable: true,
      rows: Array.from({ length: count }, (_, index) => {
        const high = ranked[index], low = ranked[ranked.length - 1 - index];
        return [emissionsCell(index + 1, false, true), emissionsCell(high.facility.name), emissionsCell(high.betterClimateYearDetails.at(-1)?.[metric][key], true),
          emissionsCell(low.facility.name), emissionsCell(low.betterClimateYearDetails.at(-1)?.[metric][key], true)];
      }) });
    charts.push(timeChart(`${label} By Facility`, report.portfolioYearDetails, [
      ...ranked.map(facility => ({ name: facility.facility.name, values: facility.betterClimateYearDetails.map(year => year[metric][key]),
        type: 'line' as const, color: facility.facility.color, hidden: !selected.has(facility.facility.guid) })),
      ...(metric === 'percentReductions' ? [{ name: 'Corporate', values: report.portfolioYearDetails.map(year => year.percentReductions[key]),
        type: 'line' as const, color: 'var(--v1-text)', dashed: true }] : [])
    ], '%'));
  }
  return { title, tables, charts, facilityTable: annual };
}

export function buildEmissionsReportView(report: EmissionsReportSummary, settings: BetterClimateReportSetup, fiscalYear = 'calendarYear'): readonly EmissionsSection[] {
  const includedYears = new Set(emissionsTableYears(report, settings.skipIntermediateYears));
  const years = report.portfolioYearDetails.filter(year => includedYears.has(year.year));
  const full = report.portfolioYearDetails, sections: EmissionsSection[] = [];
  const basis = settings.emissionsDisplay === 'market' ? 'Market-Based' : 'Location-Based';
  if (settings.includePortfolioInformation) sections.push({ title: 'Portfolio Information', charts: [], tables: [{
    title: 'Portfolio Information', columns: ['Year', ...years.map(year => `${fiscalYear === 'nonCalendarYear' ? 'FY - ' : ''}${year.year}`)], rows: [
      [{ ...emissionsCell('Square Feet'), emphasized: true }, ...years.map(year => ({ value: year.totalSquareFeet,
        text: year.totalSquareFeet ? year.totalSquareFeet.toLocaleString(undefined, { maximumFractionDigits: 3 }) : '—' }))],
      [{ ...emissionsCell('Number of Facilities'), emphasized: true }, ...years.map(year => emissionsCell(year.facilityIds.length, false, true))]
    ]
  }] });
  if (settings.includeAbsoluteEmissions) {
    const keys: { key: EmissionsKey; label: string; always?: boolean; indent?: 1 }[] = [
      { key: 'totalScope1Emissions', label: 'Scope 1 Emissions', always: true },
      { key: 'stationaryEmissions', label: 'Stationary Emissions', indent: 1 }, { key: 'mobileTotalEmissions', label: 'Mobile Emissions', indent: 1 },
      { key: 'fugitiveEmissions', label: 'Fugitive Emissions', indent: 1 }, { key: 'processEmissions', label: 'Process Emissions', indent: 1 },
      { key: 'locationElectricityEmissions', label: 'Scope 2 Emissions (Location-Based) from Electricity & District Energy', always: true },
      { key: 'marketElectricityEmissions', label: 'Scope 2 Emissions (Market-Based) from Electricity & District Energy', always: true },
      { key: 'otherScope2Emissions', label: 'Other Scope 2 Emissions', always: true, indent: 1 },
      { key: 'totalBiogenicEmissions', label: 'If Applicable: Bioenergy and Biomass Emissions', indent: 1 }
    ];
    const columns = metricColumns(years, settings);
    const rows = keys.filter(item => item.always || years.some(year => !!year.emissionsResults[item.key])).map(item => [{ ...emissionsCell(item.label), indent: item.indent, emphasized: !item.indent },
      ...columns.map(column => { const year = years.find(item => item.year === column.year)!;
        if (column.kind === 'relativeContribution'
          && ((item.key === 'locationElectricityEmissions' && settings.emissionsDisplay !== 'location')
            || (item.key === 'marketElectricityEmissions' && settings.emissionsDisplay !== 'market'))) return emissionsCell(NaN, true);
        return emissionsCell((column.kind === 'relativeContribution' ? year.totalContribution : year[column.kind])[item.key], column.kind !== 'emissionsResults'); })]);
    rows.push([emissionsCell('Total Emissions (Metric Tons)'), ...columns.map(column => {
      const year = years.find(item => item.year === column.year)!;
      return emissionsCell(column.kind === 'emissionsResults' ? year.totalEmissions : year.percentEmissionsReduction, column.kind !== 'emissionsResults');
    })].map(cell => ({ ...cell, emphasized: true })));
    const chartKeys: { key: EmissionsKey; label: string }[] = [
      { key: settings.emissionsDisplay === 'market' ? 'scope2MarketEmissions' : 'scope2LocationEmissions', label: `Scope 2: Electricity (${settings.emissionsDisplay === 'market' ? 'Market' : 'Location'})` },
      { key: 'otherScope2Emissions', label: 'Scope 2: Other' },
      { key: 'stationaryEmissions', label: 'Scope 1: Stationary' }, { key: 'mobileTotalEmissions', label: 'Scope 1: Mobile' },
      { key: 'fugitiveEmissions', label: 'Scope 1: Fugitive' }, { key: 'processEmissions', label: 'Scope 1: Process' }
    ];
    sections.push({ title: 'Absolute Emissions (Metric tonne CO₂e)', note: `Total Emissions shown using ${basis} Scope 2 Emissions.`, noteBeforeCharts: true,
      tables: [{ title: 'Absolute Emissions (Metric tonne CO₂e)', columns: ['', ...columns.map(column => column.label)],
        ...metricHeaders(years, settings, ''), rows }],
      charts: [timeChart('Absolute Emissions (Metric tonne CO₂e)', full, chartKeys.filter(item => full.some(year => !!year.emissionsResults[item.key]))
        .map(item => ({ name: item.label, values: full.map(year => year.emissionsResults[item.key]), type: 'bar' })), 'Metric tonne CO₂e')] });
  }
  if (settings.includeGHGEmissionsReductions) sections.push({ title: 'GHG Emissions Reductions', note: `Emissions reductions calculated using ${basis} Scope 2 Emissions.`,
    tables: [yearTable('GHG Emissions Reductions', years, [
      { label: 'GHG Emissions Reductions (tonne CO₂e)', value: year => year.totalEmissionsReduction },
      { label: 'GHG Emissions Reductions (%)', value: year => year.percentEmissionsReduction, percent: true }
    ])], charts: [timeChart('GHG Emissions Reductions', full, [
      { name: 'Total Emissions Reduction', values: full.map(year => year.totalEmissionsReduction), type: 'bar' },
      { name: 'Percent Reduction', values: full.map(year => year.percentEmissionsReduction), type: 'line', percent: true }
    ], 'tonne CO₂e')] });
  if (settings.includePortfolioEnergyUse) sections.push({ title: 'Total Energy Use for Portfolio', tables: [energyTable('Total Energy Use for Portfolio', years, 'total')], charts: [] });
  if (settings.includeStationaryEnergyUse) sections.push({ title: 'Total Stationary Energy Use for Portfolio', tables: [energyTable('Total Stationary Energy Use for Portfolio', years, 'stationary')], charts: [] });
  if (settings.includeVehicleEnergyUse) sections.push({ title: 'Energy Use for Vehicles', tables: [energyTable('Energy Use for Vehicles', years, 'vehicle')], charts: [] });
  if (settings.includeCalculationsForGraphs) sections.push({ title: 'Calculations for Graphs', charts: [], tables: [yearTable('Calculations for Graphs', years, [
    { label: 'Goal for Emissions', value: year => year.year === report.baselineYear ? year.goalForEmissions : undefined, showZero: true },
    { label: 'Annual Percent Improvement', value: year => year.annualPercentImprovement, percent: true },
    { label: 'Scope 2 Total Energy Use (MMBtu)', value: year => year.scope2EnergyUse },
    { label: 'Portfolio Average Scope 2 Emission Factor - Market Based (kg CO₂e/MMBtu)', value: year => year.scope2MarketEmissionsFactor },
    { label: 'Portfolio Average Scope 2 Emission Factor - Location Based (kg CO₂e/MMBtu)', value: year => year.scope2LocationEmissionsFactor },
    { label: 'Decrease in Scope 2 Energy Use (MMBtu)', value: year => year.decreaseInScope2EnergyUse },
    { label: 'Increase in Onsite Renewable Energy Use (MMBtu)', value: year => year.increaseInOnsiteRenewables },
    { label: 'Increase in Offsite Renewable Energy Use (MMBtu)', value: year => year.increaseInOffsiteRenewables },
    { label: 'Emissions Reduction from Change in Scope 2 Emissions Factor (Metric tons CO₂e)', value: year => year.emissionsReductionChange }
  ]), yearTable('Emissions Reduction Components', years, [
    { label: 'Scope 1 Stationary', value: year => year.reductions.stationaryEmissions },
    { label: 'Scope 1 Mobile', value: year => year.reductions.mobileTotalEmissions },
    { label: 'Scope 1 Fugitive & Process', value: year => year.reductions.fugitiveEmissions },
    { label: 'Scope 2 Change in Energy Use', value: year => year.scope2ChangeInEnergyUse },
    { label: 'Scope 2 On-site Renewables', value: year => year.scope2OnsiteRenewablesReductions },
    { label: 'Scope 2 Off-site Renewables', value: year => year.scope2OffsiteRenewablesReductions },
    { label: 'Scope 2 Greening of Grid / Other', value: year => year.scope2GreenOfGridReductions },
    { label: 'Total', value: year => year.totalEmissionsReduction }
  ])] });
  if (settings.includeFacilitySummaries) sections.push(
    facilitySection(report, years, settings, 'totalScope1Emissions', 'Scope 1 Facility Emissions'),
    facilitySection(report, years, settings, 'scope2MarketEmissions', 'Scope 2 Market Based Facility Emissions'),
    facilitySection(report, years, settings, 'scope2LocationEmissions', 'Scope 2 Location Based Facility Emissions'));
  return sections;
}
