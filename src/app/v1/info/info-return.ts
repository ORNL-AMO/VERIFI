import { workspaceReturnUrl } from '@app/v1/shared/navigation/workspace-return-url';

/** Only local workspace destinations belonging to the currently committed account may be restored. */
export function infoReturnUrl(value: string | null, accountGuid: string | undefined, facilityGuids: readonly string[]): string | undefined {
  return workspaceReturnUrl(value, accountGuid, facilityGuids, 'info');
}
