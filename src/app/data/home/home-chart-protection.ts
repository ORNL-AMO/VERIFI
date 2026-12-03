import type { IndexedDbTransactionContext } from '@data/indexedDB/indexed-db-transaction.service';
import { IdbHomeDashboard } from '@data/models/idbModels/homeDashboard';
import { readHomeDashboard } from './home-record';

type ProtectedDashboard = IdbHomeDashboard & Required<Pick<IdbHomeDashboard, 'template'>>;

export function linkedHomeDashboardsToProtect(dashboards: readonly IdbHomeDashboard[], chartGuids: ReadonlySet<string>): ProtectedDashboard[] {
  return dashboards.filter((dashboard): dashboard is ProtectedDashboard => {
    if (!dashboard.template || dashboard.template.customized) return false;
    const read = readHomeDashboard(dashboard);
    return read.state === 'valid' && read.value.widgets.some(widget => widget.kind === 'visualization' && chartGuids.has(widget.visualizationGuid));
  });
}

/** Called inside the chart mutation transaction; returning to an old chart value cannot clear this flag. */
export async function protectLinkedHomeDashboards(tx: IndexedDbTransactionContext, accountGuid: string, chartGuid: string): Promise<IdbHomeDashboard[]> {
  const dashboards = await tx.getAllByIndex<IdbHomeDashboard>('homeDashboards', 'accountId', accountGuid);
  return protectHomeDashboardsForCharts(tx, dashboards, new Set([chartGuid]));
}

export async function protectHomeDashboardsForCharts(tx: IndexedDbTransactionContext, dashboards: readonly IdbHomeDashboard[],
  chartGuids: ReadonlySet<string>): Promise<IdbHomeDashboard[]> {
  const changed: IdbHomeDashboard[] = [];
  for (const dashboard of linkedHomeDashboardsToProtect(dashboards, chartGuids)) {
    const next = { ...dashboard, revision: dashboard.revision + 1, modifiedDate: new Date(), template: { ...dashboard.template, customized: true } };
    await tx.put('homeDashboards', next);
    changed.push(next);
  }
  return changed;
}
