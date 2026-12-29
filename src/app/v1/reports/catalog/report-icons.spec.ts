import type { ReportType } from '@data/models/constantsAndTypes';
import type { FacilityReportType } from '@data/models/idbModels/facilityReport';
import { ACCOUNT_REPORT_TYPES, FACILITY_REPORT_TYPES } from './report-catalog';
import { reportIcon } from './report-icons';

describe('report icon selection', () => {
  it.each(ACCOUNT_REPORT_TYPES)('uses the custom icon or page fallback for account $value', ({ value }) => {
    expect(reportIcon({ reportType: value })).toBe(value === 'betterPlants' ? 'betterPlantsReport' : value === 'accountEmissionFactors' ? 'emissionsFactorsReport' : value === 'analysis' ? 'modelingReport'
      : value === 'betterClimate' ? 'emissionsReport' : value === 'accountSavings' ? 'savingsReport'
      : value === 'performance' ? 'performanceReport' : 'report');
  });
  it.each(FACILITY_REPORT_TYPES)('uses the custom icon or page fallback for facility $value', ({ value }) => {
    expect(reportIcon({ facilityReportType: value })).toBe(value === 'analysis' ? 'facilityAnalysisReport' : value === 'modeling' ? 'modelingReport'
      : value === 'emissionFactors' ? 'emissionsFactorsReport' : value === 'savings' ? 'savingsReport'
      : value === 'dataQuality' ? 'dataQualityReport' : value === 'costSavings' ? 'costSavingsReport' : 'report');
  });
  it.each(['unknown', '', 'toString', '__proto__'])('falls back for unrecognized saved report type %s', value => {
    expect(reportIcon({ reportType: value as ReportType })).toBe('report');
    expect(reportIcon({ facilityReportType: value as FacilityReportType })).toBe('report');
  });
  it('falls back when a report is unavailable', () => {
    expect(reportIcon()).toBe('report');
  });
});
