import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { homeFacilityTotalColumns, homeTotalsOwner } from '@domain/home/home-facility-totals';
import { homeFiscalYears } from '@domain/home/home-measured-period';
import { homeUtilityScope } from '@domain/home/home-utilities';
import { WorkspaceCalendarizationService } from '@app/v1/shared/calendarization/workspace-calendarization.service';
import { UtilityDataSession } from '@app/v1/visualizations/utility/utility-data-session.service';
import { HomeContext } from '../context/home-context.service';
import { HomeUtilityCoverage } from './home-utility-coverage.service';

@Injectable()
export class HomeUtilityHistory {
  private readonly home = inject(HomeContext);
  private readonly data = inject(UtilityDataSession);
  private readonly calendarization = inject(WorkspaceCalendarizationService);
  private readonly coverage = inject(HomeUtilityCoverage);
  readonly active = signal(false);
  private readonly attempt = signal(0);
  private readonly result = signal<{ readonly key: string; readonly months?: readonly number[] } | undefined>(undefined);
  private readonly context = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    return snapshot && owner ? { snapshot, owner, scope: homeUtilityScope(owner, snapshot) } : undefined;
  });
  private readonly key = computed(() => {
    const context = this.context();
    const fingerprint = this.calendarization.currentInputFingerprint();
    return context && fingerprint && JSON.stringify([this.home.workspace.sessionRevision(), context.snapshot.account.guid,
      { ...context.scope, facilityGuids: [...context.scope.facilityGuids].sort() }, fingerprint]);
  });
  readonly current = computed(() => {
    const result = this.result();
    return result?.key === this.key() ? result : undefined;
  });
  readonly fiscalYears = computed(() => {
    const context = this.context(), coverage = this.current();
    if (!context || !coverage) return { state: 'loading' as const };
    return coverage.months ? homeFiscalYears(homeTotalsOwner(context.snapshot, context.owner), coverage.months)
      : { state: 'error' as const, message: 'Calendarized fiscal years could not be calculated.' };
  });

  constructor() {
    effect(cleanup => {
      if (!this.active()) return;
      const context = this.context(), key = this.key(), revision = this.home.workspace.revision();
      this.attempt();
      if (!context || !key || untracked(this.current)?.months) return;
      const cached = this.coverage.get(key);
      if (cached) {
        this.result.set({ key, months: cached });
        return;
      }
      this.result.set(undefined);
      const sources = homeFacilityTotalColumns(context.snapshot, context.owner).flatMap(column => column.source ? [column.source] : []);
      if (!sources.length) {
        this.coverage.remember(key, []);
        this.result.set({ key, months: [] });
        return;
      }
      const controller = new AbortController();
      cleanup(() => controller.abort());
      const current = () => !controller.signal.aborted && this.key() === key && this.home.workspace.revision() === revision;
      // Date options combine unconverted observations across measures independently of chart display requests.
      void this.data.acquire({ accountGuid: context.snapshot.account.guid, workspaceRevision: revision }, controller.signal, true)
        .then(async ({ snapshot, base }) => {
          if (!current()) return;
          if (!base) throw new Error('Calendarized utility data is unavailable.');
          const months = await this.coverage.calculate(snapshot, base, context.scope, sources, key, controller.signal);
          if (!current()) return;
          this.coverage.remember(key, months);
          this.result.set({ key, months });
        }).catch(() => {
          if (current()) this.result.set({ key });
        });
    });
  }

  retry(): void { this.attempt.update(value => value + 1); }
}
