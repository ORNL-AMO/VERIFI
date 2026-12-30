import { Injectable, inject } from '@angular/core';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import { normalizeFacilityFloorArea } from '@data/models/facility-floor-area';
import { IdbFacility } from '@data/models/idbModels/facility';
import { isFacilityClosureMonth } from '@shared/facility-closure';
import { WorkspaceWriteError } from '../workspace-commands.models';

export type FacilityClosureTarget = Pick<IdbFacility, 'id' | 'guid' | 'accountId' | 'closureMonth'>;

@Injectable({ providedIn: 'root' })
export class FacilityClosureCommandHandler {
  private readonly transactions = inject(IndexedDbTransactionService);

  async update(target: FacilityClosureTarget, month: string | undefined, accountGuid: string): Promise<IdbFacility> {
    const { id, guid, accountId, closureMonth } = target;
    if (accountId !== accountGuid) {
      throw new WorkspaceWriteError('cross-account-entity', 'This facility does not belong to the active account.');
    }
    if (id === undefined || (month !== undefined && !isFacilityClosureMonth(month))) {
      throw new WorkspaceWriteError('validation-failed', 'A saved facility and a valid closing month are required.');
    }

    return this.transactions.runTransaction(['facilities'], 'readwrite', async transaction => {
      const facility = await transaction.get<IdbFacility>('facilities', id);
      if (!facility || facility.guid !== guid || facility.accountId !== accountGuid || facility.closureMonth !== closureMonth) {
        throw new WorkspaceWriteError('stale-workspace', 'The facility or its closing month changed. Open the settings again to review it.');
      }

      const updated = normalizeFacilityFloorArea({ ...facility, modifiedDate: new Date() });
      if (month === undefined) delete updated.closureMonth;
      else updated.closureMonth = month;
      await transaction.put('facilities', updated);
      return updated;
    });
  }
}
