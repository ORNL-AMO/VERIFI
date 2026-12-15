import { Injectable } from '@angular/core';
import type { AccountWorkspaceSnapshot } from '@data/account-workspace/account-workspace.models';
import type { HomeDisplayDefaults, HomeOwner, HomeWidget } from '@domain/home/home-dashboard';
import { homeEquipmentProjection } from '@domain/home/home-equipment';

/** Ephemeral projection sharing; presentation changes cannot create another annual history or write records. */
@Injectable()
export class HomeEquipmentData {
  private snapshot?: AccountWorkspaceSnapshot;
  private readonly cache = new Map<string, ReturnType<typeof homeEquipmentProjection>>();
  project(snapshot: AccountWorkspaceSnapshot, owner: HomeOwner, widget: Extract<HomeWidget, {kind: 'table'}>, defaults: HomeDisplayDefaults) {
    if (snapshot !== this.snapshot) {this.cache.clear(); this.snapshot = snapshot;}
    const {presentation: _presentation, ...settings} = widget.settings;
    const key = JSON.stringify([owner, settings, widget.inherit, widget.overrides, defaults]);
    const existing = this.cache.get(key); if (existing) return existing;
    const result = homeEquipmentProjection(snapshot, owner, widget, defaults);
    this.cache.set(key, result); while (this.cache.size > 5) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }
}
