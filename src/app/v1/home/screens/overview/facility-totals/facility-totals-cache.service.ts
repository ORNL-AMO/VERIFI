import { Injectable, inject } from '@angular/core';
import { AccountWorkspaceStore } from '@data/account-workspace/account-workspace.store';
import type { homeFacilityTotals } from '@domain/home/home-facility-totals';

export type FacilityUtilityRollup = NonNullable<ReturnType<typeof homeFacilityTotals>>;

const maxEntries = 12;

/** Keep only compact Overview totals when a Home route is reopened in the current session. */
@Injectable({ providedIn: 'root' })
export class HomeFacilityTotalsCache {
  private readonly workspace = inject(AccountWorkspaceStore);
  private readonly entries = new Map<string, FacilityUtilityRollup>();
  private session = -1;

  read(key: string): FacilityUtilityRollup | undefined {
    this.useCurrentSession();
    const result = this.entries.get(key);
    if (result) {
      this.entries.delete(key);
      this.entries.set(key, result);
    }
    return result;
  }

  save(key: string, result: FacilityUtilityRollup): void {
    this.useCurrentSession();
    this.entries.delete(key);
    this.entries.set(key, result);
    if (this.entries.size > maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  private useCurrentSession(): void {
    const session = this.workspace.sessionRevision();
    if (session !== this.session) {
      this.entries.clear();
      this.session = session;
    }
  }
}
