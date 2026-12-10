import type { IconName } from '@app/v1/shared/icons/icon-registry';
import type { WorkspaceNavigationService } from '../../workspace-navigation.service';

interface SettingsNavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly tone?: 'danger';
  readonly menuOnly?: boolean;
}
const ACCOUNT_SETTINGS_ITEMS: ReadonlyArray<SettingsNavItem> = [
  { id: 'profile', label: 'Profile', icon: 'account' },
  { id: 'units', label: 'Units', icon: 'ruler' },
  { id: 'goals', label: 'Goals', icon: 'target' },
  { id: 'financial', label: 'Financial', icon: 'calendar' },
  { id: 'data-validation', label: 'Data Validation', icon: 'warning' },
  { id: 'backup', label: 'Backup', icon: 'fileDownload' },
  { id: 'portfolio', label: 'Portfolio', icon: 'portfolio' },
  { id: 'delete', label: 'Delete account', icon: 'delete', tone: 'danger', menuOnly: true }
];

const FACILITY_SETTINGS_ITEMS: ReadonlyArray<SettingsNavItem> = [
  { id: 'profile', label: 'Profile', icon: 'facility' },
  { id: 'units', label: 'Units', icon: 'ruler' },
  { id: 'goals', label: 'Goals', icon: 'target' },
  { id: 'financial', label: 'Financial', icon: 'calendar' },
  { id: 'data-validation', label: 'Data Validation', icon: 'warning' },
  { id: 'backup', label: 'Backup', icon: 'fileDownload' }
];

const PORTFOLIO_TRANSITION_ITEM: SettingsNavItem = { id: 'portfolio', label: 'Convert to portfolio', icon: 'portfolio', menuOnly: true };


function settingsNavItems(facilityContext: boolean, singleFacility: boolean): readonly SettingsNavItem[] {
  if (!facilityContext) return ACCOUNT_SETTINGS_ITEMS;
  return [
    ...FACILITY_SETTINGS_ITEMS,
    ...(singleFacility ? [PORTFOLIO_TRANSITION_ITEM] : []),
    { id: 'delete', label: singleFacility ? 'Delete account' : 'Delete facility', icon: 'delete', tone: 'danger', menuOnly: true }
  ];
}

type SettingsNavigation = Pick<WorkspaceNavigationService, 'account' | 'contextMode' | 'contextFacility' | 'singleFacilityContext'
  | 'activeDetail' | 'facilitySettingsRoute' | 'accountSettingsRoute'>;

export function settingsNavLinks(navigation: SettingsNavigation) {
  const account = navigation.account();
  const contextFacility = navigation.contextFacility();
  if (!account || (navigation.contextMode() === 'facility' && !contextFacility)) return [];
  const facility = navigation.singleFacilityContext() ?? contextFacility;
  const detail = navigation.activeDetail();
  return settingsNavItems(!!facility, !!account.isSingleFacilityCompany).map(item => ({
    ...item, active: detail === item.id,
    route: facility ? navigation.facilitySettingsRoute(facility.guid, item.id) : navigation.accountSettingsRoute(account.guid, item.id)
  }));
}
