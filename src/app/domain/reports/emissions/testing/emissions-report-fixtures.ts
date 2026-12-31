import { analysisReportFixture } from '@domain/reports/testing/analysis-report-fixtures';
import { getNewIdbAccountReport, resolveEmissionsReportSetup } from '@data/models/idbModels/accountReport';
import { getNewIdbUtilityMeterGroup } from '@data/models/idbModels/utilityMeterGroup';
import { getCalanderizedMeterData } from '@domain/calculations/calanderization/calanderizeMeters';
import { BetterClimateReport } from '@domain/calculations/carbon-calculations/betterClimateReport';
import { emissionFactorsRates } from '@domain/reports/testing/emission-factors-fixtures';
import { buildWorkspaceCalendarizationRequest } from '@app/v1/shared/calendarization/workspace-calendarization-request';
import { projectWorkspaceCalendarization } from '@domain/calculations/calanderization/workspace-calendarization-projection';
import { projectEmissionsReportMeters } from '../emissions-report-projection';
import { EmissionsReportSummary } from '../emissions-report-summary';

export function emissionsReportFixture() {
  const original = analysisReportFixture();
  const account = { ...original.account, energyUnit: 'MMBtu', displayEmissions: true };
  const facilities = original.facilities.map(facility => ({ ...facility, eGridSubregion: 'TEST', size: 25000 }));
  const group = { ...getNewIdbUtilityMeterGroup('Energy', 'Energy meters', facilities[0].guid, account.guid), guid: 'group', id: 80 };
  const meters = original.meters.map(meter => ({ ...meter, groupId: group.guid, includeInEnergy: true, agreementType: 1,
    energyUnit: 'MMBtu', startingUnit: 'MMBtu' }));
  const report = { ...getNewIdbAccountReport(account, facilities, [group]), id: 90, guid: 'account-report',
    reportType: 'betterClimate' as const, name: 'Portfolio Emissions', baselineYear: 2022, reportYear: 2024 };
  return { ...original, account, facilities, meters, meterGroups: [group], accountReports: [report],
    facilityReports: [], accountAnalyses: [], facilityAnalyses: [] };
}

export function legacyEmissionsReport(snapshot = emissionsReportFixture()) {
  const report = snapshot.accountReports[0];
  return new BetterClimateReport(structuredClone(snapshot.account), structuredClone(snapshot.facilities), structuredClone(snapshot.meters),
    structuredClone([...snapshot.meterData]), report.baselineYear, report.reportYear, emissionFactorsRates(),
    report.betterClimateReportSetup.emissionsDisplay, snapshot.account.sustainabilityQuestions.greenhouseReductionPercent,
    [...snapshot.customFuels], report.betterClimateReportSetup, [...snapshot.customGWPs]);
}

export function emissionsWithSteamFixture() {
  const snapshot = emissionsReportFixture();
  const steam = { ...snapshot.meters[0], id: 81, guid: 'steam', name: 'Purchased steam',
    source: 'Other Energy' as const, fuel: 'Purchased Steam' };
  return { ...snapshot, meters: [...snapshot.meters, steam], meterData: [...snapshot.meterData,
    ...snapshot.meterData.map((reading, index) => ({ ...reading, id: 100 + index, guid: `steam-${reading.guid}`, meterId: steam.guid }))] };
}

export function emissionsReportSummary(snapshot = emissionsReportFixture()) {
  const report = snapshot.accountReports[0], settings = resolveEmissionsReportSetup(report.betterClimateReportSetup);
  const base = emissionsCalendarization(snapshot);
  const projection = projectWorkspaceCalendarization(base, snapshot, { context: { kind: 'account', guid: snapshot.account.guid },
    energyUnit: 'MMBtu', energyIsSource: false, includeEmissions: true });
  return new EmissionsReportSummary(projectEmissionsReportMeters(base.meters, projection.meters), snapshot.facilities,
    report.baselineYear, report.reportYear, settings.emissionsDisplay, snapshot.account.sustainabilityQuestions.greenhouseReductionPercent);
}

export function emissionsCalendarization(snapshot = emissionsReportFixture()) {
  const request = buildWorkspaceCalendarizationRequest(snapshot, emissionFactorsRates()), p = request.payload;
  return { state: 'ready' as const, accountGuid: snapshot.account.guid, inputFingerprint: request.inputFingerprint,
    meters: getCalanderizedMeterData(p.meters, p.allMeterData, p.accountOrFacility, p.monthDisplayShort,
      p.calanderizationOptions, p.co2Emissions, p.customFuels, p.facilities, p.assessmentReportVersion, p.customGWPs) };
}
