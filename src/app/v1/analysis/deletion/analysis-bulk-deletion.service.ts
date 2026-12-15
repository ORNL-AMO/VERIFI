import { Injectable, inject } from '@angular/core';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import { AnalysisDeletionPreview, AnalysisDeletionTarget, analysisDeletionPreview } from '@data/account-workspace/analysis-deletion';
import { AnalysisCommandHandler } from '@data/account-workspace/handlers/analysis-command-handler.service';
import { WorkspaceCommandBoundary } from '@data/account-workspace/workspace-command-boundary.service';
import { WorkspaceWriteError } from '@data/account-workspace/workspace-commands.models';

@Injectable({ providedIn: 'root' })
export class AnalysisBulkDeletionService {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly boundary = inject(WorkspaceCommandBoundary);
  private readonly handler = inject(AnalysisCommandHandler);

  review(accountGuid: string, targets: readonly AnalysisDeletionTarget[]): readonly AnalysisDeletionPreview[] {
    const snapshot = this.workspace.snapshot();
    if (snapshot?.account.guid !== accountGuid) {
      throw new WorkspaceWriteError('stale-workspace', 'The account changed before the selected analyses could be reviewed.');
    }
    return targets.map(target => {
      const preview = analysisDeletionPreview(snapshot, target.scope, target.analysisGuid);
      if (!preview || preview.recordId === undefined || (target.scope === 'facility'
        && (preview.scope !== 'facility' || preview.facilityGuid !== target.facilityGuid))) {
        throw new WorkspaceWriteError('validation-failed', 'A selected analysis is no longer available. Review your selection and try again.');
      }
      return preview;
    });
  }

  async delete(accountGuid: string, reviewed: readonly AnalysisDeletionPreview[]): Promise<void> {
    if (this.workspace.account()?.guid !== accountGuid) {
      throw new WorkspaceWriteError('stale-workspace', 'The account changed before the selected analyses could be deleted.');
    }
    await this.boundary.execute({
      entityKind: 'account', changeKind: 'bulk', entityGuid: accountGuid, label: 'Deleting selected analyses',
      notification: { successTitle: 'Selected analyses deleted' },
      publication: { mode: 'reload' }
    }, () => this.handler.deleteReviewedAnalysesAtomic(accountGuid, reviewed));
  }

  recoverPublication(accountGuid: string): Promise<void> {
    return this.boundary.recoverCommittedPublication(accountGuid);
  }
}
