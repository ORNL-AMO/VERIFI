import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import * as ExcelJS from 'exceljs';
import { ReportFileDeliveryService } from '@platform/reports/report-file-delivery.service';
import { ReportArtifact } from '@shared/report-output/report-output.models';
import { EChartsImageService, PDF_CHART_IMAGE_OPTIONS } from '@app/v1/shared/charts/echarts-image.service';
import { EmissionsReportService } from '../emissions-report.service';
import { emissionsOutputSnapshot } from '../testing/emissions-report-output-fixture';
import { EmissionsReportOutputService } from './emissions-report-output.service';
import { emissionsWithSteamFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';

describe('Emissions report files in Chromium', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it.each((['market', 'location'] as const).flatMap(basis => ['MMBtu', 'GJ', 'kWh'].map(unit => ({ basis, unit }))))(
    'builds a correctly scaled $basis PDF and DOE workbook with account unit $unit without a mounted preview', async ({ basis, unit }) => {
    const workspace = emissionsWithSteamFixture();
    workspace.accountReports[0].betterClimateReportSetup.emissionsDisplay = basis;
    const expected = emissionsOutputSnapshot(workspace).summary;
    workspace.account.energyUnit = unit;
    const snapshot = emissionsOutputSnapshot(workspace);
    expect(snapshot.summary).toEqual(expected);
    snapshot.report.betterClimateReportSetup.includeCalculationsForGraphs = true;
    const stage = signal('report'), delivered: ReportArtifact[] = [], flush = vi.fn(async () => true);
    TestBed.configureTestingModule({ providers: [EmissionsReportOutputService,
      { provide: EmissionsReportService, useValue: { exportSnapshot: signal(snapshot), state: signal({ state: 'ready' }),
        context: { stage }, editor: { setupValid: signal(true), flush } } },
      { provide: ReportFileDeliveryService, useValue: { download: (artifact: ReportArtifact) => delivered.push(artifact) } }
    ] });
    const capture = vi.spyOn(TestBed.inject(EChartsImageService), 'capture');
    const output = TestBed.inject(EmissionsReportOutputService).output;
    await output.generate('pdf');
    expect(output.state().phase, output.state().message).toBe('idle');
    expect(delivered).toHaveLength(1);
    expect(document.querySelector('app-emissions-report-preview')).toBeNull();
    const pdf = new TextDecoder().decode(await delivered[0].blob.arrayBuffer());
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toContain('/Outlines'); expect(pdf).toContain('/DCTDecode');
    expect(pdf).toContain('/Title (Calculations for Graphs)');
    expect(pdf).toContain('/Title (Scope 2 Location Based Facility Emissions)');
    expect((pdf.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(10);
    expect(capture).toHaveBeenCalledTimes(8);
    const absoluteSeries = capture.mock.calls[0][0].series as { name: string; data: number[] }[];
    const electricityKey = basis === 'market' ? 'marketElectricityEmissions' : 'locationElectricityEmissions';
    expect(absoluteSeries.find(series => series.name.startsWith('Scope 2: Electricity'))!.data)
      .toEqual(expected.portfolioYearDetails.map(year => year.emissionsResults[electricityKey]));
    expect(absoluteSeries.find(series => series.name === 'Scope 2: Other')!.data)
      .toEqual(expected.portfolioYearDetails.map(year => year.emissionsResults.otherScope2Emissions));
    expect(capture.mock.calls.every(([, options]) => options === PDF_CHART_IMAGE_OPTIONS)).toBe(true);
    expect(document.querySelector('[data-report-chart-capture]')).toBeNull();

    await output.generate('xlsx');
    expect(output.state().phase, output.state().message).toBe('idle');
    expect(delivered).toHaveLength(2); expect(flush).toHaveBeenCalledTimes(2);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await delivered[1].blob.arrayBuffer());
    const portfolio = workbook.getWorksheet('Portfolio Emissions')!, facilities = workbook.getWorksheet('Facility Emissions')!;
    expect(portfolio.getCell('D3').value).toBe(snapshot.account.name);
    expect(portfolio.getCell('D6').value).toBe(snapshot.report.baselineYear);
    expect(portfolio.getCell('J6').value).toBe(`${basis === 'market' ? 'Market' : 'Location'}-Based GHG Goal`);
    expect(portfolio.getCell('D17').value).toBe(snapshot.summary.portfolioYearDetails[0].emissionsResults.totalScope1Emissions);
    expect(portfolio.getCell('D22').value).toBe(expected.portfolioYearDetails[0].emissionsResults.locationElectricityEmissions);
    expect(portfolio.getCell('D23').value).toBe(expected.portfolioYearDetails[0].emissionsResults.marketElectricityEmissions);
    expect(facilities.getCell('C3').value).toBe(snapshot.report.reportYear);
    expect(facilities.getCell('B6').value).toBe(snapshot.summary.annualFacilitiesSummaries[0].facility.name);
    const facilityYear = expected.annualFacilitiesSummaries[0].betterClimateYearDetails.at(-1)!;
    expect(facilities.getCell('G6').value).toBe(facilityYear.emissionsResults.scope2LocationEmissions);
    expect(facilities.getCell('H6').value).toBe(facilityYear.emissionsResults.scope2MarketEmissions);
    expect(delivered[1].fileName).toMatch(/\.xlsx$/);
    stage.set('setup'); TestBed.tick(); expect(output.available()).toBe(false);
  }, 30000);
});
