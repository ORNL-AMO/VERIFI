import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import { readSavedVisualization, savedVisualizationFacilityGuid } from '@data/visualizations/saved-visualization-record';
import type { HomeOwner } from '@domain/home/home-dashboard';
import { energyUseIcon } from '@app/v1/data/energy-uses/models/energy-use-icons';
import { weatherStationRouteKey } from '@app/v1/data/predictors/models/weather-station-group.models';
import { reportDefinition, reportTypeAvailable } from '@app/v1/reports/catalog/report-catalog';
import { reportIcon } from '@app/v1/reports/catalog/report-icons';
import {
  accountAnalysisWorkbenchRoute, accountReportWorkbenchRoute, facilityAnalysisWorkbenchRoute,
  facilityEnergyUseGroupRoute, facilityEnergyUseRoute, facilityMeterGroupRoute, facilityMeterRoute,
  facilityPredictorRoute, facilityReportWorkbenchRoute, facilitySettingsRoute, facilityWeatherPredictorRoute,
  visualizationWorkbenchRoute
} from '@app/v1/routing/workspace-route';
import type { IconName } from '@app/v1/shared/icons/icon-registry';
import { meterSourceIcon } from '@app/v1/shared/icons/meter-source-icon';

interface FacilityOwnership {
  readonly accountId: string;
  readonly facilityId: string;
}

interface ActivityRecord {
  readonly guid: string;
  readonly name?: string;
  readonly facilityId?: string;
  readonly modifiedDate?: Date | string;
}

interface ActivityEntry {
  readonly key: string;
  readonly name: string;
  readonly context: string;
  readonly icon: IconName;
  readonly route: readonly string[];
  readonly modified: number;
}

function timestamp(value: Date | string | undefined): number {
  const time = value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : -Infinity;
}

function modifiedTimestamp(record: ActivityRecord): number {
  return timestamp(record.modifiedDate);
}

function latestReadingEdits<R extends FacilityOwnership & { readonly modifiedDate?: Date | string; readonly dbDate?: Date | string }>(
  readings: readonly R[], parentGuid: (reading: R) => string,
  parents: readonly { readonly guid: string; readonly facilityId: string }[], accountGuid: string
): ReadonlyMap<string, number> {
  const parentFacilities = new Map(parents.map(parent => [parent.guid, parent.facilityId]));
  const latest = new Map<string, number>();
  for (const reading of readings) {
    const guid = parentGuid(reading);
    const facilityId = parentFacilities.get(guid);
    if (!facilityId || reading.facilityId !== facilityId || reading.accountId !== accountGuid) continue;
    // Meter readings save dbDate, while predictor readings update modifiedDate.
    const modified = Math.max(timestamp(reading.modifiedDate), timestamp(reading.dbDate));
    if (Number.isFinite(modified) && modified > (latest.get(guid) ?? -Infinity)) latest.set(guid, modified);
  }
  return latest;
}

export function recentActivity(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner) {
  const { account } = snapshot;
  if (owner.kind === 'account' && owner.guid !== account.guid) return [];
  const accountFacilities = snapshot.facilities.filter(facility => facility.accountId === account.guid);
  const facilities = new Map(accountFacilities.filter(facility => owner.kind === 'account' || facility.guid === owner.guid)
    .map(facility => [facility.guid, facility]));
  const inFacilityScope = (entry: FacilityOwnership) => entry.accountId === account.guid && facilities.has(entry.facilityId);
  const inAccountScope = (entry: { readonly accountId: string }) => owner.kind === 'account' && entry.accountId === account.guid;
  const entries: ActivityEntry[] = [];
  const add = (item: ActivityRecord, kind: string, icon: IconName, route: readonly string[], modified = modifiedTimestamp(item)) => {
    if (!item.guid || !Number.isFinite(modified)) return;
    const facilityName = owner.kind === 'account' && item.facilityId ? facilities.get(item.facilityId)?.name : undefined;
    entries.push({
      key: JSON.stringify([route, item.guid]), name: item.name?.trim() || `Untitled ${kind.toLowerCase()}`,
      context: facilityName ? `${kind} · ${facilityName}` : kind, icon, route, modified
    });
  };

  for (const facility of facilities.values()) {
    add(facility, 'Facility', 'facility', facilitySettingsRoute(facility.guid));
  }

  const meters = snapshot.meters.filter(inFacilityScope);
  const meterEdits = latestReadingEdits(snapshot.meterData, reading => reading.meterId, meters, account.guid);
  for (const meter of meters) {
    const modified = modifiedTimestamp(meter);
    const readingEdit = meterEdits.get(meter.guid);
    const readings = readingEdit !== undefined && readingEdit >= modified;
    add(meter, readings ? 'Meter readings' : 'Meter', meterSourceIcon(meter.source),
      facilityMeterRoute(meter.facilityId, meter.guid, readings ? 'readings' : 'settings'), readings ? readingEdit : modified);
  }
  for (const group of snapshot.meterGroups.filter(inFacilityScope)) {
    add(group, 'Meter group', 'meterGroup', facilityMeterGroupRoute(group.facilityId, group.guid));
  }

  const predictors = snapshot.predictors.filter(inFacilityScope);
  const predictorEdits = latestReadingEdits(snapshot.predictorData, reading => reading.predictorId, predictors, account.guid);
  for (const predictor of predictors) {
    const modified = modifiedTimestamp(predictor);
    const readingEdit = predictorEdits.get(predictor.guid);
    const readings = readingEdit !== undefined && readingEdit >= modified;
    const weather = predictor.predictorType === 'Weather';
    const route = weather ? facilityWeatherPredictorRoute(predictor.facilityId, weatherStationRouteKey(predictor), readings ? 'readings' : 'setup')
      : facilityPredictorRoute(predictor.facilityId, predictor.guid, readings ? 'readings' : 'settings');
    add(predictor, readings ? 'Predictor readings' : 'Predictor', weather ? 'cloudRain' : 'predictor', route, readings ? readingEdit : modified);
  }

  const energyUseGroups = snapshot.energyUseGroups.filter(inFacilityScope);
  const groupFacilities = new Map(energyUseGroups.map(group => [group.guid, group.facilityId]));
  for (const group of energyUseGroups) {
    add(group, 'Energy use group', 'energyUseGroup', facilityEnergyUseGroupRoute(group.facilityId, group.guid));
  }
  for (const item of snapshot.energyUseEquipment.filter(inFacilityScope)) {
    if (groupFacilities.get(item.energyUseGroupId) !== item.facilityId) continue;
    add(item, 'Energy use', energyUseIcon(item.equipmentType), facilityEnergyUseRoute(item.facilityId, item.energyUseGroupId, item.guid));
  }

  for (const item of snapshot.accountAnalyses.filter(inAccountScope)) {
    add(item, 'Account analysis', 'analysis', accountAnalysisWorkbenchRoute(account.guid, item.guid));
  }
  for (const item of snapshot.facilityAnalyses.filter(inFacilityScope)) {
    add(item, 'Facility analysis', 'analysis', facilityAnalysisWorkbenchRoute(item.facilityId, item.guid));
  }

  for (const report of snapshot.accountReports.filter(inAccountScope)) {
    if (!reportDefinition('account', report.reportType) || !reportTypeAvailable('account', report.reportType, account.displayEmissions)) continue;
    add(report, 'Account report', reportIcon(report), accountReportWorkbenchRoute(account.guid, report.guid));
  }
  for (const report of snapshot.facilityReports.filter(inFacilityScope)) {
    if (!reportDefinition('facility', report.facilityReportType) || !reportTypeAvailable('facility', report.facilityReportType, account.displayEmissions)) continue;
    add(report, 'Facility report', reportIcon(report), facilityReportWorkbenchRoute(report.facilityId, report.guid));
  }

  for (const chart of snapshot.savedVisualizations) {
    if (chart.accountId !== account.guid) continue;
    const read = readSavedVisualization(chart);
    if (!('definition' in read)) continue;
    const facilityId = savedVisualizationFacilityGuid(chart, accountFacilities);
    if (facilityId ? !facilities.has(facilityId) : owner.kind !== 'account') continue;
    const record = { ...chart, facilityId, name: read.definition.name };
    add(record, 'Visualization', 'dataVisualization', visualizationWorkbenchRoute(account.guid, chart.guid));
  }

  return entries.sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name) || a.key.localeCompare(b.key))
    .slice(0, 5).map(item => ({ ...item, datetime: new Date(item.modified).toISOString() }));
}
