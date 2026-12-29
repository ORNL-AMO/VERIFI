import { getNewIdbFacilityReport } from '@data/models/idbModels/facilityReport';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { buildFacilityAnalysisReportInputs } from '../analysis-report-inputs';
import { CostSavingsRequest } from '../cost-savings-report';
import { analysisReportFixture } from './analysis-report-fixtures';

export function costSavingsReportFixture(category: 'energy' | 'water' = 'energy') {
  const source = analysisReportFixture(category), facility = source.facilities[0], analysis = source.facilityAnalyses[0];
  const snapshot = { ...source, meterGroups: [{ ...getNewIdbUtilityMeterGroup(category === 'water' ? 'Water' : 'Energy', 'Utilities', facility.guid, source.account.guid), id: 6, guid: 'group' }] };
  Object.assign(analysis, { energyIsSource: false });
  const report = { ...getNewIdbFacilityReport(facility.guid, snapshot.account.guid, 'costSavings', []),
    id: 60, guid: 'cost-savings', name: 'Avoided utility costs', analysisItemId: analysis.guid };
  Object.assign(report.costSavingsReportSettings, { endYear: 2023, endMonth: 11,
    unitCostTable: { 2022: { group: 2 }, 2023: { group: 2 } }, groupUnits: { group: category === 'water' ? 'kgal' : 'MMBtu' } });
  const inputs = buildFacilityAnalysisReportInputs(snapshot, facility.guid, analysis.guid);
  const request: CostSavingsRequest = { inputs, settings: report.costSavingsReportSettings };
  return { snapshot: { ...snapshot, facilityReports: [report] }, facility, analysis, report, request };
}
