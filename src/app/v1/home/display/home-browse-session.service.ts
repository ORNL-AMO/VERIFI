import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { HomeContext } from '../context/home-context.service';
import type { HomeDisplayDefaults } from '@domain/home/home-dashboard';
import type { MeterSource } from '@data/models/constantsAndTypes';
import type { HomeDisplayDraft } from './display-controls/display-controls.component';

export type EnergyNavigationInfo = { kind: 'energy-facility'; accountGuid: string; facilityGuid: string; display: HomeDisplayDefaults; energySource?: MeterSource | null }
  | { kind: 'energy-account'; accountGuid: string; facilityGuid: string };

type BrowseState = { draft?: HomeDisplayDraft; effective: HomeDisplayDefaults; energySource?: MeterSource | null };

/** Account-session browsing never writes owner, dashboard or visualization records. */
@Injectable({ providedIn: 'root' })
export class HomeBrowseSession {
  private readonly home = inject(HomeContext);
  private readonly router = inject(Router);
  private readonly sessions = signal<ReadonlyMap<string, BrowseState>>(new Map());
  private readonly screen = computed(() => this.home.context.routeState().homeScreen);
  private readonly energyDrill = computed(() => {
    if (this.screen() !== 'energy-consumption') return;
    const navigation = this.router.lastSuccessfulNavigation(), owner = this.home.owner();
    const info = navigation?.extras.info as EnergyNavigationInfo | undefined;
    if (info?.kind === 'energy-facility' && owner?.kind === 'facility' && info.facilityGuid === owner.guid
      && info.accountGuid === this.home.workspace.account()?.guid) return { id: navigation!.id, display: info.display, energySource: info.energySource };
    return;
  });
  readonly key = computed(() => JSON.stringify([this.home.workspace.sessionRevision(), this.home.workspace.account()?.guid,
    this.home.owner(), this.home.selectedGuid(), this.screen(), this.energyDrill()?.id]));
  readonly current = computed(() => this.sessions().get(this.key()));
  readonly effective = computed(() => this.current()?.effective ?? this.energyDrill()?.display ?? this.home.definition()?.defaults ?? {});
  readonly energySource = computed(() => {
    const selected = this.current()?.energySource;
    return selected === undefined ? this.energyDrill()?.energySource ?? null : selected;
  });
  constructor() {
    let account = this.home.workspace.account()?.guid, session = this.home.workspace.sessionRevision();
    effect(() => { const next = this.home.workspace.account()?.guid;
      const revision = this.home.workspace.sessionRevision();
      if (account !== next || session !== revision) { account = next; session = revision; this.sessions.set(new Map()); }
    });
  }
  update(draft: HomeDisplayDraft): void {
    const effective = draft.valid ? draft.value : this.effective();
    this.sessions.update(sessions => new Map(sessions).set(this.key(), { ...this.current(), draft, effective }));
  }
  setEnergySource(energySource: MeterSource | null): void {
    if (this.screen() !== 'energy-consumption' || energySource === this.energySource()) return;
    this.sessions.update(sessions => new Map(sessions).set(this.key(), { ...this.current(), effective: this.effective(), energySource }));
  }
  reset(): void {
    this.sessions.update(sessions => {
      const next = new Map(sessions), key = this.key();
      if (this.energyDrill()) next.set(key, { effective: {}, energySource: null });
      else next.delete(key);
      return next;
    });
  }
}
