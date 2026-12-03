import { Component, computed, inject } from '@angular/core';
import { HomeContext } from '../../context/home-context.service';
import { accountPortfolioRoute, accountSettingsRoute, facilitySettingsRoute } from '@app/v1/routing/workspace-route';

@Component({selector: 'app-home-owner-summary', standalone: false, templateUrl: './owner-summary.component.html', styleUrl: './owner-summary.component.css'})
export class HomeOwnerSummaryComponent {
  readonly home = inject(HomeContext);
  readonly model = computed(() => {
    const snapshot = this.home.workspace.snapshot(), owner = this.home.owner();
    if (!snapshot || !owner || !this.home.workspace.isReady()) return undefined;
    const facilities = snapshot.facilities.filter(f => f.accountId === snapshot.account.guid && (owner.kind === 'account' ? owner.guid === snapshot.account.guid : f.guid === owner.guid));
    const record = owner.kind === 'account' && owner.guid === snapshot.account.guid ? snapshot.account : facilities[0];
    if (!record) return undefined;
    const owned = (item: {accountId: string; facilityId: string}) => item.accountId === snapshot.account.guid && facilities.some(f => f.guid === item.facilityId);
    const meters = snapshot.meters.filter(owned);
    return {record, address: [record.address, record.city, record.state, record.zip, record.country].filter(value => value !== undefined && value !== '').join(', '),
      naics: [record.naics1, record.naics2, record.naics3].filter(value => value !== undefined && value !== null && String(value) !== '').join(' · '),
      sources: [...new Set(meters.map(m => m.source))], facilities: facilities.length, meters: meters.length, predictors: snapshot.predictors.filter(owned).length, equipment: snapshot.energyUseEquipment.filter(owned).length,
      settingsRoute: owner.kind === 'account' ? accountSettingsRoute(owner.guid) : facilitySettingsRoute(owner.guid), dataRoute: accountPortfolioRoute(snapshot.account.guid, owner.kind === 'account' ? 'facilities' : 'meters'),
      query: owner.kind === 'facility' && !snapshot.account.isSingleFacilityCompany ? {facility: owner.guid} : {}};
  });
}
