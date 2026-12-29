import { DefaultUrlSerializer, PRIMARY_OUTLET, UrlSegmentGroup } from '@angular/router';

const WORKSPACE_SECTIONS = new Set(['home', 'data', 'visualization', 'analysis', 'reports', 'settings', 'imports']);

/** Only local workspace destinations belonging to the currently committed account may be restored. */
export function infoReturnUrl(value: string | null, accountGuid: string | undefined, facilityGuids: readonly string[]): string | undefined {
  if (!value?.startsWith('/v1/workspace/') || !accountGuid) return undefined;
  try {
    const tree = new DefaultUrlSerializer().parse(value);
    const onlyPrimary = (group: UrlSegmentGroup): boolean => Object.entries(group.children)
      .every(([outlet, child]) => outlet === PRIMARY_OUTLET && onlyPrimary(child));
    if (!onlyPrimary(tree.root)) return undefined;
    const segments = tree.root.children[PRIMARY_OUTLET]?.segments ?? [];
    // Matrix parameters can override route parameters during account readiness.
    if (segments.some(segment => Object.keys(segment.parameters).length > 0)) return undefined;
    const parts = segments.map(segment => segment.path);
    if (parts[0] !== 'v1' || parts[1] !== 'workspace' || !WORKSPACE_SECTIONS.has(parts[4])) return undefined;
    const owned = parts[2] === 'account' ? parts[3] === accountGuid
      : parts[2] === 'facility' && facilityGuids.includes(parts[3]);
    return owned ? value : undefined;
  } catch { return undefined; }
}
