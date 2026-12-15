import type * as ExcelJS from 'exceljs';
import BrowserExcelJS from 'exceljs/dist/exceljs.min.js';
import type { IdbAccount } from '@data/models/idbModels/account';
import type { IdbAccountReport } from '@data/models/idbModels/accountReport';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { EmissionsResults } from '@data/models/eGridEmissions';
import type { BetterClimateYearDetails } from '@domain/calculations/carbon-calculations/betterClimateYearsDetails';

export type EmissionsWorkbookYear = Pick<BetterClimateYearDetails,
  'year' | 'totalSquareFeet' | 'facilityIds' | 'onSiteGeneratedElectricity' | 'purchasedElectricity'
  | 'pppaElectricity' | 'vppaElectricity' | 'RECs' | 'fuelTotals' | 'vehicleFuelTotals'> & {
    readonly emissionsResults: Pick<EmissionsResults, 'totalScope1Emissions' | 'stationaryEmissions'
      | 'mobileTotalEmissions' | 'fugitiveEmissions' | 'processEmissions' | 'locationElectricityEmissions'
      | 'marketElectricityEmissions' | 'totalBiogenicEmissions'>;
  };

export interface EmissionsWorkbookInput {
  readonly account: Pick<IdbAccount, 'name' | 'fiscalYear' | 'fiscalYearMonth'> & {
    readonly sustainabilityQuestions: Pick<IdbAccount['sustainabilityQuestions'],
      'greenhouseReductionPercent' | 'greenhouseReductionTargetYear' | 'energyReductionGoal' | 'energyReductionPercent'>;
  };
  readonly report: Pick<IdbAccountReport, 'baselineYear' | 'reportYear'> & {
    readonly betterClimateReportSetup: Pick<IdbAccountReport['betterClimateReportSetup'], 'emissionsDisplay'>;
  };
  readonly summary: {
    readonly portfolioYearDetails: readonly EmissionsWorkbookYear[];
    readonly annualFacilitiesSummaries: readonly {
      readonly facility: Pick<IdbFacility, 'name' | 'size'>;
      readonly betterClimateYearDetails: readonly {
        readonly year: number;
        readonly emissionsResults: Pick<EmissionsResults, 'totalScope1Emissions' | 'scope2LocationEmissions' | 'scope2MarketEmissions'>;
      }[];
    }[];
  };
}

/** Populate the bundled DOE form without replacing its formulas or enabling legacy inactive notes. */
export async function buildEmissionsWorkbook(template: ArrayBuffer, input: EmissionsWorkbookInput,
  signal?: AbortSignal): Promise<Blob> {
  signal?.throwIfAborted();
  const { baselineYear, reportYear } = input.report;
  // Row 8 derives every header from D6: D:Q is the complete, formula-backed year range.
  if (!Number.isInteger(baselineYear) || !Number.isInteger(reportYear) || reportYear < baselineYear
    || reportYear - baselineYear >= 14) {
    throw new Error('The DOE Emissions Excel template supports at most 14 consecutive years (baseline through reporting year). Choose a reporting year within 13 years of the baseline.');
  }
  if (!input.summary.portfolioYearDetails.length) throw new Error('No DOE Emissions report periods are available.');
  const years = new Set<number>();
  for (const detail of input.summary.portfolioYearDetails) {
    if (!Number.isInteger(detail.year) || detail.year < baselineYear || detail.year > reportYear || years.has(detail.year)) {
      throw new Error(`DOE Emissions portfolio year ${detail.year} is duplicate or outside the selected ${baselineYear}–${reportYear} range. Regenerate the report before exporting.`);
    }
    years.add(detail.year);
  }
  if (!template.byteLength) throw new Error('The DOE Emissions Excel template is empty. Reload VERIFI and try again.');
  const workbook: ExcelJS.Workbook = new BrowserExcelJS.Workbook();
  try { await workbook.xlsx.load(template); }
  catch { throw new Error('The DOE Emissions Excel template could not be read. Reload VERIFI and try again.'); }
  signal?.throwIfAborted();
  const portfolio = workbook.getWorksheet('Portfolio Emissions');
  const facilities = workbook.getWorksheet('Facility Emissions');
  if (!portfolio || !facilities) {
    throw new Error('The DOE Emissions Excel template is missing its Portfolio Emissions or Facility Emissions worksheet. Reload VERIFI and try again.');
  }
  const { account, report } = input, questions = account.sustainabilityQuestions;
  portfolio.getCell('D3').value = account.name;
  portfolio.getCell('D5').value = questions.greenhouseReductionPercent / 100;
  portfolio.getCell('D6').value = baselineYear;
  portfolio.getCell('D7').value = questions.greenhouseReductionTargetYear;
  const monthEnds = ['January 31', 'February 29', 'March 31', 'April 30', 'May 31', 'June 30',
    'July 31', 'August 31', 'September 30', 'October 31', 'November 30'];
  portfolio.getCell('J5').value = account.fiscalYear === 'calendarYear'
    ? 'Calendar Year (December 31)' : monthEnds[account.fiscalYearMonth] ?? 'Calendar Year (December 31)';
  portfolio.getCell('J6').value = report.betterClimateReportSetup.emissionsDisplay === 'location'
    ? 'Location-Based GHG Goal' : 'Market-Based GHG Goal';
  if (questions.energyReductionGoal) portfolio.getCell('J7').value = questions.energyReductionPercent / 100;
  for (const detail of input.summary.portfolioYearDetails) {
    signal?.throwIfAborted();
    writeYear(portfolio, String.fromCharCode(68 + detail.year - baselineYear), detail);
  }
  facilities.getCell('C3').value = reportYear;
  input.summary.annualFacilitiesSummaries.forEach((summary, index) => {
    signal?.throwIfAborted();
    const row = index + 6;
    facilities.getCell(`B${row}`).value = summary.facility.name;
    facilities.getCell(`C${row}`).value = summary.facility.size;
    const detail = summary.betterClimateYearDetails.find(item => item.year === reportYear);
    if (detail) {
      facilities.getCell(`F${row}`).value = detail.emissionsResults.totalScope1Emissions;
      facilities.getCell(`G${row}`).value = detail.emissionsResults.scope2LocationEmissions;
      facilities.getCell(`H${row}`).value = detail.emissionsResults.scope2MarketEmissions;
    }
  });
  const bytes = await workbook.xlsx.writeBuffer();
  signal?.throwIfAborted();
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const FUELS: readonly (readonly [number, readonly string[]])[] = [
  [43, ['Purchased Steam']], [44, ['District Hot Water']],
  [45, ['Purchased Chilled Water (Engine-driven Compressor)', 'Purchased Chilled Water (Electric-driven Compressor)', 'Purchased Chilled Water (Absorption Chiller)']],
  [46, ['Natural Gas']], [47, ['Distillate Fuel Oil', 'Fuel Oil #1', 'Fuel Oil #2', 'Fuel Oil #4']],
  [48, ['Propane']], [49, ['Coke']], [50, ['Coal (anthracite)', 'Coal (bituminous)', 'Coal (Lignite)', 'Coal (subbituminous)']],
  [51, ['Residual Fuel Oil', 'Fuel Oil #5 (Navy Special)', 'Fuel Oil #6 (high sulfur)', 'Fuel Oil #6 (low sulfur)']],
  [52, ['Biomass']], [53, ['Renewable Natural Gas']], [54, ['Hydrogen']], [55, ['Gasoline']],
  [56, ['Diesel']], [57, ['Biodiesel (100%)']], [58, []], [59, ['Liquefied Natural Gas (LNG)']], [60, ['Ethanol (100%)']]
];
const VEHICLE_FUELS: readonly (readonly [number, readonly string[]])[] = [
  [67, []], [68, ['Gasoline', 'Gasoline (2-stroke)', 'Gasoline (4-stroke)']], [69, ['Diesel']],
  [70, ['Biodiesel']], [71, []], [72, ['LPG']], [73, ['Ethanol (100%)']]
];
type Fuel = { fuelType: string; total: number };

function writeYear(sheet: ExcelJS.Worksheet, column: string, detail: EmissionsWorkbookYear): void {
  const emissions = detail.emissionsResults;
  const values: readonly (readonly [number, number])[] = [
    [12, detail.totalSquareFeet], [13, detail.facilityIds.length],
    [17, emissions.totalScope1Emissions], [18, emissions.stationaryEmissions], [19, emissions.mobileTotalEmissions],
    [20, emissions.fugitiveEmissions], [21, emissions.processEmissions], [22, emissions.locationElectricityEmissions],
    [23, emissions.marketElectricityEmissions], [27, emissions.totalBiogenicEmissions],
    [37, detail.onSiteGeneratedElectricity], [38, detail.purchasedElectricity], [39, detail.pppaElectricity],
    [40, detail.vppaElectricity], [41, detail.RECs]
  ];
  values.forEach(([row, value]) => sheet.getCell(`${column}${row}`).value = value);
  writeFuels(sheet, column, FUELS, detail.fuelTotals, detail.fuelTotals, 61);
  // The legacy two-other-vehicle-fuel branch intentionally looks up portfolio totals.
  writeFuels(sheet, column, VEHICLE_FUELS, detail.vehicleFuelTotals, detail.fuelTotals, 74);
}

function writeFuels(sheet: ExcelJS.Worksheet, column: string,
  rows: readonly (readonly [number, readonly string[]])[], totals: readonly Fuel[], splitTotals: readonly Fuel[], otherRow: number): void {
  const used = new Set<string>();
  const usage = (types: readonly string[], fuels: readonly Fuel[]) => types.reduce((sum, type) => {
    const fuel = fuels.find(item => item.fuelType === type);
    if (fuel) used.add(type);
    return sum + (fuel?.total ?? 0);
  }, 0);
  for (const [row, types] of rows) sheet.getCell(`${column}${row}`).value = usage(types, totals);
  const other = totals.filter(item => !used.has(item.fuelType));
  if (other.length === 2) {
    other.forEach((fuel, index) => {
      sheet.getCell(`${column}${otherRow + index}`).value = usage([fuel.fuelType], splitTotals);
      sheet.getCell(`B${otherRow + index}`).value = `Other Fuel${otherRow === 74 ? 's' : ''} (${fuel.fuelType}) (MMBtu)`;
    });
  } else if (other.length) {
    sheet.getCell(`B${otherRow}`).value = `Other Fuel (${other.map(item => item.fuelType).join(', ')}) (MMBtu)`;
    sheet.getCell(`${column}${otherRow}`).value = other.reduce((sum, item) => sum + item.total, 0);
  }
}
