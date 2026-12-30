import { DefaultUrlSerializer, PRIMARY_OUTLET, UrlSegmentGroup } from '@angular/router';
import type { SectionId } from '@app/v1/routing/workspace-route';

const WORKSPACE_SECTIONS = new Set(['home', 'data', 'visualization', 'analysis', 'reports', 'settings', 'imports', 'info']);

/** Only local destinations owned by the committed workspace may be restored. */
export function workspaceReturnUrl(value: string | null, accountGuid: string | undefined, facilityGuids: readonly string[],
  excludedSection: SectionId): string | undefined {
  if (!value?.startsWith('/v1/workspace/') || !accountGuid) return undefined;
  try {
    const tree = new DefaultUrlSerializer().parse(value);
    const onlyPrimary = (group: UrlSegmentGroup): boolean => Object.entries(group.children)
      .every(([outlet, child]) => outlet === PRIMARY_OUTLET && onlyPrimary(child));
    if (!onlyPrimary(tree.root)) return undefined;
    const segments = tree.root.children[PRIMARY_OUTLET]?.segments ?? [];
    // Matrix parameters can override route parameters during account readiness.
    if (segments.some(segment => Object.keys(segment.parameters).length > 0)) return undefined;
    const [version, workspace, scope, guid, section] = segments.map(segment => segment.path);
    if (version !== 'v1' || workspace !== 'workspace' || !WORKSPACE_SECTIONS.has(section) || section === excludedSection) return undefined;
    const owned = scope === 'account' ? guid === accountGuid : scope === 'facility' && facilityGuids.includes(guid);
    return owned ? value : undefined;
  } catch {
    return undefined;
  }
}
