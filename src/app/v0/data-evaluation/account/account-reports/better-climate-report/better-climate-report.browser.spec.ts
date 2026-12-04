import { TestBed } from '@angular/core/testing';
import * as ExcelJS from 'exceljs';
import { firstValueFrom, timeout } from 'rxjs';
import { BetterClimateReport } from '@domain/calculations/carbon-calculations/betterClimateReport';
import { emissionsReportSummary, emissionsWithSteamFixture } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { runWorker } from '@platform/web-workers/run-worker';
import { TableSection } from '@shared/report-output/report-section.model';
import { BetterClimateExcelWriterService } from '../excel-writer-services/better-climate-excel-writer.service';
import { BetterClimateReportAdapter } from './better-climate-report.adapter';

describe('Legacy emissions report Worker and exports in Chromium', () => {
  beforeEach(() => {
    const NativeWorker = globalThis.Worker;
    class EmittedAssetWorker extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        // Angular emits Workers at the bundle root; Vitest rebases import.meta.url to the source directory.
        const asset = new URL(new URL(String(url)).pathname.split('/').pop()!, location.origin + '/');
        super(asset, options);
      }
    }
    vi.stubGlobal('Worker', EmittedAssetWorker);
  });
  afterEach(() => { vi.unstubAllGlobals(); TestBed.resetTestingModule(); });

  it.each((['market', 'location'] as const).flatMap(basis => ['MMBtu', 'GJ', 'kWh'].map(unit => ({ basis, unit }))))(
    'keeps $basis PDF table and workbook values correctly scaled with account unit $unit', async ({ basis, unit }) => {
      const snapshot = emissionsWithSteamFixture();
      const report = snapshot.accountReports[0], settings = report.betterClimateReportSetup;
      settings.emissionsDisplay = basis;
      const expected = emissionsReportSummary(snapshot);
      snapshot.account.energyUnit = unit;
      const worker = new Worker(new URL('../../../../../platform/web-workers/better-climate-report.worker', import.meta.url), { type: 'module' });
      const response = await firstValueFrom(runWorker<{ error: boolean; betterClimateReport: BetterClimateReport }>(worker, {
        account: snapshot.account, facilities: snapshot.facilities, meters: snapshot.meters, meterData: snapshot.meterData,
        baselineYear: report.baselineYear, reportYear: report.reportYear, co2Emissions: emissionFactorsRates(),
        emissionsDisplay: basis, emissionsGoal: snapshot.account.sustainabilityQuestions.greenhouseReductionPercent,
        customFuels: snapshot.customFuels, betterClimateReportSetup: settings, customGWPs: snapshot.customGWPs
      }).pipe(timeout(10_000)));
      expect(response.error).toBe(false);
      const summary = response.betterClimateReport;
      for (const [index, year] of summary.portfolioYearDetails.entries()) {
        expect(year.totalEmissions).toBeCloseTo(expected.portfolioYearDetails[index].totalEmissions, 8);
      }

      const document = TestBed.inject(BetterClimateReportAdapter).buildDocument({ account: snapshot.account, report,
        reportSettings: settings, filteredReport: summary, unfilteredReport: summary });
      const table = document.sections.find(section => section.type === 'table' && section.title === 'Emissions (Metric tonne CO2e)') as TableSection;
      const first = expected.portfolioYearDetails[0];
      const format = (value: number) => value.toLocaleString(undefined, { maximumSignificantDigits: 5 });
      expect(table.rows.find(row => row[0] === 'Total Emissions (Metric Tons)')![1]).toBe(format(first.totalEmissions));
      expect(table.rows.find(row => row[0].startsWith('Scope 2 Emissions (Location-Based)'))![1]).toBe(format(first.emissionsResults.locationElectricityEmissions));
      expect(table.rows.find(row => row[0] === 'Other Scope 2 Emissions')![1]).toBe(format(first.emissionsResults.otherScope2Emissions));

      const template = await fetch('/assets/csv_templates/Emissions-Reporting.xlsx');
      expect(template.ok).toBe(true);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await template.arrayBuffer());
      const writer = TestBed.inject(BetterClimateExcelWriterService);
      writer.writePortfolioEmissions(workbook, snapshot.account, report, summary);
      writer.writeFacilityEmissions(workbook, report, summary);
      const saved = new ExcelJS.Workbook();
      await saved.xlsx.load(await workbook.xlsx.writeBuffer());
      expect(saved.getWorksheet('Portfolio Emissions')!.getCell('D22').value).toBeCloseTo(first.emissionsResults.locationElectricityEmissions, 8);
      expect(saved.getWorksheet('Portfolio Emissions')!.getCell('D23').value).toBeCloseTo(first.emissionsResults.marketElectricityEmissions, 8);
      const facility = expected.annualFacilitiesSummaries[0].betterClimateYearDetails.find(year => year.year === report.reportYear)!;
      expect(saved.getWorksheet('Facility Emissions')!.getCell('G6').value).toBeCloseTo(facility.emissionsResults.scope2LocationEmissions, 8);
      expect(saved.getWorksheet('Facility Emissions')!.getCell('H6').value).toBeCloseTo(facility.emissionsResults.scope2MarketEmissions, 8);
    });
});
