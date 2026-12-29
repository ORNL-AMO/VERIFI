/** Return context for one Upload navigation, kept in Angular's history state. */
export interface UploadNavigationState {
  readonly uploadCancelUrl: string;
}

export function readUploadCancelUrl(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null || !('uploadCancelUrl' in state)) return undefined;
  return typeof state.uploadCancelUrl === 'string' ? state.uploadCancelUrl : undefined;
}
