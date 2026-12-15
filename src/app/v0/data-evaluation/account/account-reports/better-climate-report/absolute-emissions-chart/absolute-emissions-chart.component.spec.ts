import { ElementRef } from '@angular/core';
import { PlotlyService } from 'angular-plotly.js';
import { emissionsWithSteamFixture, legacyEmissionsReport } from '@domain/reports/emissions/testing/emissions-report-fixtures';
import { AbsoluteEmissionsChartComponent } from './absolute-emissions-chart.component';

describe('Legacy Absolute Emissions chart', () => {
  it.each(['market', 'location'] as const)('counts electricity and purchased steam once for %s', basis => {
    const snapshot = emissionsWithSteamFixture();
    snapshot.accountReports[0].betterClimateReportSetup.emissionsDisplay = basis;
    const report = legacyEmissionsReport(snapshot);
    const newPlot = vi.fn();
    const component = new AbsoluteEmissionsChartComponent({ newPlot } as unknown as PlotlyService);
    component.absoluteEmissionsStackedBarChart = new ElementRef(document.createElement('div'));
    component.yearDetails = report.portfolioYearDetails;
    component.emissionsDisplay = basis;
    component.drawChart();

    const traces = newPlot.mock.calls[0][1] as { name: string; y: number[] }[];
    const electricity = traces.find(trace => trace.name.startsWith('Scope 2: Electricity'))!;
    const other = traces.find(trace => trace.name === 'Scope 2: Other')!;
    for (const [index, year] of report.portfolioYearDetails.entries()) {
      expect(electricity.y[index]).toBeCloseTo(year.emissionsResults[`${basis}ElectricityEmissions`], 8);
      expect(other.y[index]).toBeGreaterThan(0);
      expect(other.y[index]).toBeCloseTo(year.emissionsResults.otherScope2Emissions, 8);
      expect(electricity.y[index] + other.y[index]).toBeCloseTo(year.totalEmissions, 8);
    }
  });

  it.each(['market', 'location'] as const)('omits the %s electricity series when only purchased steam is present', basis => {
    const snapshot = emissionsWithSteamFixture();
    snapshot.meters = snapshot.meters.filter(meter => meter.source === 'Other Energy');
    const newPlot = vi.fn();
    const component = new AbsoluteEmissionsChartComponent({ newPlot } as unknown as PlotlyService);
    component.absoluteEmissionsStackedBarChart = new ElementRef(document.createElement('div'));
    component.yearDetails = legacyEmissionsReport(snapshot).portfolioYearDetails;
    component.emissionsDisplay = basis;
    component.drawChart();

    const traces = newPlot.mock.calls[0][1] as { name: string }[];
    expect(traces.map(trace => trace.name)).toEqual(['Scope 2: Other']);
  });
});
