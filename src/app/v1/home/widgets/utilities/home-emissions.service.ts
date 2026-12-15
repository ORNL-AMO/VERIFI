import { Injectable, inject } from '@angular/core';
import { UtilityDataSession } from '@app/v1/visualizations/utility/utility-data-session.service';
import type { HomeOwner } from '@domain/home/home-dashboard';
import type { VisualizationRequestIdentity } from '@domain/visualizations/visualization-source-provider';

/** Category amounts already use canonical tonne CO2e; no owner conversion or second calculation is needed. */
@Injectable()
export class HomeEmissionsProjection {
  private readonly data = inject(UtilityDataSession);
  async acquire(identity: Pick<VisualizationRequestIdentity, 'accountGuid' | 'workspaceRevision'>, owner: HomeOwner, signal: AbortSignal) {
    const acquired = await this.data.acquire(identity, signal, true);
    if (signal.aborted || !this.data.isCurrent(identity)) throw new DOMException('Emissions context changed', 'AbortError');
    const snapshot = acquired.snapshot;
    if (acquired.base?.state !== 'ready' || acquired.base.accountGuid !== snapshot.account.guid) throw new Error('Canonical emissions categories are unavailable.');
    const facilities = new Set(snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' ? owner.guid === snapshot.account.guid : f.guid === owner.guid)).map(f => f.guid));
    const meters = new Set(snapshot.meters.filter(m => m.accountId === snapshot.account.guid && facilities.has(m.facilityId)).map(m => m.guid));
    return acquired.base.meters.filter(item => meters.has(item.meter.guid));
  }
}
