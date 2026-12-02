import { AccountAndFacility, DataStalenessSettings, ExpectedRangeSettings, WeatherGapSettings } from '@data/models/idbModels/accountAndFacility';
import { DEFAULT_DATA_STALENESS_MONTHS } from '@domain/calculations/status-check-calculations/statusCheckModels';
import { DEFAULT_WEATHER_GAP_HOURS } from '@domain/calculations/weather/weather-gap-warnings';

export type DataValidationSettingsGroup = 'staleness' | 'expectedRange' | 'weatherGap';
export type DataValidationSettingsChange =
  | { readonly group: 'staleness'; readonly settings: DataStalenessSettings }
  | { readonly group: 'expectedRange'; readonly settings: ExpectedRangeSettings }
  | { readonly group: 'weatherGap'; readonly settings: WeatherGapSettings };

export function isWeatherGapThreshold(hours: number | null | undefined): hours is number {
  return typeof hours === 'number' && Number.isSafeInteger(hours) && hours > 0;
}

export function effectiveWeatherGapSettings(account?: AccountAndFacility, facility?: AccountAndFacility): WeatherGapSettings {
  const local = facility?.weatherGapSettings;
  const settings = local?.useAccountSettings === false ? local : account?.weatherGapSettings;
  const hours = settings?.thresholdHours;
  return { enabled: settings?.enabled ?? true, thresholdHours: isWeatherGapThreshold(hours) ? hours : DEFAULT_WEATHER_GAP_HOURS };
}

export function effectiveWeatherGapHours(account?: AccountAndFacility, facility?: AccountAndFacility): number | null {
  const settings = effectiveWeatherGapSettings(account, facility);
  return settings.enabled ? settings.thresholdHours : null;
}

export function normalizeExpectedRangeSettings(settings?: ExpectedRangeSettings): ExpectedRangeSettings {
  return { enabled: settings?.enabled ?? true };
}

export function effectiveExpectedRangeSettings(account: AccountAndFacility, facility?: AccountAndFacility): ExpectedRangeSettings {
  const local = facility?.expectedRangeSettings;
  return normalizeExpectedRangeSettings(facility && local?.useAccountSettings === false ? local : account.expectedRangeSettings);
}

export function normalizeStalenessSettings(settings?: DataStalenessSettings): DataStalenessSettings {
  return { enabled: settings?.enabled ?? true, thresholdMonths: settings?.thresholdMonths ?? DEFAULT_DATA_STALENESS_MONTHS };
}

export function effectiveStalenessSettings(account: AccountAndFacility, facility?: AccountAndFacility): DataStalenessSettings {
  const local = facility?.dataStalenessSettings;
  // Preserve the established treatment of older facility settings without an inheritance flag.
  return normalizeStalenessSettings(local?.useAccountSettings ? account.dataStalenessSettings : local ?? account.dataStalenessSettings);
}

export function applyDataValidationSettings<T extends AccountAndFacility>(record: T, change: DataValidationSettingsChange, accountLevel = false): T {
  switch (change.group) {
    case 'staleness': return { ...record, dataStalenessSettings: settingsForScope(change.settings, accountLevel) };
    case 'expectedRange': return { ...record, expectedRangeSettings: settingsForScope(change.settings, accountLevel) };
    case 'weatherGap': return { ...record, weatherGapSettings: settingsForScope(change.settings, accountLevel) };
  }
}

function settingsForScope<T extends { useAccountSettings?: boolean }>(settings: T, accountLevel: boolean): T {
  const copy = { ...settings };
  if (accountLevel) delete copy.useAccountSettings;
  return copy;
}
