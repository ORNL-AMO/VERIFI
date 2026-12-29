import { Injectable, inject } from '@angular/core';
import { IndexedDbTransactionService } from '@data/indexedDB/indexed-db-transaction.service';
import type { AnalysisCategory } from '@data/models/analysis';
import type { IdbAccount } from '@data/models/idbModels/account';
import type { IdbFacility } from '@data/models/idbModels/facility';
import type { WorkspacePatch } from '../account-workspace.models';
import { confirmGoalOff } from '../facility-settings.models';
import { WorkspaceWriteError } from '../workspace-commands.models';

@Injectable({ providedIn: 'root' })
export class GoalChoiceCommandHandler {
  private readonly transactions = inject(IndexedDbTransactionService);

  confirmOff(accountGuid: string, category: AnalysisCategory, facilityGuid?: string): Promise<WorkspacePatch> {
    const stores = facilityGuid ? ['accounts', 'facilities'] as const : ['accounts'] as const;
    return this.transactions.runTransaction<WorkspacePatch>(stores, 'readwrite', async transaction => {
      const [account] = await transaction.getAllByIndex<IdbAccount>('accounts', 'guid', accountGuid);
      if (!account || account.isSingleFacilityCompany) {
        throw new WorkspaceWriteError('stale-workspace', 'The account scope changed. Reopen Goals settings to review it.');
      }
      if (!facilityGuid) {
        const updated = confirmGoalOff(account, category);
        if (updated !== account) {
          updated.modifiedDate = new Date();
          await transaction.put('accounts', updated);
        }
        return { account: updated };
      }

      const facilities = await transaction.getAllByIndex<IdbFacility>('facilities', 'guid', facilityGuid);
      const facility = facilities.find(item => item.accountId === accountGuid);
      if (!facility) throw new WorkspaceWriteError('stale-workspace', 'The facility is unavailable.');
      const updated = confirmGoalOff(facility, category);
      if (updated !== facility) {
        updated.modifiedDate = new Date();
        await transaction.put('facilities', updated);
      }
      return { collections: [{ collection: 'facilities', upsert: [updated] }] };
    });
  }
}
