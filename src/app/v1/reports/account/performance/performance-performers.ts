import type { IdbAccountAnalysisItem } from '@data/models/idbModels/accountAnalysisItem';
import type { IdbAnalysisItem } from '@data/models/idbModels/analysisItem';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { PerformanceReportSetup } from '@data/models/overview-report';
import type { PerformanceReportResult } from '@domain/reports/performance-report-calculation';

/** Identify distinct, owned facilities with a selected, available analysis. */
export function performanceFacilityIds(analysis: IdbAccountAnalysisItem | IdbAnalysisItem | undefined,
  accountGuid: string | undefined, facilities: readonly IdbFacility[], analyses: readonly IdbAnalysisItem[]): ReadonlySet<string> {
  if (!accountGuid || !analysis || analysis.accountId !== accountGuid) return new Set();
  const owned = new Set(facilities.filter(item => item.accountId === accountGuid).map(item => item.guid));
  const available = new Map(analyses.filter(item => item.accountId === accountGuid && item.analysisCategory === analysis.analysisCategory)
    .map(item => [item.guid, item.facilityId]));
  const links = 'facilityAnalysisItems' in analysis ? analysis.facilityAnalysisItems
    : [{ facilityId: analysis.facilityId, analysisItemId: analysis.guid }];
  return new Set(links.filter(link => link.analysisItemId && link.analysisItemId !== 'skip'
    && owned.has(link.facilityId) && available.get(link.analysisItemId) === link.facilityId).map(link => link.facilityId));
}

export function performancePerformerLimit(facilityCount: number): number {
  return Math.min(10, facilityCount);
}

/** Cap presentation without changing the saved preference or calculation results. */
export function effectivePerformanceSetup<T extends Pick<PerformanceReportSetup, 'numberOfTopPerformers'>>(
  setup: T, result: Pick<PerformanceReportResult, 'annualFacilityData'>): T {
  const facilities = new Set(result.annualFacilityData.map(row => row.facility.guid));
  return { ...setup, numberOfTopPerformers: Math.min(setup.numberOfTopPerformers, performancePerformerLimit(facilities.size)) };
}
