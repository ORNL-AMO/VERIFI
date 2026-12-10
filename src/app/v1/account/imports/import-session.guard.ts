import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { parseWorkspaceRoute } from '@app/v1/routing/workspace-route';
import { ImportSessionService } from './import-session.service';

/** Scope the queue to the routed account and keep committed recovery reachable. */
export const importSessionGuard: CanActivateChildFn = (_route, state) => {
  const session = inject(ImportSessionService);
  if (session.pending()) return false;
  const requested = parseWorkspaceRoute(state.url);
  const recovery = session.recoveryDraft();
  if (recovery?.kind !== 'energy-uses-template') {
    return !!requested.accountGuid && session.enterAccount(requested.accountGuid);
  }
  const accountGuid = recovery.energyUses.preview.accountGuid;
  if (requested.accountGuid === accountGuid && requested.importFileId === recovery.id && requested.importStep === 'review') return true;
  const router = inject(Router);
  const queryParams = requested.accountGuid === accountGuid ? router.parseUrl(state.url).queryParams : undefined;
  return router.createUrlTree(['/v1/workspace/account', accountGuid, 'imports', 'file', recovery.id, 'review'], { queryParams });
};
