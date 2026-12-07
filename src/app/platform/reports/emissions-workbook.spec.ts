import { readFileSync } from 'fs';
import { join } from 'path';
import { createHash } from 'crypto';
import * as ExcelJS from 'exceljs';
import { vi } from 'vitest';
import { buildEmissionsWorkbook, EmissionsWorkbookInput, EmissionsWorkbookYear } from './emissions-workbook';
import { EmissionsAssets } from './emissions-assets.service';

function template(): ArrayBuffer {
  return Uint8Array.from(readFileSync(join(process.cwd(), 'src', 'assets', 'csv_templates', 'Emissions-Reporting.xlsx'))).buffer;
}
async function read(blob: Blob): Promise<ExcelJS.Workbook> {
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return workbook;
}
function year(year = 2020): EmissionsWorkbookYear {
  return {
    year, totalSquareFeet: 100, facilityIds: ['one', 'two'], onSiteGeneratedElectricity: 11,
    purchasedElectricity: 12, pppaElectricity: 13, vppaElectricity: 14, RECs: 15,
    fuelTotals: [], vehicleFuelTotals: [],
    emissionsResults: { totalScope1Emissions: 21, stationaryEmissions: 22, mobileTotalEmissions: 23,
      fugitiveEmissions: 24, processEmissions: 25, locationElectricityEmissions: 26,
      marketElectricityEmissions: 27, totalBiogenicEmissions: 28 }
  };
}
function input(): EmissionsWorkbookInput {
  return {
    account: { name: 'Portfolio', fiscalYear: 'calendarYear', fiscalYearMonth: 0,
      sustainabilityQuestions: { greenhouseReductionPercent: 50, greenhouseReductionTargetYear: 2030,
        energyReductionGoal: true, energyReductionPercent: 25 } },
    report: { baselineYear: 2020, reportYear: 2021, betterClimateReportSetup: { emissionsDisplay: 'location' } },
    summary: { portfolioYearDetails: [year(), year(2021)], annualFacilitiesSummaries: [
      { facility: { name: 'Facility A', size: 200 }, betterClimateYearDetails: [
        { year: 2020, emissionsResults: { totalScope1Emissions: 999, scope2LocationEmissions: 998, scope2MarketEmissions: 997 } },
        { year: 2021, emissionsResults: { totalScope1Emissions: 31, scope2LocationEmissions: 32, scope2MarketEmissions: 33 } }
      ] },
      { facility: { name: 'No reporting year', size: 0 }, betterClimateYearDetails: [] }
    ] }
  };
}

describe('DOE Emissions workbook', () => {
  it('preserves the binary source, sheet order/visibility, formulas, styles, and inactive notes', async () => {
    const bytes = template(), before = new Uint8Array(bytes).slice();
    expect(createHash('sha256').update(before).digest('hex')).toBe('dbaf37e6b4533e9fa0cb845bd7ee0c8d91231adc9bbf5ef4dc06a05185921d2e');
    const original = new ExcelJS.Workbook();
    await original.xlsx.load(bytes);
    await original.xlsx.load(await original.xlsx.writeBuffer());
    const workbook = await read(await buildEmissionsWorkbook(bytes, input()));
    expect(new Uint8Array(bytes)).toEqual(before);
    expect(workbook.worksheets.map(sheet => [sheet.name, sheet.state])).toEqual(original.worksheets.map(sheet => [sheet.name, sheet.state]));
    for (const master of original.worksheets) {
      const sheet = workbook.getWorksheet(master.name)!;
      master.eachRow(row => row.eachCell(cell => {
        if (cell.type === ExcelJS.ValueType.Formula) expect(sheet.getCell(cell.address).value, `${master.name}!${cell.address}`).toEqual(cell.value);
      }));
      if (master.name !== 'Portfolio Emissions' && master.name !== 'Facility Emissions') {
        expect(sheet.getSheetValues()).toEqual(master.getSheetValues());
      }
    }
    const portfolio = workbook.getWorksheet('Portfolio Emissions')!, master = original.getWorksheet('Portfolio Emissions')!;
    expect(portfolio.getCell('D5').style).toEqual(master.getCell('D5').style);
    expect(portfolio.getColumn('D').width).toBe(master.getColumn('D').width);
    expect(portfolio.pageSetup).toEqual(master.pageSetup);
    expect((portfolio.model as ExcelJS.WorksheetModel & { merges: string[] }).merges)
      .toEqual((master.model as ExcelJS.WorksheetModel & { merges: string[] }).merges);
  });

  it('maps portfolio/facility fields, fractions and zero without replacing calculated totals', async () => {
    const data = input();
    data.summary.portfolioYearDetails[0].totalSquareFeet = 0;
    const workbook = await read(await buildEmissionsWorkbook(template(), data));
    const sheet = workbook.getWorksheet('Portfolio Emissions')!;
    for (const [cell, value] of Object.entries({
      D3: 'Portfolio', D5: .5, D6: 2020, D7: 2030, J5: 'Calendar Year (December 31)',
      J6: 'Location-Based GHG Goal', J7: .25, D12: 0, D13: 2,
      D17: 21, D18: 22, D19: 23, D20: 24, D21: 25, D22: 26, D23: 27, D27: 28,
      D37: 11, D38: 12, D39: 13, D40: 14, D41: 15, D58: 0, D67: 0, D71: 0
    })) expect(sheet.getCell(cell).value, cell).toBe(value);
    const facilities = workbook.getWorksheet('Facility Emissions')!;
    for (const [cell, value] of Object.entries({
      C3: 2021, B6: 'Facility A', C6: 200, F6: 31, G6: 32, H6: 33, B7: 'No reporting year', C7: 0
    })) expect(facilities.getCell(cell).value, cell).toBe(value);
    expect(facilities.getCell('F7').value).toBeNull();
    expect(facilities.getCell('D6').value).toBeNull();
    expect(facilities.getCell('E6').value).toBeNull();
  });

  it.each([
    [0, 'January 31'], [1, 'February 29'], [2, 'March 31'], [3, 'April 30'], [4, 'May 31'],
    [5, 'June 30'], [6, 'July 31'], [7, 'August 31'], [8, 'September 30'], [9, 'October 31'],
    [10, 'November 30'], [11, 'Calendar Year (December 31)']
  ])('preserves fiscal end month %s and market-based/disabled goal conventions', async (month, label) => {
    const data = input();
    Object.assign(data.account, { fiscalYear: 'nonCalendarYear', fiscalYearMonth: month });
    data.account.sustainabilityQuestions.energyReductionGoal = false;
    data.report.betterClimateReportSetup.emissionsDisplay = 'market';
    const workbook = await read(await buildEmissionsWorkbook(template(), data)), sheet = workbook.getWorksheet('Portfolio Emissions')!;
    expect(sheet.getCell('J5').value).toBe(label);
    expect(sheet.getCell('J6').value).toBe('Market-Based GHG Goal');
    expect(sheet.getCell('J7').value).toBeNull();
  });

  it('preserves legacy fuel aliases, first-match totals and two-other-vehicle lookup conventions', async () => {
    const data = input(), detail = data.summary.portfolioYearDetails[0];
    detail.fuelTotals = [
      { fuelType: 'Purchased Steam', total: 1 }, { fuelType: 'District Hot Water', total: 2 },
      ...['Purchased Chilled Water (Engine-driven Compressor)', 'Purchased Chilled Water (Electric-driven Compressor)', 'Purchased Chilled Water (Absorption Chiller)'].map(fuelType => ({ fuelType, total: 3 })),
      { fuelType: 'Natural Gas', total: 4 }, { fuelType: 'Natural Gas', total: 400 },
      ...['Distillate Fuel Oil', 'Fuel Oil #1', 'Fuel Oil #2', 'Fuel Oil #4'].map(fuelType => ({ fuelType, total: 5 })),
      ...['Coal (anthracite)', 'Coal (bituminous)', 'Coal (Lignite)', 'Coal (subbituminous)'].map(fuelType => ({ fuelType, total: 6 })),
      ...['Residual Fuel Oil', 'Fuel Oil #5 (Navy Special)', 'Fuel Oil #6 (high sulfur)', 'Fuel Oil #6 (low sulfur)'].map(fuelType => ({ fuelType, total: 7 })),
      ...['Propane', 'Coke', 'Biomass', 'Renewable Natural Gas', 'Hydrogen', 'Gasoline', 'Diesel', 'Biodiesel (100%)', 'Liquefied Natural Gas (LNG)', 'Ethanol (100%)'].map(fuelType => ({ fuelType, total: 8 })),
      { fuelType: 'Custom A', total: 90 }, { fuelType: 'Custom B', total: 91 }
    ];
    detail.vehicleFuelTotals = [
      ...['Gasoline', 'Gasoline (2-stroke)', 'Gasoline (4-stroke)', 'Diesel', 'Biodiesel', 'LPG', 'Ethanol (100%)'].map(fuelType => ({ fuelType, total: 10 })),
      { fuelType: 'Custom A', total: 20 }, { fuelType: 'Custom B', total: 30 }
    ];
    // Keep the final year's shared Other Fuel labels the same as the baseline.
    Object.assign(data.summary.portfolioYearDetails[1], { fuelTotals: detail.fuelTotals, vehicleFuelTotals: detail.vehicleFuelTotals });
    const sheet = (await read(await buildEmissionsWorkbook(template(), data))).getWorksheet('Portfolio Emissions')!;
    for (const [row, value] of [[43, 1], [44, 2], [45, 9], [46, 4], [47, 20], [48, 8], [49, 8],
      [50, 24], [51, 28], [52, 8], [53, 8], [54, 8], [55, 8], [56, 8], [57, 8], [58, 0], [59, 8], [60, 8],
      [61, 90], [62, 91], [67, 0], [68, 30], [69, 10], [70, 10], [71, 0], [72, 10], [73, 10], [74, 90], [75, 91]]) {
      expect(sheet.getCell(`D${row}`).value, `D${row}`).toBe(value);
    }
    expect(sheet.getCell('B61').value).toBe('Other Fuel (Custom A) (MMBtu)');
    expect(sheet.getCell('B75').value).toBe('Other Fuels (Custom B) (MMBtu)');
  });

  it.each([1, 3])('combines %s unclassified fuels and leaves the second Other row untouched', async count => {
    const data = input();
    for (const detail of data.summary.portfolioYearDetails) {
      detail.fuelTotals = detail.vehicleFuelTotals = Array.from({ length: count }, (_, i) => ({ fuelType: `Custom ${i}`, total: 10 }));
    }
    const sheet = (await read(await buildEmissionsWorkbook(template(), data))).getWorksheet('Portfolio Emissions')!;
    expect(sheet.getCell('D61').value).toBe(count * 10);
    expect(sheet.getCell('D74').value).toBe(count * 10);
    expect(sheet.getCell('D62').value).toBeNull();
    expect(sheet.getCell('D75').value).toBeNull();
    expect(sheet.getCell('B61').value).toBe(`Other Fuel (${Array.from({ length: count }, (_, i) => `Custom ${i}`).join(', ')}) (MMBtu)`);
  });

  it('uses baseline-relative columns through Q regardless of summary order and extends facility rows', async () => {
    const data = input();
    data.report.reportYear = 2033;
    const last = year(2033); last.totalSquareFeet = 999;
    const summary = { portfolioYearDetails: [last, year()], annualFacilitiesSummaries: Array.from({ length: 30 }, () => data.summary.annualFacilitiesSummaries[0]) };
    const workbook = await read(await buildEmissionsWorkbook(template(), { ...data, summary }));
    const sheet = workbook.getWorksheet('Portfolio Emissions')!;
    expect(sheet.getCell('D12').value).toBe(100);
    expect(sheet.getCell('Q12').value).toBe(999);
    expect(sheet.getCell('E12').value).toBeNull();
    expect(sheet.getCell('R12').value).toBeNull();
    expect(sheet.getCell('Q8').formula).toBe('IF($D$8="Select Base Year","",P8+1)');
    expect(workbook.getWorksheet('Facility Emissions')!.getCell('B35').value).toBe('Facility A');
  });

  it('builds independently from the same template and does not mutate explicit inputs', async () => {
    const bytes = template(), first = input(), before = structuredClone(first);
    const second = input(); second.account.name = 'Second portfolio';
    second.summary.portfolioYearDetails[0].totalSquareFeet = 456;
    const [a, b] = await Promise.all([buildEmissionsWorkbook(bytes, first), buildEmissionsWorkbook(bytes, second)]);
    const [wa, wb] = await Promise.all([read(a), read(b)]);
    expect(wa.getWorksheet('Portfolio Emissions')!.getCell('D3').value).toBe('Portfolio');
    expect(wb.getWorksheet('Portfolio Emissions')!.getCell('D3').value).toBe('Second portfolio');
    expect(wa.getWorksheet('Portfolio Emissions')!.getCell('D12').value).toBe(100);
    expect(wb.getWorksheet('Portfolio Emissions')!.getCell('D12').value).toBe(456);
    expect(first).toEqual(before);
  });

  it('rejects unsupported ranges, duplicate/out-of-range periods, missing/malformed templates and aborts', async () => {
    const data = input(), bytes = template();
    for (const report of [{ ...data.report, reportYear: 2034 }, { ...data.report, reportYear: 2019 },
      { ...data.report, baselineYear: 2020.5 }]) {
      await expect(buildEmissionsWorkbook(bytes, { ...data, report })).rejects.toThrow('14 consecutive years');
    }
    for (const details of [[year(), year()], [year(2019)], [year(2022)], [year(2020.5)]]) {
      await expect(buildEmissionsWorkbook(bytes, { ...data, summary: { ...data.summary, portfolioYearDetails: details } })).rejects.toThrow('duplicate or outside');
    }
    await expect(buildEmissionsWorkbook(bytes, { ...data, summary: { ...data.summary, portfolioYearDetails: [] } })).rejects.toThrow('No DOE Emissions');
    await expect(buildEmissionsWorkbook(new ArrayBuffer(0), data)).rejects.toThrow('template is empty');
    await expect(buildEmissionsWorkbook(new Uint8Array([1, 2, 3]).buffer, data)).rejects.toThrow('could not be read');
    const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('Wrong');
    const wrongBytes = Uint8Array.from(new Uint8Array(await wrong.xlsx.writeBuffer())).buffer;
    await expect(buildEmissionsWorkbook(wrongBytes, data)).rejects.toThrow('missing its Portfolio');
    const abort = new AbortController(); abort.abort();
    await expect(buildEmissionsWorkbook(bytes, data, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const pending = new AbortController();
    const result = buildEmissionsWorkbook(bytes, data, pending.signal); pending.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  });
});

class AssetRequest {
  static latest: AssetRequest;
  status = 200;
  response: unknown = new Uint8Array([1, 2]).buffer;
  responseType = '';
  timeout = 0;
  onload = () => {};
  onerror = () => {};
  ontimeout = () => {};
  onabort = () => {};
  open = vi.fn();
  send = vi.fn();
  abort = vi.fn(() => this.onabort());
  constructor() { AssetRequest.latest = this; }
}
describe('EmissionsAssets', () => {
  beforeEach(() => vi.stubGlobal('XMLHttpRequest', AssetRequest));
  afterEach(() => vi.unstubAllGlobals());

  it.each([0, 200, 206])('loads nonempty relative bundled bytes with status %s', async status => {
    const promise = new EmissionsAssets().template(), request = AssetRequest.latest;
    request.status = status; request.onload();
    expect(await promise).toBe(request.response);
    expect(request.open).toHaveBeenCalledWith('GET', 'assets/csv_templates/Emissions-Reporting.xlsx', true);
    expect(request.responseType).toBe('arraybuffer');
    expect(request.timeout).toBe(30000);
  });
  it.each(['status', 'empty', 'wrong-type', 'error', 'timeout'] as const)('reports an actionable DOE template failure for %s', async failure => {
    const promise = new EmissionsAssets().template(), request = AssetRequest.latest;
    if (failure === 'status') request.status = 404;
    if (failure === 'empty') request.response = new ArrayBuffer(0);
    if (failure === 'wrong-type') request.response = 'not bytes';
    if (failure === 'error') request.onerror();
    else if (failure === 'timeout') request.ontimeout();
    else request.onload();
    await expect(promise).rejects.toThrow('DOE Emissions Excel template could not be loaded');
  });
  it('cancels before/during requests and removes the signal listener after settlement', async () => {
    const before = new AbortController(); before.abort();
    await expect(new EmissionsAssets().template(before.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const during = new AbortController(), remove = vi.spyOn(during.signal, 'removeEventListener');
    const promise = new EmissionsAssets().template(during.signal), request = AssetRequest.latest;
    during.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(request.abort).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    const after = new AbortController(), success = new EmissionsAssets().template(after.signal), completed = AssetRequest.latest;
    completed.onload(); await success; after.abort();
    expect(completed.abort).not.toHaveBeenCalled();
  });
});
